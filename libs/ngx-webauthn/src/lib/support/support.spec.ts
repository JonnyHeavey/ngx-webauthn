import { useFakeCredentials } from '../../testing/fake-credentials';
import { getSupportedTransports, isWebAuthnSupported } from './support';

describe('isWebAuthnSupported', () => {
  const fake = useFakeCredentials();

  it('is true where PublicKeyCredential and navigator.credentials exist', () => {
    expect(isWebAuthnSupported()).toBe(true);
  });

  it('is true where the browser has no JSON methods', () => {
    delete fake.PublicKeyCredential.parseCreationOptionsFromJSON;
    delete fake.PublicKeyCredential.parseRequestOptionsFromJSON;

    expect(isWebAuthnSupported()).toBe(true);
  });

  it('is false with no PublicKeyCredential', () => {
    Reflect.deleteProperty(globalThis, 'PublicKeyCredential');

    expect(isWebAuthnSupported()).toBe(false);
  });

  it('is false where navigator.credentials has no create()', () => {
    Object.defineProperty(navigator, 'credentials', {
      value: { get: jest.fn() },
      configurable: true,
    });

    expect(isWebAuthnSupported()).toBe(false);
  });

  it('is false where navigator.credentials has no get()', () => {
    Object.defineProperty(navigator, 'credentials', {
      value: { create: jest.fn() },
      configurable: true,
    });

    expect(isWebAuthnSupported()).toBe(false);
  });
});

describe('getSupportedTransports', () => {
  useFakeCredentials();

  it('always lists usb and internal', () => {
    expect(getSupportedTransports()).toEqual(
      expect.arrayContaining(['usb', 'internal'])
    );
  });

  it('adds nfc on Android', () => {
    const userAgent = jest
      .spyOn(navigator, 'userAgent', 'get')
      .mockReturnValue('Mozilla/5.0 (Linux; Android 10; SM-G975F)');

    try {
      expect(getSupportedTransports()).toContain('nfc');
    } finally {
      userAgent.mockRestore();
    }
  });

  it('adds ble where the browser has Web Bluetooth', () => {
    Object.defineProperty(navigator, 'bluetooth', {
      value: {},
      configurable: true,
    });

    try {
      expect(getSupportedTransports()).toContain('ble');
    } finally {
      Reflect.deleteProperty(navigator, 'bluetooth');
    }
  });

  it('adds hybrid where conditional mediation can be asked about', () => {
    (window.PublicKeyCredential as unknown as Record<string, unknown>)[
      'isConditionalMediationAvailable'
    ] = jest.fn();

    expect(getSupportedTransports()).toContain('hybrid');
  });

  it('leaves out nfc, ble and hybrid elsewhere', () => {
    expect(getSupportedTransports()).toEqual(['usb', 'internal']);
  });
});
