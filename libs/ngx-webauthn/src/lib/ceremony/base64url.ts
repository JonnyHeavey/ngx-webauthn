/**
 * Base64url (RFC 4648 §5) conversions between bytes and the strings that the
 * WebAuthn JSON forms use. Encoding omits padding; decoding accepts input with
 * or without it.
 */

const BASE64URL_PATTERN = /^[A-Za-z0-9_-]*={0,2}$/;

/**
 * Encodes bytes as an unpadded base64url string.
 */
export function encodeBase64url(bytes: BufferSource): Base64URLString {
  const view = toUint8Array(bytes);
  let binary = '';
  for (const byte of view) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

/**
 * Decodes a base64url string into a new `ArrayBuffer`.
 *
 * @throws {TypeError} When the value is not base64url.
 */
export function decodeBase64url(value: string): ArrayBuffer {
  const unpadded = value.replace(/=+$/, '');
  if (!BASE64URL_PATTERN.test(value) || unpadded.length % 4 === 1) {
    throw new TypeError(`Not a base64url string: "${value}"`);
  }
  const base64 = unpadded.replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

/**
 * Copies any `BufferSource` into a new `ArrayBuffer`, so that the result does
 * not share memory with the caller's view.
 */
export function copyToArrayBuffer(source: BufferSource): ArrayBuffer {
  const copy = new Uint8Array(source.byteLength);
  copy.set(toUint8Array(source));
  return copy.buffer;
}

function toUint8Array(source: BufferSource): Uint8Array {
  if (ArrayBuffer.isView(source)) {
    return new Uint8Array(source.buffer, source.byteOffset, source.byteLength);
  }
  return new Uint8Array(source);
}
