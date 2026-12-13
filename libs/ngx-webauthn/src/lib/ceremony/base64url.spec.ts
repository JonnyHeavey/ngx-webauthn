import {
  copyToArrayBuffer,
  decodeBase64url,
  encodeBase64url,
} from './base64url';

const bytes = (text: string) => new TextEncoder().encode(text);

// RFC 4648 §10 vectors, in base64url without padding.
const VECTORS: [label: string, text: string, encoded: string][] = [
  ['empty input', '', ''],
  ['one byte (two padding characters dropped)', 'f', 'Zg'],
  ['two bytes (one padding character dropped)', 'fo', 'Zm8'],
  ['three bytes (no padding)', 'foo', 'Zm9v'],
  ['four bytes', 'foob', 'Zm9vYg'],
  ['five bytes', 'fooba', 'Zm9vYmE'],
  ['six bytes', 'foobar', 'Zm9vYmFy'],
];

describe('base64url', () => {
  describe('encodeBase64url', () => {
    it.each(VECTORS)('should encode %s', (_label, text, encoded) => {
      expect(encodeBase64url(bytes(text))).toBe(encoded);
    });

    it('should use the URL-safe alphabet for bytes that map to + and /', () => {
      expect(encodeBase64url(new Uint8Array([0xfb, 0xff, 0xbf]))).toBe('-_-_');
    });

    it('should encode an ArrayBuffer, a typed array and a DataView alike', () => {
      const view = bytes('foobar');
      expect(encodeBase64url(view.buffer)).toBe('Zm9vYmFy');
      expect(encodeBase64url(new DataView(view.buffer))).toBe('Zm9vYmFy');
    });

    it('should encode only the bytes of a view, not its whole buffer', () => {
      const view = new Uint8Array(bytes('xfoox').buffer, 1, 3);
      expect(encodeBase64url(view)).toBe('Zm9v');
    });
  });

  describe('decodeBase64url', () => {
    it.each(VECTORS)('should decode %s', (_label, text, encoded) => {
      expect(new Uint8Array(decodeBase64url(encoded))).toEqual(bytes(text));
    });

    it('should decode the URL-safe alphabet', () => {
      expect(new Uint8Array(decodeBase64url('-_-_'))).toEqual(
        new Uint8Array([0xfb, 0xff, 0xbf])
      );
    });

    it('should accept padded input', () => {
      expect(new Uint8Array(decodeBase64url('Zg=='))).toEqual(bytes('f'));
    });

    it.each([
      ['a character outside the alphabet', 'Zm9v!'],
      ['standard base64 characters', 'Zm+v/w'],
      ['a length that no byte count produces', 'Zm9vY'],
    ])('should throw TypeError for %s', (_label, value) => {
      expect(() => decodeBase64url(value)).toThrow(TypeError);
    });
  });

  describe('copyToArrayBuffer', () => {
    it('should copy the bytes of a view into a buffer that does not share memory', () => {
      const source = new Uint8Array([1, 2, 3, 4]);
      const view = new Uint8Array(source.buffer, 1, 2);

      const copy = copyToArrayBuffer(view);
      source[1] = 99;

      expect(new Uint8Array(copy)).toEqual(new Uint8Array([2, 3]));
    });
  });
});
