/**
 * Operation-level configuration interfaces for WebAuthn operations
 *
 * These interfaces provide a convenient, preset-driven API while still allowing
 * full customization through override properties. They derive from standard WebAuthn
 * types where possible to reduce duplication and ensure compatibility.
 */

import type { PresetName } from '../presets/webauthn.presets';

// Re-export PresetName for convenience
export type { PresetName } from '../presets/webauthn.presets';

/**
 * Configuration for WebAuthn credential registration
 *
 * This interface extends standard WebAuthn types with preset support and enhanced UX.
 * It derives from PublicKeyCredentialCreationOptions where possible to avoid duplication.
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
   * Optional preset to use as base configuration
   * - 'passkey': Modern passwordless, cross-device credentials
   * - 'externalSecurityKey': External security key as second factor after password
   * - 'platformAuthenticator': High-security, platform authenticator credentials
   */
  preset?: PresetName;

  /**
   * Display name for the user (optional override)
   * If not provided, defaults to the username
   */
  displayName?: string;

  /**
   * Relying Party configuration (optional override)
   * If not provided, will need to be set by the application or service
   * Uses standard PublicKeyCredentialRpEntity structure
   */
  rp?: PublicKeyCredentialRpEntity;

  /**
   * Challenge for the registration (required)
   * Must be provided by the server for security
   * A string is base64url; any other value is the raw bytes
   */
  challenge: Base64URLString | BufferSource;

  /**
   * Credentials to exclude from registration (optional override)
   * Can be an array of credential IDs (base64url strings) or full descriptors
   * Enhanced to accept simple string arrays for better DX
   */
  excludeCredentials?: PublicKeyCredentialDescriptor[] | Base64URLString[];

  /**
   * User handle for the credential (required)
   * Generate it on the server, at random (64 bytes is recommended), and
   * store it with the account. It must not contain the username or any
   * other personal data (WebAuthn Level 3 §14.6.1).
   * A string is base64url; any other value is the raw bytes
   */
  userId: Base64URLString | BufferSource;

  // All other properties (timeout, attestation, authenticatorSelection,
  // pubKeyCredParams, extensions) are inherited from the Partial<Pick<...>>
  // This eliminates duplication while maintaining full type safety
}

/**
 * Configuration for WebAuthn authentication
 *
 * This interface extends standard WebAuthn types with preset support and enhanced UX.
 * It derives from PublicKeyCredentialRequestOptions where possible to avoid duplication.
 */
export interface AuthenticateConfig
  extends Partial<
    Pick<
      PublicKeyCredentialRequestOptions,
      'timeout' | 'userVerification' | 'extensions'
    >
  > {
  /**
   * Optional username hint for discoverable credentials
   * Not required for authentication, but can be used for user experience
   */
  username?: string;

  /**
   * Optional preset to use as base configuration
   * Affects user verification and other authentication parameters
   */
  preset?: PresetName;

  /**
   * Challenge for the authentication (required)
   * Must be provided by the server for security
   * A string is base64url; any other value is the raw bytes
   */
  challenge: Base64URLString | BufferSource;

  /**
   * Specific credentials to allow for authentication (optional override)
   * Can be an array of credential IDs (base64url strings) or full descriptors
   * If not provided, allows any credential (discoverable credential flow)
   * Enhanced to accept simple string arrays for better DX
   */
  allowCredentials?: PublicKeyCredentialDescriptor[] | Base64URLString[];

  // All other properties (timeout, userVerification, extensions) are inherited
  // from the Partial<Pick<...>> This eliminates duplication while maintaining
  // full type safety and compatibility with standard WebAuthn types
}

/**
 * Union type for all possible register inputs
 * Supports both high-level config and direct WebAuthn options
 */
export type RegisterInput =
  | RegisterConfig
  | PublicKeyCredentialCreationOptions
  | PublicKeyCredentialCreationOptionsJSON;

/**
 * Union type for all possible authenticate inputs
 * Supports both high-level config and direct WebAuthn options
 */
export type AuthenticateInput =
  | AuthenticateConfig
  | PublicKeyCredentialRequestOptions
  | PublicKeyCredentialRequestOptionsJSON;
