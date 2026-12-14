/**
 * What the current browser offers for WebAuthn.
 */
export interface WebAuthnSupport {
  /** The base WebAuthn API is present (same as `isSupported()`). */
  isSupported: boolean;
  /** A user-verifying platform authenticator is available. */
  isPlatformAuthenticatorAvailable: boolean;
  /**
   * The browser can offer passkeys in an autofill field. Test it before
   * `authenticate(options, { mediation: 'conditional' })`.
   */
  isConditionalMediationAvailable: boolean;
}
