import { useFakeCredentials } from '../../testing/fake-credentials';
import {
  isConditionalMediationAvailable,
  isPlatformAuthenticatorAvailable,
  isWebAuthnSupported,
} from './support';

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

describe('isPlatformAuthenticatorAvailable', () => {
  const fake = useFakeCredentials();

  it('is what the browser answers', async () => {
    fake.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable?.mockResolvedValue(
      false
    );

    await expect(isPlatformAuthenticatorAvailable()).resolves.toBe(false);
  });
});

describe('isConditionalMediationAvailable', () => {
  const fake = useFakeCredentials();

  it('is what the browser answers when the static method is present', async () => {
    (fake.PublicKeyCredential as Record<string, unknown>)[
      'isConditionalMediationAvailable'
    ] = jest.fn(async () => true);

    await expect(isConditionalMediationAvailable()).resolves.toBe(true);
  });

  it('is false when the browser answers false', async () => {
    (fake.PublicKeyCredential as Record<string, unknown>)[
      'isConditionalMediationAvailable'
    ] = jest.fn(async () => false);

    await expect(isConditionalMediationAvailable()).resolves.toBe(false);
  });

  it('is false when the static method is absent', async () => {
    await expect(isConditionalMediationAvailable()).resolves.toBe(false);
  });
});
