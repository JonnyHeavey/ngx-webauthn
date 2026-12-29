/**
 * Operation-level configuration interfaces for WebAuthn operations
 *
 * The input of `buildRegistrationOptions` and `buildAuthenticationOptions`. A
 * config can name a preset and override any of its fields. The inherited fields
 * keep the types of the standard WebAuthn options.
 */

import type { PresetName } from '../presets/webauthn.presets';

// Re-export PresetName for convenience
export type { PresetName } from '../presets/webauthn.presets';

/**
 * Configuration for WebAuthn credential registration
 *
 * Preset config for `buildRegistrationOptions`. Fields left out take the
 * preset's value, then the service default.
 */
export interface RegisterConfig
  extends Partial<
    Pick<
      PublicKeyCredentialCreationOptions,
      | 'timeout'
      | 'attestation'
      | 'authenticatorSelection'
      | 'pubKeyCredParams'
      | 'extensions'
    >
  > {
  /**
   * Username for the credential
   * This is used as user.name, and as user.displayName when none is given
   */
  username: string;

  /**
   * Optional preset to use as base configuration. See the preset constants
   * (`PASSKEY_PRESET` and the others) for what each sets.
   */
  preset?: PresetName;

  /**
   * Display name for the user (optional override)
   * If not provided, defaults to the username
   */
  displayName?: string;

  /**
   * Relying party for this call (optional). When absent, the builder uses
   * `relyingParty` from `provideWebAuthn`.
   */
  rp?: PublicKeyCredentialRpEntity;

  /**
   * Challenge for the registration (required)
   * Must be provided by the server for security
   * A string is base64url; any other value is the raw bytes
   * The builder throws `InvalidOptionsError` if it is empty or decodes to no
   * bytes
   */
  challenge: Base64URLString | BufferSource;

  /**
   * Credentials to exclude from registration (optional override)
   * Credential ids as base64url strings, or full descriptors
   */
  excludeCredentials?: PublicKeyCredentialDescriptor[] | Base64URLString[];

  /**
   * User handle for the credential (required)
   * Generate it on the server, at random (64 bytes is recommended), and
   * store it with the account. It must not contain the username or any
   * other personal data (WebAuthn Level 3 §14.6.1).
   * A string is base64url; any other value is the raw bytes
   * The builder throws `InvalidOptionsError` if it is empty or decodes to no
   * bytes
   */
  userId: Base64URLString | BufferSource;

  // The other properties (timeout, attestation, authenticatorSelection,
  // pubKeyCredParams, extensions) come from the Partial<Pick<...>> above
}

/**
 * Configuration for WebAuthn authentication
 *
 * Preset config for `buildAuthenticationOptions`. Fields left out take the
 * preset's value, then the service default.
 */
export interface AuthenticateConfig
  extends Partial<
    Pick<
      PublicKeyCredentialRequestOptions,
      'timeout' | 'userVerification' | 'extensions'
    >
  > {
  /**
   * Optional preset to use as base configuration
   * Affects user verification and other authentication parameters
   */
  preset?: PresetName;

  /**
   * Challenge for the authentication (required)
   * Must be provided by the server for security
   * A string is base64url; any other value is the raw bytes
   * The builder throws `InvalidOptionsError` if it is empty or decodes to no
   * bytes
   */
  challenge: Base64URLString | BufferSource;

  /**
   * Specific credentials to allow for authentication (optional override)
   * Credential ids as base64url strings, or full descriptors
   * If not provided, allows any credential (discoverable credential flow)
   */
  allowCredentials?: PublicKeyCredentialDescriptor[] | Base64URLString[];

  // The other properties (timeout, userVerification, extensions) come from the
  // Partial<Pick<...>> above
}

/**
 * The second argument of `register` and `registerRemote`: the browser's own
 * `CredentialCreationOptions` field for cancelling the ceremony.
 */
export type RegisterCeremonyOptions = Pick<CredentialCreationOptions, 'signal'>;

/**
 * The second argument of `authenticate` and `authenticateRemote`: the browser's
 * own `CredentialRequestOptions` fields for cancelling the ceremony (`signal`)
 * and for passkey autofill (`mediation: 'conditional'`).
 */
export type AuthenticateCeremonyOptions = Pick<
  CredentialRequestOptions,
  'mediation' | 'signal'
>;
