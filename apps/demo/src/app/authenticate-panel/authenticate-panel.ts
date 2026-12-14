import {
  Component,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatDividerModule } from '@angular/material/divider';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import {
  AuthenticateConfig,
  CeremonyAbortedError,
  CeremonyNotAllowedError,
  WebAuthnService,
} from 'ngx-webauthn';
import { Subscription } from 'rxjs';
import { CredentialList } from '../credential-list/credential-list';
import { ResultView } from '../result-view/result-view';
import { DemoMode, DemoStore } from '../state/demo.store';

@Component({
  selector: 'app-authenticate-panel',
  imports: [
    CredentialList,
    MatButtonModule,
    MatCardModule,
    MatDividerModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatProgressSpinnerModule,
    ResultView,
  ],
  templateUrl: './authenticate-panel.html',
  styleUrl: './authenticate-panel.scss',
})
export class AuthenticatePanel {
  protected readonly store = inject(DemoStore);
  private readonly webAuthnService = inject(WebAuthnService);

  /** The field is offered only where the browser can fill it with passkeys. */
  protected readonly autofillAvailable = computed(
    () => this.store.support().isConditionalMediationAvailable
  );

  /**
   * Whether an autofill request may run. Being available and idle is not
   * enough to start one: the visitor must also have the field focused. In
   * backend mode the backend must also be confirmed healthy, so that a request
   * the visitor did not ask for never reaches a backend that may be down.
   */
  private readonly autofillAllowed = computed(
    () =>
      this.autofillAvailable() &&
      (!this.store.isBackend() || this.store.backendConnected()) &&
      !this.store.ceremonyPending()
  );

  /** Why the last autofill request failed, shown under the field. */
  protected readonly autofillProblem = signal<string | null>(null);

  /** Tells the visitor why no request runs while the backend is unconfirmed. */
  protected readonly autofillWaitingForBackend = computed(
    () => this.store.isBackend() && !this.store.backendConnected()
  );

  private autofillFieldFocused = false;
  private autofillRequest = Subscription.EMPTY;

  constructor() {
    // A request starts only when the field is focused. A ceremony the visitor
    // starts in any panel, a mode switch, or the backend ceasing to be
    // confirmed healthy cancels it. When the request may run again, a new one
    // starts if the field still has focus, else on its next focus.
    effect((onCleanup) => {
      this.store.mode(); // read so that a mode switch cancels the request
      onCleanup(() => {
        this.autofillRequest.unsubscribe();
        // A failure belongs to the mode and backend session that produced it.
        this.autofillProblem.set(null);
      });
      if (this.autofillAllowed()) {
        untracked(() => this.startAutofillIfFocused());
      }
    });
  }

  protected onAutofillFocus(): void {
    this.autofillFieldFocused = true;
    if (this.autofillAllowed()) {
      this.startAutofillIfFocused();
    }
  }

  /** The request stays pending: the browser's passkey prompt can take focus. */
  protected onAutofillBlur(): void {
    this.autofillFieldFocused = false;
  }

  protected readonly resultTitle = computed(() => {
    const verified = this.store.verifiedAuthentication();
    return verified
      ? `Authentication verified by the backend for ${verified.username}`
      : 'Assertion returned by the authenticator (local simulation, not verified)';
  });

  /** Signs in with one credential, or with any when no id is given. */
  protected authenticate(credentialId?: string): void {
    if (this.store.isBackend()) {
      this.authenticateWithBackend(credentialId);
    } else {
      this.authenticateLocally(credentialId);
    }
  }

  private authenticateLocally(credentialId?: string): void {
    const session = this.store.modeSession();
    this.store.isAuthenticating.set(true);
    this.store.lastAuthenticationResult.set(null);
    this.store.verifiedAuthentication.set(null);

    const config: AuthenticateConfig = {
      preset: this.store.registrationForm.preset, // Use same preset for consistency
      allowCredentials: credentialId ? [credentialId] : undefined,
      // SECURITY: A real app takes its challenge from its server. This
      // simulation makes one in the browser, and nothing verifies the result.
      challenge: this.store.createLocalChallenge(),
    };

    let options: PublicKeyCredentialRequestOptions;
    try {
      options = this.webAuthnService.buildAuthenticationOptions(config);
    } catch (error) {
      this.store.handleError('Authentication failed', error);
      this.store.isAuthenticating.set(false);
      return;
    }

    this.webAuthnService.authenticate(options).subscribe({
      next: (result) => {
        // An outcome shown after a mode switch would mislabel it.
        if (this.store.isModeSession(session)) {
          this.showLocalResult(result);
        }
        this.store.isAuthenticating.set(false);
      },
      error: (error) => {
        if (this.store.isModeSession(session)) {
          this.store.handleError('Authentication failed', error);
        }
        this.store.isAuthenticating.set(false);
      },
    });
  }

  private authenticateWithBackend(credentialId?: string): void {
    const form = this.store.registrationForm;
    const session = this.store.modeSession();
    this.store.isAuthenticating.set(true);
    this.store.lastAuthenticationResult.set(null);
    this.store.verifiedAuthentication.set(null);

    this.webAuthnService
      .authenticateRemote({
        username: form.username,
        credentialId,
        preset: form.preset,
      })
      .subscribe({
        next: (result) => {
          if (!this.store.isModeSession(session)) {
            this.store.isAuthenticating.set(false);
            return;
          }
          this.store.serverChallenge.set(this.store.extractChallenge(result));
          void this.finishWithBackend(result, session);
        },
        error: (error) => {
          if (this.store.isModeSession(session)) {
            this.store.handleError('Authentication failed', error);
          }
          this.store.isAuthenticating.set(false);
        },
      });
  }

  /** Shows success only when the backend verifies the response. */
  private async finishWithBackend(
    result: AuthenticationResponseJSON,
    session: number
  ): Promise<void> {
    await this.verifyAndShow(result, session);
    this.store.isAuthenticating.set(false);
  }

  private async verifyAndShow(
    result: AuthenticationResponseJSON,
    session: number
  ): Promise<void> {
    if (await this.store.verifyAuthentication(result, session)) {
      this.store.lastAuthenticationResult.set(result);
      this.store.showSuccess('Authentication verified by the backend.');
    }
  }

  private showLocalResult(result: AuthenticationResponseJSON): void {
    this.store.verifiedAuthentication.set(null);
    this.store.lastAuthenticationResult.set(result);
    this.store.showMessage(
      'Assertion returned. Local simulation: nothing verified it.'
    );
  }

  private startAutofillIfFocused(): void {
    if (this.autofillFieldFocused && this.autofillRequest.closed) {
      this.autofillProblem.set(null);
      this.autofillRequest = this.startAutofill(this.store.mode());
    }
  }

  /**
   * Starts the autofill request: the browser fills the field with the
   * passkeys for this site and the ceremony ends when the user picks one.
   */
  private startAutofill(mode: DemoMode): Subscription {
    const ceremony = { mediation: 'conditional' } as const;
    const session = this.store.modeSession();
    const next = (result: AuthenticationResponseJSON) => {
      if (!this.store.isModeSession(session)) {
        return;
      }
      this.store.lastAuthenticationResult.set(null);
      if (mode === 'local') {
        this.showLocalResult(result);
        return;
      }
      this.store.serverChallenge.set(this.store.extractChallenge(result));
      void this.verifyAndShow(result, session);
    };
    // Another ceremony aborts the request, and the browser refuses it when
    // the user dismisses the field or the request times out. Neither is a fault.
    // Any other failure shows under the field: the visitor did not ask for a
    // sign-in, so it raises no error message.
    const error = (reason: unknown) => {
      if (
        this.store.isModeSession(session) &&
        !(reason instanceof CeremonyAbortedError) &&
        !(reason instanceof CeremonyNotAllowedError)
      ) {
        this.showAutofillProblem(reason);
      }
    };

    if (mode === 'backend') {
      return this.webAuthnService
        .authenticateRemote(
          { preset: this.store.registrationForm.preset },
          ceremony
        )
        .subscribe({ next, error });
    }

    let options: PublicKeyCredentialRequestOptions;
    try {
      options = this.webAuthnService.buildAuthenticationOptions({
        preset: this.store.registrationForm.preset,
        // SECURITY: A real app takes its challenge from its server. This
        // simulation makes one in the browser, and nothing verifies the result.
        challenge: this.store.createLocalChallenge(),
      });
    } catch (reason) {
      this.showAutofillProblem(reason);
      return Subscription.EMPTY;
    }
    return this.webAuthnService
      .authenticate(options, ceremony)
      .subscribe({ next, error });
  }

  private showAutofillProblem(reason: unknown): void {
    console.error('Passkey autofill failed', reason);
    const detail = (reason as { message?: unknown } | null)?.message;
    this.autofillProblem.set(
      typeof detail === 'string' && detail
        ? `Passkey autofill failed: ${detail}`
        : 'Passkey autofill failed'
    );
  }
}
