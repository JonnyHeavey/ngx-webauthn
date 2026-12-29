import {
  computed,
  DestroyRef,
  inject,
  Injectable,
  signal,
} from '@angular/core';
import { MatSnackBar } from '@angular/material/snack-bar';
import {
  CeremonyNotAllowedError,
  InvalidRemoteOptionsError,
  PresetName,
  RemoteEndpointError,
  WEBAUTHN_CONFIG,
  WebAuthnError,
  WebAuthnService,
  WebAuthnSupport,
} from 'ngx-webauthn';
import { BackendClient } from './backend-client';

const CREDENTIALS_KEY = 'webauthn-demo-credentials';
const HEALTH_CHECK_INTERVAL_MS = 30000;

/**
 * The reason the backend's authenticate/verify route gives when it holds no
 * credential with the response's id (`apps/webauthn-backend/src/routes.ts`).
 */
const UNKNOWN_CREDENTIAL = 'Unknown credential';
/**
 * The reason the backend's authenticate/options route gives, with status 404,
 * when it holds no credential with the `credentialId` the request names
 * (`apps/webauthn-backend/src/routes.ts`).
 */
const UNKNOWN_CREDENTIAL_ID = 'Unknown credentialId';
/**
 * The reason the backend's register routes give, with status 409, for a
 * username that already has a passkey (`apps/webauthn-backend/src/routes.ts`).
 */
const USERNAME_TAKEN =
  'This username already has a passkey. Sign in with it, or register under another username.';
const USERNAME_TAKEN_MESSAGE =
  'That username already has a passkey on the backend. Sign in with it, or pick another username.';
const SAVE_FAILED_LOG = 'Failed to save the registered credential:';
const CREDENTIAL_NOT_SAVED_MESSAGE =
  'Passkey created, but it could not be saved to the list, so it will not be listed after a reload.';
/** Long enough to read the explanation; the message also has a Close button. */
const UNKNOWN_CREDENTIAL_DURATION_MS = 15000;
const UNKNOWN_CREDENTIAL_HELP =
  'This passkey is on your authenticator, but this backend has no record of it. ' +
  'It may have been registered in Local simulation or on the Direct Options tab, refused at registration, or lost when the backend restarted (it keeps credentials in memory only). ' +
  "To get a passkey it knows, register in backend mode under a username that has no passkey there, and remove this one in your browser's or system's passkey manager if it is still offered.";

/**
 * The WebAuthn Signal API method, which only some browsers have; the DOM
 * typings declare it as always present.
 */
type SignalApi = Partial<
  Pick<typeof PublicKeyCredential, 'signalUnknownCredential'>
>;

/**
 * `local` is the local simulation: the browser makes the challenge and nothing
 * verifies the response. `backend` asks the demo backend for the options and
 * sends it the response to verify.
 */
export type DemoMode = 'local' | 'backend';

/**
 * What the demo knows about the backend's health. `checking` holds until a
 * health check answers or fails; only a failed check makes it `disconnected`.
 */
export type BackendStatus = 'checking' | 'connected' | 'disconnected';

/** A ceremony the backend verified, and the user it named. */
export interface VerifiedUser {
  username: string;
}

export interface StoredCredential {
  id: string;
  name: string;
  displayName: string;
  createdAt: Date;
  transports?: string[];
  /**
   * The flow that registered it: `backend` only when the backend verified the
   * registration, `local` for Local simulation and Direct Options. Entries
   * stored before the demo recorded this have no value.
   */
  registeredIn?: DemoMode;
}

/** What every feature component of the demo shares. */
@Injectable({ providedIn: 'root' })
export class DemoStore {
  private readonly webAuthnService = inject(WebAuthnService);
  private readonly backend = inject(BackendClient);
  private readonly snackBar = inject(MatSnackBar);
  private readonly rpId =
    inject(WEBAUTHN_CONFIG).relyingParty.id ?? window.location.hostname;

  readonly support = signal<WebAuthnSupport>({
    isSupported: false,
    isPlatformAuthenticatorAvailable: false,
    isConditionalMediationAvailable: false,
  });

  readonly mode = signal<DemoMode>('local');
  readonly isBackend = computed(() => this.mode() === 'backend');
  readonly backendModeAvailable = computed(() => this.isLocalhost());

  readonly backendStatus = signal<BackendStatus>('checking');
  /** True only after a health check succeeded, and until one fails. */
  readonly backendConnected = computed(
    () => this.backendStatus() === 'connected'
  );
  readonly backendConnectionError = signal<string | null>(null);
  readonly serverChallenge = signal<string | null>(null);

  readonly isRegistering = signal(false);
  readonly isAuthenticating = signal(false);
  readonly isDirectRegistering = signal(false);
  readonly isDirectAuthenticating = signal(false);
  /**
   * True while any ceremony the visitor started runs, in any panel. The browser
   * refuses a second WebAuthn request while one is pending, so every ceremony
   * button is disabled meanwhile. The passkey-autofill request sets no flag:
   * it is a background request, and a ceremony the visitor starts aborts it.
   */
  readonly ceremonyPending = computed(
    () =>
      this.isRegistering() ||
      this.isAuthenticating() ||
      this.isDirectRegistering() ||
      this.isDirectAuthenticating()
  );

  readonly lastRegistrationResult = signal<RegistrationResponseJSON | null>(
    null
  );
  readonly lastAuthenticationResult = signal<AuthenticationResponseJSON | null>(
    null
  );
  /** Set only from a verify reply with `verified: true`. */
  readonly verifiedRegistration = signal<VerifiedUser | null>(null);
  readonly verifiedAuthentication = signal<VerifiedUser | null>(null);
  readonly storedCredentials = signal<StoredCredential[]>([]);

  /** Edited through `ngModel`; the preset and the username also feed sign-in. */
  readonly registrationForm = {
    username: 'demo-user',
    displayName: 'Demo User',
    preset: 'passkey' as PresetName,
  };

  private healthTimer: ReturnType<typeof setInterval> | undefined;
  /** Counts the health checks and the mode switches; see `checkBackendConnection`. */
  private healthCheckCount = 0;
  /** Counts the mode switches; see `modeSession`. */
  private modeSwitchCount = 0;

  constructor() {
    this.loadSupport();
    this.loadStoredCredentials();
    inject(DestroyRef).onDestroy(() => this.stopHealthPolling());
  }

  isLocalhost(): boolean {
    return (
      window.location.hostname === 'localhost' ||
      window.location.hostname === '127.0.0.1'
    );
  }

  /**
   * Asks the backend for its health. Only the latest check of the current
   * backend session sets the status: a reply from an earlier check, or one
   * that lands after the visitor left backend mode, is ignored.
   */
  checkBackendConnection(): void {
    const check = ++this.healthCheckCount;
    const isCurrent = () => check === this.healthCheckCount && this.isBackend();
    this.backend
      .health()
      .then(() => {
        if (!isCurrent()) {
          return;
        }
        this.backendStatus.set('connected');
        this.backendConnectionError.set(null);
      })
      .catch(() => {
        if (!isCurrent()) {
          return;
        }
        this.backendStatus.set('disconnected');
        this.backendConnectionError.set(
          'Cannot connect to backend. Is the server running?'
        );
      });
  }

  toggleMode(): void {
    const next: DemoMode = this.isBackend() ? 'local' : 'backend';
    this.mode.set(next);
    this.healthCheckCount++; // a check still in flight belongs to the session that ended
    this.modeSwitchCount++;
    this.clearResults();
    this.snackBar.dismiss(); // a message about the mode that ended

    if (next === 'backend') {
      this.backendStatus.set('checking');
      this.backendConnectionError.set(null);
      this.checkBackendConnection();
      this.startHealthPolling();
    } else {
      this.stopHealthPolling();
      this.serverChallenge.set(null);
    }
  }

  /**
   * The mode session a ceremony starts in. Every mode switch ends it, so a
   * switch away and back starts a new session. Capture it when the visitor
   * starts a ceremony, and call `isModeSession` before showing any outcome of
   * that ceremony.
   */
  modeSession(): number {
    return this.modeSwitchCount;
  }

  isModeSession(session: number): boolean {
    return session === this.modeSwitchCount;
  }

  /**
   * Reads the challenge the server issued from the response's client data,
   * where the authenticator signed it. Returns null when it cannot be read.
   */
  extractChallenge(
    response: RegistrationResponseJSON | AuthenticationResponseJSON
  ): string | null {
    try {
      const bytes = base64UrlToBytes(response.response.clientDataJSON);
      const clientData: unknown = JSON.parse(new TextDecoder().decode(bytes));
      const challenge = (clientData as { challenge?: unknown } | null)
        ?.challenge;
      return typeof challenge === 'string' ? challenge : null;
    } catch {
      return null;
    }
  }

  /** Random bytes as base64url, the form the library accepts in JSON options. */
  randomBase64Url(byteLength: number): string {
    return bytesToBase64Url(crypto.getRandomValues(new Uint8Array(byteLength)));
  }

  /**
   * A challenge made in the browser, for the local simulation only.
   * SECURITY: A real app must take its challenge from its server, which also
   * checks that it is used once (WebAuthn Level 3, section 13.4.3).
   */
  createLocalChallenge(): string {
    return this.randomBase64Url(32);
  }

  /**
   * Sends the response to the backend. The success state is set only when the
   * backend says `verified: true`; a rejection or a failed call leaves it null.
   * If `session` (by default the current one) has ended, this sends nothing
   * and returns false. If it ends while the backend replies, this sets, shows
   * and signals nothing and returns false.
   * `onRegistered` runs on every `verified: true` reply, even after `session`
   * has ended, because the backend has then stored the credential. If it
   * throws, the error is only logged: the backend's verification still stands.
   */
  async verifyRegistration(
    response: RegistrationResponseJSON,
    username: string,
    session = this.modeSession(),
    onRegistered: () => void = () => undefined
  ): Promise<boolean> {
    if (!this.isModeSession(session)) {
      return false;
    }
    this.verifiedRegistration.set(null);
    try {
      const reply = await this.backend.verifyRegistration(response);
      if (reply.verified) {
        try {
          onRegistered();
        } catch (error) {
          console.error(SAVE_FAILED_LOG, error);
        }
      }
      if (!this.isModeSession(session)) {
        return false;
      }
      if (!reply.verified) {
        // The browser created the passkey before the backend refused it.
        void this.signalUnknownCredential(response.id);
        if (reply.error === USERNAME_TAKEN) {
          this.showUsernameTaken();
        } else {
          this.showRejection('Registration', reply.error);
        }
        return false;
      }
      this.verifiedRegistration.set({ username });
      return true;
    } catch (error) {
      if (!this.isModeSession(session)) {
        return false;
      }
      this.handleError('Registration could not be verified', error);
      return false;
    }
  }

  /** As `verifyRegistration`; the backend names the user it signed in. */
  async verifyAuthentication(
    response: AuthenticationResponseJSON,
    session = this.modeSession()
  ): Promise<boolean> {
    if (!this.isModeSession(session)) {
      return false;
    }
    this.verifiedAuthentication.set(null);
    try {
      const reply = await this.backend.verifyAuthentication(response);
      if (!this.isModeSession(session)) {
        return false;
      }
      if (!reply.verified) {
        this.showAuthenticationRejection(response.id, reply.error);
        return false;
      }
      this.verifiedAuthentication.set({ username: reply.username ?? '' });
      return true;
    } catch (error) {
      if (!this.isModeSession(session)) {
        return false;
      }
      this.handleError('Authentication could not be verified', error);
      return false;
    }
  }

  /**
   * Stores a credential under the names the caller registered it with, and
   * with the flow that registered it.
   */
  saveCredential(
    result: RegistrationResponseJSON,
    names: { name: string; displayName: string },
    registeredIn: DemoMode
  ): void {
    const credential: StoredCredential = {
      id: result.id,
      name: names.name,
      displayName: names.displayName,
      createdAt: new Date(),
      transports: result.response.transports,
      registeredIn,
    };

    this.persistCredentials([...this.storedCredentials(), credential]);
  }

  /**
   * `saveCredential` for a ceremony's handler, which has to carry on when local
   * storage refuses the write: logs the failure and returns false. This tab's
   * list still holds the credential.
   */
  trySaveCredential(
    result: RegistrationResponseJSON,
    names: { name: string; displayName: string },
    registeredIn: DemoMode
  ): boolean {
    try {
      this.saveCredential(result, names, registeredIn);
      return true;
    } catch (error) {
      console.error(SAVE_FAILED_LOG, error);
      return false;
    }
  }

  showCredentialNotSaved(): void {
    this.snackBar.open(CREDENTIAL_NOT_SAVED_MESSAGE, 'Close', {
      duration: 7000,
      panelClass: ['error-snackbar'],
    });
  }

  removeCredential(credentialId: string): void {
    this.persistCredentials(
      this.storedCredentials().filter((cred) => cred.id !== credentialId)
    );
    this.snackBar.open('Credential removed', 'Close', { duration: 2000 });
  }

  clearAllCredentials(): void {
    this.storedCredentials.set([]);
    localStorage.removeItem(CREDENTIALS_KEY);
    this.snackBar.open('All credentials cleared', 'Close', { duration: 2000 });
  }

  showMessage(message: string, duration = 3000): void {
    this.snackBar.open(message, 'Close', { duration });
  }

  showSuccess(message: string): void {
    this.snackBar.open(message, 'Close', {
      duration: 3000,
      panelClass: ['success-snackbar'],
    });
  }

  showRejection(ceremony: string, reason?: string, duration = 7000): void {
    console.error(`${ceremony} rejected by the backend:`, reason);
    this.snackBar.open(
      `${ceremony} rejected by the backend: ${reason ?? 'no reason given'}`,
      'Close',
      { duration, panelClass: ['error-snackbar'] }
    );
  }

  handleError(message: string, error: unknown): void {
    console.error(message, error);

    // The demo backend answers 409 to registration options for one reason.
    if (
      error instanceof RemoteEndpointError &&
      error.context.operation === 'registration' &&
      error.context.status === 409
    ) {
      this.showUsernameTaken();
      return;
    }

    let errorMessage = message;
    let duration = 5000;
    const detail = (error as { message?: string } | null)?.message;

    if (error instanceof RemoteEndpointError) {
      errorMessage = `Backend error: ${error.message}`;
      if (error.context.status) {
        errorMessage += ` (HTTP ${error.context.status})`;
      }
      duration = 7000;
    } else if (error instanceof InvalidRemoteOptionsError) {
      errorMessage = `Invalid server response: ${error.message}`;
      duration = 7000;
    } else if (error instanceof CeremonyNotAllowedError) {
      errorMessage = 'The browser did not allow the operation';
      duration = 3000;
    } else if (error instanceof WebAuthnError) {
      errorMessage += `: ${error.message}`;
    } else if (detail) {
      errorMessage += `: ${detail}`;
    }

    this.snackBar.open(errorMessage, 'Close', {
      duration,
      panelClass: ['error-snackbar'],
    });
  }

  /**
   * Shows why a sign-in failed before a response could be verified. A backend
   * that does not know the named credential refuses the options; that gets the
   * same outcome as an unknown credential at verification.
   */
  handleSignInError(error: unknown, credentialId?: string): void {
    if (credentialId !== undefined && isUnknownCredentialId(error)) {
      this.showAuthenticationRejection(credentialId, UNKNOWN_CREDENTIAL);
      return;
    }
    this.handleError('Authentication failed', error);
  }

  private showUsernameTaken(): void {
    this.snackBar.open(USERNAME_TAKEN_MESSAGE, 'Close', {
      duration: 7000,
      panelClass: ['error-snackbar'],
    });
  }

  /**
   * Tells the browser that the backend does not know this credential, so that
   * the browser can remove the passkey and stop offering it. Every such signal
   * goes through here, because removing a passkey cannot be undone: nothing is
   * sent for a stored credential unless it is recorded as registered with the
   * backend. A credential that is not stored is signalled. Where the browser
   * has no Signal API this does nothing. A refusal is not the visitor's
   * concern, so it only goes to the console.
   */
  async signalUnknownCredential(credentialId: string): Promise<void> {
    if (this.mayBeRegisteredWithoutBackend(credentialId)) {
      return;
    }
    const api = (globalThis as { PublicKeyCredential?: SignalApi })
      .PublicKeyCredential;
    if (typeof api?.signalUnknownCredential !== 'function') {
      return;
    }
    try {
      await api.signalUnknownCredential({ rpId: this.rpId, credentialId });
    } catch (error) {
      console.warn('The browser refused the unknown-credential signal', error);
    }
  }

  /**
   * Looks in local storage as well as in this tab's list: another tab may have
   * stored the credential since this one loaded, and this tab's list may hold
   * one that could not be written.
   */
  private mayBeRegisteredWithoutBackend(credentialId: string): boolean {
    return [...this.storedCredentials(), ...this.readStoredCredentials()].some(
      (cred) => cred.id === credentialId && cred.registeredIn !== 'backend'
    );
  }

  /**
   * Shows the backend's rejection of a sign-in. An unknown credential also gets
   * an explanation and is passed to `signalUnknownCredential`, because this
   * backend cannot use that passkey.
   */
  private showAuthenticationRejection(
    credentialId: string,
    reason?: string
  ): void {
    if (reason !== UNKNOWN_CREDENTIAL) {
      this.showRejection('Authentication', reason);
      return;
    }
    void this.signalUnknownCredential(credentialId);
    this.showRejection(
      'Authentication',
      `${reason}. ${UNKNOWN_CREDENTIAL_HELP}`,
      UNKNOWN_CREDENTIAL_DURATION_MS
    );
  }

  /**
   * A result belongs to the mode that made it. Showing it under the other
   * mode's badge would mislabel it, for instance a backend-verified title
   * beside the local simulation.
   */
  private clearResults(): void {
    this.lastRegistrationResult.set(null);
    this.lastAuthenticationResult.set(null);
    this.verifiedRegistration.set(null);
    this.verifiedAuthentication.set(null);
  }

  private startHealthPolling(): void {
    this.stopHealthPolling();
    this.healthTimer = setInterval(
      () => this.checkBackendConnection(),
      HEALTH_CHECK_INTERVAL_MS
    );
  }

  private stopHealthPolling(): void {
    clearInterval(this.healthTimer);
    this.healthTimer = undefined;
  }

  private loadSupport(): void {
    this.webAuthnService.getSupport().subscribe({
      next: (support) => this.support.set(support),
      error: (error) =>
        this.handleError('Failed to check WebAuthn support', error),
    });
  }

  private loadStoredCredentials(): void {
    this.storedCredentials.set(this.readStoredCredentials());
  }

  /** The list in local storage; empty when there is none or it cannot be read. */
  private readStoredCredentials(): StoredCredential[] {
    try {
      const stored = localStorage.getItem(CREDENTIALS_KEY);
      if (!stored) {
        return [];
      }
      return (
        JSON.parse(stored) as (Omit<StoredCredential, 'createdAt'> & {
          createdAt: string;
        })[]
      ).map((cred) => ({ ...cred, createdAt: new Date(cred.createdAt) }));
    } catch (error) {
      console.error('Failed to load stored credentials:', error);
      return [];
    }
  }

  private persistCredentials(credentials: StoredCredential[]): void {
    this.storedCredentials.set(credentials);
    localStorage.setItem(CREDENTIALS_KEY, JSON.stringify(credentials));
  }
}

/**
 * The status alone does not say this: a wrong path or another server on the
 * port answers 404 too. The library keeps the HTTP error as the `cause`.
 */
function isUnknownCredentialId(error: unknown): boolean {
  if (!(error instanceof RemoteEndpointError) || error.context.status !== 404) {
    return false;
  }
  const body = (error.cause as { error?: { error?: unknown } } | undefined)
    ?.error;
  return body?.error === UNKNOWN_CREDENTIAL_ID;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function base64UrlToBytes(text: string): Uint8Array {
  const base64 = text.replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '='));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}
