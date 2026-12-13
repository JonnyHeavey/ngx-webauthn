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
  WebAuthnError,
  WebAuthnService,
  WebAuthnSupport,
} from 'ngx-webauthn';
import { BackendClient } from './backend-client';

const CREDENTIALS_KEY = 'webauthn-demo-credentials';
const HEALTH_CHECK_INTERVAL_MS = 30000;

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
}

/** What every feature component of the demo shares. */
@Injectable({ providedIn: 'root' })
export class DemoStore {
  private readonly webAuthnService = inject(WebAuthnService);
  private readonly backend = inject(BackendClient);
  private readonly snackBar = inject(MatSnackBar);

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
   * True while any ceremony the visitor started runs, in any panel. The library
   * allows one at a time, so every ceremony button is disabled meanwhile. The
   * passkey-autofill request sets no flag: it is a background request, and a
   * ceremony the visitor starts aborts it.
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

  checkBackendConnection(): void {
    this.backend
      .health()
      .then(() => {
        this.backendStatus.set('connected');
        this.backendConnectionError.set(null);
      })
      .catch(() => {
        this.backendStatus.set('disconnected');
        this.backendConnectionError.set(
          'Cannot connect to backend. Is the server running?'
        );
      });
  }

  toggleMode(): void {
    const next: DemoMode = this.isBackend() ? 'local' : 'backend';
    this.mode.set(next);
    this.clearResults();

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
   */
  async verifyRegistration(
    response: RegistrationResponseJSON,
    username: string
  ): Promise<boolean> {
    this.verifiedRegistration.set(null);
    try {
      const reply = await this.backend.verifyRegistration(response);
      if (!reply.verified) {
        this.showRejection('Registration', reply.error);
        return false;
      }
      this.verifiedRegistration.set({ username });
      return true;
    } catch (error) {
      this.handleError('Registration could not be verified', error);
      return false;
    }
  }

  /** As `verifyRegistration`; the backend names the user it signed in. */
  async verifyAuthentication(
    response: AuthenticationResponseJSON
  ): Promise<boolean> {
    this.verifiedAuthentication.set(null);
    try {
      const reply = await this.backend.verifyAuthentication(response);
      if (!reply.verified) {
        this.showRejection('Authentication', reply.error);
        return false;
      }
      this.verifiedAuthentication.set({ username: reply.username ?? '' });
      return true;
    } catch (error) {
      this.handleError('Authentication could not be verified', error);
      return false;
    }
  }

  /** Stores a credential under the names the caller registered it with. */
  saveCredential(
    result: RegistrationResponseJSON,
    names: { name: string; displayName: string }
  ): void {
    const credential: StoredCredential = {
      id: result.id,
      name: names.name,
      displayName: names.displayName,
      createdAt: new Date(),
      transports: result.response.transports,
    };

    this.persistCredentials([...this.storedCredentials(), credential]);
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

  showRejection(ceremony: string, reason?: string): void {
    console.error(`${ceremony} rejected by the backend:`, reason);
    this.snackBar.open(
      `${ceremony} rejected by the backend: ${reason ?? 'no reason given'}`,
      'Close',
      { duration: 7000, panelClass: ['error-snackbar'] }
    );
  }

  handleError(message: string, error: unknown): void {
    console.error(message, error);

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
    const stored = localStorage.getItem(CREDENTIALS_KEY);
    if (stored) {
      try {
        const credentials = (
          JSON.parse(stored) as (Omit<StoredCredential, 'createdAt'> & {
            createdAt: string;
          })[]
        ).map((cred) => ({ ...cred, createdAt: new Date(cred.createdAt) }));
        this.storedCredentials.set(credentials);
      } catch (error) {
        console.error('Failed to load stored credentials:', error);
      }
    }
  }

  private persistCredentials(credentials: StoredCredential[]): void {
    this.storedCredentials.set(credentials);
    localStorage.setItem(CREDENTIALS_KEY, JSON.stringify(credentials));
  }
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
