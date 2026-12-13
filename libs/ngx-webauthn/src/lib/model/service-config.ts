/**
 * Service-level configuration for WebAuthn operations
 *
 * These interfaces define the global configuration that affects the entire WebAuthn service,
 * including relying party information and default settings.
 */

import { InjectionToken } from '@angular/core';
import { DEFAULT_PUB_KEY_CRED_PARAMS } from '../presets/webauthn.presets';

/**
 * Configuration of the WebAuthn service, given to `provideWebAuthn`.
 */
export interface WebAuthnConfig {
  /**
   * The relying party. `name` is shown to the user; `id` is a domain string
   * that scopes credentials, and when absent the browser uses the page's host.
   * Set it deliberately for production: it decides which credentials a user
   * can sign in with.
   * @example { name: 'ACME Corporation', id: 'example.com' }
   */
  relyingParty: PublicKeyCredentialRpEntity;

  /**
   * Default timeout for WebAuthn operations in milliseconds
   * @default 60000
   */
  defaultTimeout?: number;

  /**
   * Default public key credential algorithms in order of preference
   * @default [ES256, RS256]
   */
  defaultAlgorithms?: PublicKeyCredentialParameters[];

  /**
   * Default attestation conveyance preference
   * @default "none"
   */
  defaultAttestation?: AttestationConveyancePreference;

  /**
   * Default authenticator selection criteria. Its `userVerification` is also
   * the default for authentication options built from a config.
   * @default { userVerification: 'preferred' }
   */
  defaultAuthenticatorSelection?: AuthenticatorSelectionCriteria;

  /**
   * Optional remote endpoints for fetching WebAuthn options from server
   */
  remoteEndpoints?: {
    /**
     * Absolute URL for fetching PublicKeyCredentialCreationOptionsJSON
     * @example "https://api.example.com/webauthn/registration/options"
     */
    registration?: string;

    /**
     * Absolute URL for fetching PublicKeyCredentialRequestOptionsJSON
     * @example "https://api.example.com/webauthn/authentication/options"
     */
    authentication?: string;

    /** HTTP request configuration */
    requestOptions?: {
      /**
       * Network timeout in milliseconds for the options request, apart from
       * the ceremony's timeout. A value of `0` is kept and passed to the RxJS
       * `timeout` operator, so the request fails with `WebAuthnTimeoutError`
       * at once.
       *
       * @default 10000
       */
      timeout?: number;
    };
  };
}

/**
 * Default configuration for WebAuthn service
 * Note: relyingParty must be provided by the application
 *
 * Frozen, with every object inside it, because each config that
 * `createWebAuthnConfig` builds shares these objects.
 */
export const DEFAULT_WEBAUTHN_CONFIG: Omit<WebAuthnConfig, 'relyingParty'> =
  deepFreeze({
    defaultTimeout: 60000,
    defaultAlgorithms: DEFAULT_PUB_KEY_CRED_PARAMS.map((params) => ({
      ...params,
    })),
    defaultAttestation: 'none',
    defaultAuthenticatorSelection: {
      userVerification: 'preferred',
    },
  });

/**
 * Injection token for WebAuthn configuration
 */
export const WEBAUTHN_CONFIG = new InjectionToken<WebAuthnConfig>(
  'WEBAUTHN_CONFIG'
);

/**
 * Fills the defaults of a WebAuthn configuration. A value you set wins; a
 * field that is missing or `undefined` takes the default.
 * @param config Your configuration, with the required relying party
 * @returns The configuration with every default filled
 */
export function createWebAuthnConfig(config: WebAuthnConfig): WebAuthnConfig {
  const given = Object.fromEntries(
    Object.entries(config).filter(([, value]) => value !== undefined)
  );

  return { ...DEFAULT_WEBAUTHN_CONFIG, ...given } as WebAuthnConfig;
}

function deepFreeze<T extends object>(value: T): T {
  for (const nested of Object.values(value)) {
    if (nested !== null && typeof nested === 'object') {
      deepFreeze(nested);
    }
  }
  Object.freeze(value);
  return value;
}
