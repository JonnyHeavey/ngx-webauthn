import { Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSelectModule } from '@angular/material/select';
import { WEBAUTHN_CONFIG, WebAuthnService } from 'ngx-webauthn';
import { DemoStore } from '../state/demo.store';

@Component({
  selector: 'app-direct-options',
  imports: [
    FormsModule,
    MatButtonModule,
    MatCardModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatProgressSpinnerModule,
    MatSelectModule,
  ],
  templateUrl: './direct-options.html',
  styleUrl: './direct-options.scss',
})
export class DirectOptions {
  protected readonly store = inject(DemoStore);
  private readonly webAuthnService = inject(WebAuthnService);
  private readonly relyingParty = inject(WEBAUTHN_CONFIG).relyingParty;

  protected readonly directOptionsForm = {
    username: 'direct-user',
    displayName: 'Direct User',
    timeout: 60000,
    userVerification: 'preferred' as UserVerificationRequirement,
    attestation: 'none' as AttestationConveyancePreference,
    residentKey: 'preferred' as ResidentKeyRequirement,
    algorithms: [-7, -257] as number[], // ES256 and RS256
  };

  protected registerWithDirectOptions(): void {
    if (!this.isDirectOptionsFormValid()) {
      return;
    }

    const session = this.store.modeSession();
    this.store.isDirectRegistering.set(true);
    this.store.verifiedRegistration.set(null);
    const { username, displayName } = this.directOptionsForm;

    // The options in their JSON form: the ids are base64url text, which the
    // library parses. The ids of the stored credentials already are.
    // The exclude list holds only this username's credentials: the user handle
    // is random per registration and is not stored, so the username is what
    // identifies "the same account" here. Excluding another user's credential
    // would block registering this one on the same authenticator.
    // SECURITY: A real app takes its challenge from its server. This
    // simulation makes one in the browser, and nothing verifies the result.
    const customOptions: PublicKeyCredentialCreationOptionsJSON = {
      challenge: this.store.createLocalChallenge(),
      rp: { ...this.relyingParty },
      user: {
        // A random handle, never derived from the username (WebAuthn L3 14.6.1)
        id: this.store.randomBase64Url(32),
        name: username,
        displayName,
      },
      pubKeyCredParams: this.directOptionsForm.algorithms.map((alg) => ({
        type: 'public-key',
        alg: alg,
      })),
      timeout: this.directOptionsForm.timeout,
      attestation: this.directOptionsForm.attestation,
      authenticatorSelection: {
        userVerification: this.directOptionsForm.userVerification,
        residentKey: this.directOptionsForm.residentKey,
      },
      excludeCredentials: this.store
        .storedCredentials()
        .filter((cred) => cred.name === username)
        .map((cred) => ({ type: 'public-key', id: cred.id })),
    };

    this.webAuthnService.register(customOptions).subscribe({
      next: (result) => {
        const saved = this.store.trySaveCredential(
          result,
          { name: username, displayName },
          'local'
        );
        // A mode switch drops the outcome of every ceremony still running.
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
        this.store.isDirectRegistering.set(false);
      },
      error: (error) => {
        if (this.store.isModeSession(session)) {
          this.store.handleError('Registration failed', error);
        }
        this.store.isDirectRegistering.set(false);
      },
    });
  }

  protected authenticateWithDirectOptions(): void {
    const session = this.store.modeSession();
    this.store.isDirectAuthenticating.set(true);
    this.store.verifiedAuthentication.set(null);

    // SECURITY: A real app takes its challenge from its server. This
    // simulation makes one in the browser, and nothing verifies the result.
    const customOptions: PublicKeyCredentialRequestOptionsJSON = {
      challenge: this.store.createLocalChallenge(),
      rpId: this.relyingParty.id,
      timeout: this.directOptionsForm.timeout,
      userVerification: this.directOptionsForm.userVerification,
      allowCredentials: this.store.storedCredentials().map((cred) => ({
        type: 'public-key',
        id: cred.id,
        transports: cred.transports as AuthenticatorTransport[],
      })),
    };

    this.webAuthnService.authenticate(customOptions).subscribe({
      next: (result) => {
        // A mode switch drops the outcome of every ceremony still running.
        if (this.store.isModeSession(session)) {
          this.store.lastAuthenticationResult.set(result);
          this.store.showMessage(
            'Assertion returned. Local simulation: nothing verified it.'
          );
        }
        this.store.isDirectAuthenticating.set(false);
      },
      error: (error) => {
        if (this.store.isModeSession(session)) {
          this.store.handleError('Authentication failed', error);
        }
        this.store.isDirectAuthenticating.set(false);
      },
    });
  }

  protected isDirectOptionsFormValid(): boolean {
    return (
      this.directOptionsForm.username.trim() !== '' &&
      this.directOptionsForm.displayName.trim() !== '' &&
      this.directOptionsForm.timeout > 0 &&
      this.directOptionsForm.algorithms.length > 0
    );
  }

  protected getDirectOptionsPreview(): string {
    const registrationOptions = {
      rp: { ...this.relyingParty },
      user: {
        name: this.directOptionsForm.username,
        displayName: this.directOptionsForm.displayName,
        id: '[random user handle]',
      },
      pubKeyCredParams: this.directOptionsForm.algorithms.map((alg) => ({
        type: 'public-key',
        alg: alg,
      })),
      timeout: this.directOptionsForm.timeout,
      attestation: this.directOptionsForm.attestation,
      authenticatorSelection: {
        userVerification: this.directOptionsForm.userVerification,
        residentKey: this.directOptionsForm.residentKey,
      },
      challenge: '[challenge made in the browser]',
      excludeCredentials: '[stored credentials of this username]',
    };

    return JSON.stringify(registrationOptions, null, 2);
  }
}
