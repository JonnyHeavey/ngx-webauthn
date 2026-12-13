/**
 * Checks of what the current browser offers for WebAuthn.
 */

/**
 * Checks if the current environment supports WebAuthn: the base API is there,
 * which is all that `register` and `authenticate` need, because the library
 * converts JSON itself where the browser has no JSON methods.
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
 * Gets supported authenticator transports for this platform.
 */
export function getSupportedTransports(): AuthenticatorTransport[] {
  const transports: AuthenticatorTransport[] = ['usb', 'internal'];

  // NFC on Android devices
  if (
    typeof navigator !== 'undefined' &&
    /Android/i.test(navigator.userAgent)
  ) {
    transports.push('nfc');
  }

  // BLE where the browser has Web Bluetooth
  if (
    typeof navigator !== 'undefined' &&
    (navigator as Navigator & { bluetooth?: unknown }).bluetooth
  ) {
    transports.push('ble');
  }

  // Hybrid where the browser can offer passkeys in autofill. This is a
  // browser capability, not a hardware transport.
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
