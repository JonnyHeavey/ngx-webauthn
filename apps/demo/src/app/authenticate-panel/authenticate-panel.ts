import { Component, computed, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatDividerModule } from '@angular/material/divider';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { AuthenticateConfig, WebAuthnService } from 'ngx-webauthn';
import { CredentialList } from '../credential-list/credential-list';
import { ResultView } from '../result-view/result-view';
import { DemoStore } from '../state/demo.store';

@Component({
  selector: 'app-authenticate-panel',
  imports: [
    CredentialList,
    MatButtonModule,
    MatCardModule,
    MatDividerModule,
    MatIconModule,
    MatProgressSpinnerModule,
    ResultView,
  ],
  templateUrl: './authenticate-panel.html',
  styleUrl: './authenticate-panel.scss',
})
export class AuthenticatePanel {
  protected readonly store = inject(DemoStore);
  private readonly webAuthnService = inject(WebAuthnService);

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
        this.store.lastAuthenticationResult.set(result);
        this.store.showSuccess(
          'Assertion returned. Local simulation: nothing verified it.'
        );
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
    if (await this.store.verifyAuthentication(result)) {
      this.store.lastAuthenticationResult.set(result);
      this.store.showSuccess('Authentication verified by the backend.');
    }
    this.store.isAuthenticating.set(false);
  }
}
