import { Component, computed, effect, inject, untracked } from '@angular/core';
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
   * The mode in which an autofill sign-in ended the request. The request does
   * not start again in that mode until another ceremony has run, so that an
   * authenticator that answers at once is not asked in a loop.
   */
  private settledMode: DemoMode | null = null;

  constructor() {
    // One autofill request waits while the page is idle. A ceremony the user
    // starts, in any panel, aborts it, and it starts again when that ends.
    effect((onCleanup) => {
      const mode = this.store.mode();
      const idle =
        !this.store.isAuthenticating() &&
        !this.store.isRegistering() &&
        !this.store.isDirectRegistering() &&
        !this.store.isDirectAuthenticating();
      if (!this.autofillAvailable() || !idle) {
        this.settledMode = null;
        return;
      }
      if (this.settledMode === mode) {
        return;
      }
      const subscription = untracked(() => this.startAutofill(mode));
      onCleanup(() => subscription.unsubscribe());
    });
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
        this.showLocalResult(result);
        this.store.isAuthenticating.set(false);
      },
      error: (error) => {
        this.store.handleError('Authentication failed', error);
        this.store.isAuthenticating.set(false);
      },
    });
  }

  private authenticateWithBackend(credentialId?: string): void {
    const form = this.store.registrationForm;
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
          this.store.serverChallenge.set(this.store.extractChallenge(result));
          void this.finishWithBackend(result);
        },
        error: (error) => {
          this.store.handleError('Authentication failed', error);
          this.store.isAuthenticating.set(false);
        },
      });
  }

  /** Shows success only when the backend verifies the response. */
  private async finishWithBackend(
    result: AuthenticationResponseJSON
  ): Promise<void> {
    await this.verifyAndShow(result);
    this.store.isAuthenticating.set(false);
  }

  private async verifyAndShow(
    result: AuthenticationResponseJSON
  ): Promise<void> {
    if (await this.store.verifyAuthentication(result)) {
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

  /**
   * Starts the autofill request: the browser fills the field with the
   * passkeys for this site and the ceremony ends when the user picks one.
   */
  private startAutofill(mode: DemoMode): Subscription {
    const ceremony = { mediation: 'conditional' } as const;
    const next = (result: AuthenticationResponseJSON) => {
      this.settledMode = mode;
      this.store.lastAuthenticationResult.set(null);
      if (mode === 'local') {
        this.showLocalResult(result);
        return;
      }
      this.store.serverChallenge.set(this.store.extractChallenge(result));
      void this.verifyAndShow(result);
    };
    // Another ceremony aborts the request, and the browser refuses it when
    // the user dismisses the field or the request times out. Neither is a fault.
    const error = (reason: unknown) => {
      if (
        !(reason instanceof CeremonyAbortedError) &&
        !(reason instanceof CeremonyNotAllowedError)
      ) {
        this.store.handleError('Passkey autofill failed', reason);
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
      this.store.handleError('Passkey autofill failed', reason);
      return Subscription.EMPTY;
    }
    return this.webAuthnService
      .authenticate(options, ceremony)
      .subscribe({ next, error });
  }
}
