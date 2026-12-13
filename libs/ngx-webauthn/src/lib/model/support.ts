/**
 * Browser support information
 */
export interface WebAuthnSupport {
  isSupported: boolean;
  isPlatformAuthenticatorAvailable: boolean;
  supportedTransports: AuthenticatorTransport[];
}
