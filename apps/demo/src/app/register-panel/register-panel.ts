import { Component, computed, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { RegisterConfig, WebAuthnService } from 'ngx-webauthn';
import { ResultView } from '../result-view/result-view';
import { DemoStore } from '../state/demo.store';

@Component({
  selector: 'app-register-panel',
  imports: [
    FormsModule,
    MatButtonModule,
    MatCardModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatProgressSpinnerModule,
    ResultView,
  ],
  templateUrl: './register-panel.html',
  styleUrl: './register-panel.scss',
})
export class RegisterPanel {
  protected readonly store = inject(DemoStore);
  private readonly webAuthnService = inject(WebAuthnService);

  protected readonly resultTitle = computed(() => {
    const verified = this.store.verifiedRegistration();
    return verified
      ? `Registration verified by the backend for ${verified.username}`
      : 'Credential created in the browser (local simulation, not verified)';
  });

  protected isRegistrationFormValid(): boolean {
    return !!(
      this.store.registrationForm.username?.trim() &&
      this.store.registrationForm.displayName?.trim()
    );
  }

  protected register(): void {
    if (!this.isRegistrationFormValid()) {
      this.store.showMessage('Please fill in all required fields');
      return;
    }

    if (this.store.isBackend()) {
      this.registerWithBackend();
    } else {
      this.registerLocally();
    }
  }

  private registerLocally(): void {
    const form = this.store.registrationForm;
    const session = this.store.modeSession();
    this.store.isRegistering.set(true);
    this.store.lastRegistrationResult.set(null);
    this.store.verifiedRegistration.set(null);

    const config: RegisterConfig = {
      username: form.username,
      // A random user handle; a real app gets it from its server
      userId: crypto.getRandomValues(new Uint8Array(64)),
      displayName: form.displayName,
      preset: form.preset,
      // SECURITY: A real app takes its challenge from its server. This
      // simulation makes one in the browser, and nothing verifies the result.
      challenge: this.store.createLocalChallenge(),
      // Note: relying party configuration is handled at the application level
      // via provideWebAuthn() in app.config.ts
    };

    let options: PublicKeyCredentialCreationOptions;
    try {
      options = this.webAuthnService.buildRegistrationOptions(config);
    } catch (error) {
      this.store.handleError('Registration failed', error);
      this.store.isRegistering.set(false);
      return;
    }

    this.webAuthnService.register(options).subscribe({
      next: (result) => {
        const saved = this.store.trySaveCredential(
          result,
          { name: form.username, displayName: form.displayName },
          'local'
        );
        // An outcome shown after a mode switch would mislabel it.
        if (this.store.isModeSession(session)) {
          this.store.lastRegistrationResult.set(result);
          if (saved) {
            this.store.showMessage(
              'Credential created. Local simulation: nothing verified it.'
            );
          } else {
            this.store.showCredentialNotSaved();
          }
        }
        this.store.isRegistering.set(false);
      },
      error: (error) => {
        if (this.store.isModeSession(session)) {
          this.store.handleError('Registration failed', error);
        }
        this.store.isRegistering.set(false);
      },
    });
  }

  private registerWithBackend(): void {
    const form = this.store.registrationForm;
    const { username, displayName } = form;
    const session = this.store.modeSession();
    this.store.isRegistering.set(true);
    this.store.lastRegistrationResult.set(null);
    this.store.verifiedRegistration.set(null);

    this.webAuthnService
      .registerRemote({ username, displayName, preset: form.preset })
      .subscribe({
        next: (result) => {
          if (!this.store.isModeSession(session)) {
            this.store.isRegistering.set(false);
            return;
          }
          this.store.serverChallenge.set(this.store.extractChallenge(result));
          void this.finishWithBackend(
            result,
            { name: username, displayName },
            session
          );
        },
        error: (error) => {
          if (this.store.isModeSession(session)) {
            this.store.handleError('Registration failed', error);
          }
          this.store.isRegistering.set(false);
        },
      });
  }

  /**
   * Shows success only when the backend verifies the response. A verified
   * credential is saved even if the visitor has switched mode meanwhile.
   */
  private async finishWithBackend(
    result: RegistrationResponseJSON,
    names: { name: string; displayName: string },
    session: number
  ): Promise<void> {
    let saved = true;
    const verified = await this.store.verifyRegistration(
      result,
      names.name,
      session,
      () => {
        saved = this.store.trySaveCredential(result, names, 'backend');
      }
    );
    if (verified) {
      this.store.lastRegistrationResult.set(result);
      if (saved) {
        this.store.showSuccess('Registration verified by the backend.');
      } else {
        this.store.showCredentialNotSaved();
      }
    }
    this.store.isRegistering.set(false);
  }
}
