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

/**
 * Determines the appropriate RP ID based on the current hostname
 */
function getRpId(): string {
  if (typeof window === 'undefined') {
    return 'localhost'; // Fallback for SSR
  }

  const hostname = window.location.hostname;

  // For localhost development
  if (hostname === 'localhost' || hostname === '127.0.0.1') {
    return 'localhost';
  }

  // For GitHub Pages deployment
  if (hostname === 'jonnyheavey.github.io') {
    return 'jonnyheavey.github.io';
  }

  // For any other deployment, use the current hostname
  return hostname;
}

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
        // Dynamically set the RP ID based on the current hostname
        // This ensures the demo works on both localhost and GitHub Pages
        id: getRpId(),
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
