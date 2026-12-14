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
 * Asks the browser whether a user-verifying platform authenticator is
 * available. A rejection of the browser's check reaches the caller.
 */
export function isPlatformAuthenticatorAvailable(): Promise<boolean> {
  return window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
}

/**
 * Asks the browser whether it can offer passkeys in autofill. Browsers
 * without the static method have no conditional mediation, so the answer is
 * `false` for them.
 */
export async function isConditionalMediationAvailable(): Promise<boolean> {
  const credential = window.PublicKeyCredential;
  if (typeof credential.isConditionalMediationAvailable !== 'function') {
    return false;
  }
  return credential.isConditionalMediationAvailable();
}
