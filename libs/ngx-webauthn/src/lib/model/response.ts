/**
 * Response interfaces for WebAuthn operations
 *
 * This file contains both raw WebAuthn results (converted to Base64URL strings)
 * and enhanced user-friendly response formats.
 */

/**
 * Raw result of WebAuthn authentication
 * Simplified version with all ArrayBuffers converted to Base64URL strings for easier handling
 */
export interface WebAuthnAuthenticationResult {
  credentialId: string; // Base64URL encoded
  authenticatorData: string; // Base64URL encoded
  clientDataJSON: string; // Base64URL encoded
  signature: string; // Base64URL encoded
  userHandle?: string; // Base64URL encoded
}

/**
 * Enhanced authentication response with clean, developer-friendly format
 * Used by the high-level authenticate() method
 */
export interface AuthenticationResponse {
  /**
   * Whether the authentication was successful
   */
  success: boolean;

  /**
   * The credential ID that was used for authentication
   */
  credentialId: string;

  /**
   * The user handle associated with this credential (if available)
   * This is useful for identifying the user in discoverable credential scenarios
   */
  userHandle?: string;

  /**
   * Complete raw WebAuthn response for advanced use cases
   * Provides access to all WebAuthn data including signatures, authenticator data, etc.
   */
  rawResponse?: WebAuthnAuthenticationResult;
}

/**
 * Browser support information
 */
export interface WebAuthnSupport {
  isSupported: boolean;
  isPlatformAuthenticatorAvailable: boolean;
  supportedTransports: AuthenticatorTransport[];
}
