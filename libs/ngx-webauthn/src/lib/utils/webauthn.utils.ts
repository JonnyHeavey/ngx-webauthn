/**
 * WebAuthn support checks and type guards.
 * Base64url conversions live in `ceremony/base64url.ts`.
 */

/**
 * Checks if the current environment supports WebAuthn
 */
export function isWebAuthnSupported(): boolean {
  return !!(
    typeof window !== 'undefined' &&
    window.PublicKeyCredential &&
    typeof navigator !== 'undefined' &&
    navigator.credentials &&
    typeof navigator.credentials.create === 'function' &&
    typeof navigator.credentials.get === 'function'
  );
}

/**
 * Checks if platform authenticator is available
 */
export async function isPlatformAuthenticatorAvailable(): Promise<boolean> {
  if (!isWebAuthnSupported()) {
    return false;
  }

  try {
    return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch {
    return false;
  }
}

/**
 * Gets supported authenticator transports for this platform
 * Enhanced detection with better browser compatibility
 */
export function getSupportedTransports(): AuthenticatorTransport[] {
  const transports: AuthenticatorTransport[] = ['usb', 'internal'];

  // Add NFC support for Android devices
  if (
    typeof navigator !== 'undefined' &&
    /Android/i.test(navigator.userAgent)
  ) {
    transports.push('nfc');
  }

  // Add BLE support for modern browsers with Web Bluetooth API
  if (typeof navigator !== 'undefined' && (navigator as any).bluetooth) {
    transports.push('ble');
  }

  // Add hybrid transport for Conditional UI (passkeys in autofill)
  // This is a browser capability, not hardware transport
  // Supported in Chrome 116+, Safari 18+, Edge 116+
  if (
    typeof window !== 'undefined' &&
    window.PublicKeyCredential &&
    typeof window.PublicKeyCredential.isConditionalMediationAvailable ===
      'function'
  ) {
    transports.push('hybrid');
  }

  return transports;
}

/**
 * Enhanced type guard to detect JSON-formatted WebAuthn options
 * More robust than simple challenge type checking
 */
export function isJSONOptions(options: any): boolean {
  if (!options || typeof options !== 'object') {
    return false;
  }

  // Check multiple indicators that this is JSON format (base64url strings)
  return (
    typeof options.challenge === 'string' ||
    (options.user && typeof options.user.id === 'string') ||
    (options.allowCredentials?.length > 0 &&
      typeof options.allowCredentials[0]?.id === 'string') ||
    (options.excludeCredentials?.length > 0 &&
      typeof options.excludeCredentials[0]?.id === 'string')
  );
}

/**
 * Type guard to check if input is a PublicKeyCredential
 */
export function isPublicKeyCredential(
  credential: Credential | null
): credential is PublicKeyCredential {
  return credential !== null && credential.type === 'public-key';
}
