/**
 * WebAuthn Providers
 * Modern Angular standalone provider function for WebAuthn service
 */

import type { EnvironmentProviders } from '@angular/core';
import { makeEnvironmentProviders } from '@angular/core';
import type { WebAuthnConfig } from '../model/service-config';
import { WEBAUTHN_CONFIG, createWebAuthnConfig } from '../model/service-config';

/**
 * Provides the WebAuthn configuration. `WebAuthnService` is `providedIn: 'root'`
 * and reads this configuration from the root injector, so provide it in the
 * application's root providers. A route's providers do not reach the service.
 *
 * @param config The configuration; `relyingParty` is required, every other
 * field has a default
 * @returns Environment providers for the application config
 *
 * @example
 * ```typescript
 * // app.config.ts
 * export const appConfig: ApplicationConfig = {
 *   providers: [
 *     provideWebAuthn({
 *       relyingParty: { name: 'My App', id: 'myapp.com' },
 *       defaultTimeout: 30000,
 *     }),
 *   ],
 * };
 * ```
 */
export function provideWebAuthn(config: WebAuthnConfig): EnvironmentProviders {
  return makeEnvironmentProviders([
    {
      provide: WEBAUTHN_CONFIG,
      useValue: createWebAuthnConfig(config),
    },
  ]);
}
