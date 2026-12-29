import { provideHttpClient } from '@angular/common/http';
import {
  ApplicationConfig,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import { provideAnimationsAsync } from '@angular/platform-browser/animations/async';
import { provideRouter } from '@angular/router';
import { provideWebAuthn } from 'ngx-webauthn';
import { appRoutes } from './app.routes';
import { BACKEND_URL } from './state/backend-client';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(appRoutes),
    provideAnimationsAsync(),
    provideHttpClient(),
    provideWebAuthn({
      relyingParty: {
        // Required: Human-readable name for your application
        name: 'WebAuthn Demo',
        // The page's own host, so that localhost and GitHub Pages both work
        id: window.location.hostname,
      },
      // Optional configuration overrides
      defaultTimeout: 60000, // 60 seconds
      // Remote endpoints configuration for backend integration
      remoteEndpoints: {
        registration: `${BACKEND_URL}/api/webauthn/register/options`,
        authentication: `${BACKEND_URL}/api/webauthn/authenticate/options`,
        requestOptions: {
          timeout: 10000, // 10 seconds network timeout
        },
      },
      // You can add more options here:
      // defaultAuthenticatorSelection: { userVerification: 'preferred' },
      // defaultAttestation: 'none',
      // defaultAlgorithms: [custom algorithms]
    }),
  ],
};
