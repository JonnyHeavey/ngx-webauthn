/**
 * Test helper: a fake WebAuthn browser API for Jest specs.
 *
 * `useFakeCredentials()` installs `navigator.credentials` and a
 * `PublicKeyCredential` class before each test, and puts back whatever was
 * there after each test. The library build excludes this folder.
 */

import { decodeBase64url, encodeBase64url } from '../lib/ceremony/base64url';

/** The statics of the fake `PublicKeyCredential` class, each a `jest.fn`. */
export interface FakePublicKeyCredentialStatics {
  parseCreationOptionsFromJSON?: jest.Mock<
    PublicKeyCredentialCreationOptions,
    [PublicKeyCredentialCreationOptionsJSON]
  >;
  parseRequestOptionsFromJSON?: jest.Mock<
    PublicKeyCredentialRequestOptions,
    [PublicKeyCredentialRequestOptionsJSON]
  >;
  isUserVerifyingPlatformAuthenticatorAvailable?: jest.Mock<Promise<boolean>>;
}

/**
 * The fakes of one test. The fields are replaced before each test; read them
 * inside the test, not when the spec file loads.
 */
export interface FakeCredentials {
  /** `navigator.credentials.create`; resolves to a registration credential. */
  create: jest.Mock<
    Promise<Credential | null>,
    [CredentialCreationOptions | undefined]
  >;
  /** `navigator.credentials.get`; resolves to an authentication credential. */
  get: jest.Mock<
    Promise<Credential | null>,
    [CredentialRequestOptions | undefined]
  >;
  /**
   * The global `PublicKeyCredential`. Delete a static from it to fake a
   * browser that lacks the method.
   */
  PublicKeyCredential: FakePublicKeyCredentialStatics;
}

/**
 * Installs the fake API before each test of the calling `describe` block and
 * restores the globals after each one.
 */
export function useFakeCredentials(): FakeCredentials {
  const fake = {} as FakeCredentials;
  let restore: () => void = () => undefined;

  beforeEach(() => {
    restore = installFakeCredentials(fake);
  });

  afterEach(() => {
    restore();
  });

  return fake;
}

/** A fake registration credential, shaped as `create()` returns it. */
export function fakeRegistrationCredential(
  rawId: ArrayBuffer = bytes(1, 2, 3, 4)
): PublicKeyCredential {
  const response = {
    clientDataJSON: bytes(10, 11, 12),
    attestationObject: bytes(20, 21, 22),
    getTransports: () => ['internal'],
    getPublicKey: () => bytes(30, 31, 32),
    getPublicKeyAlgorithm: () => -7,
    getAuthenticatorData: () => bytes(40, 41, 42),
  };
  return fakeCredential(rawId, response);
}

/** A fake authentication credential, shaped as `get()` returns it. */
export function fakeAuthenticationCredential(
  rawId: ArrayBuffer = bytes(1, 2, 3, 4)
): PublicKeyCredential {
  const response = {
    clientDataJSON: bytes(10, 11, 12),
    authenticatorData: bytes(40, 41, 42),
    signature: bytes(50, 51, 52),
    userHandle: bytes(60, 61, 62),
  };
  return fakeCredential(rawId, response);
}

function installFakeCredentials(fake: FakeCredentials): () => void {
  const restoreCredentials = defineForTest(navigator, 'credentials', {
    create: (options?: CredentialCreationOptions) => fake.create(options),
    get: (options?: CredentialRequestOptions) => fake.get(options),
  });

  fake.create = jest.fn(async () => fakeRegistrationCredential());
  fake.get = jest.fn(async () => fakeAuthenticationCredential());
  fake.PublicKeyCredential = {
    parseCreationOptionsFromJSON: jest.fn(parseCreationOptions),
    parseRequestOptionsFromJSON: jest.fn(parseRequestOptions),
    isUserVerifyingPlatformAuthenticatorAvailable: jest.fn(async () => true),
  };

  const restorePublicKeyCredential = defineForTest(
    globalThis,
    'PublicKeyCredential',
    fake.PublicKeyCredential
  );

  return () => {
    restorePublicKeyCredential();
    restoreCredentials();
  };
}

/** Defines `key` on `target` and returns a function that undoes it. */
function defineForTest(target: object, key: string, value: unknown) {
  const previous = Object.getOwnPropertyDescriptor(target, key);
  Object.defineProperty(target, key, {
    value,
    configurable: true,
    writable: true,
  });
  return () => {
    if (previous) {
      Object.defineProperty(target, key, previous);
    } else {
      Reflect.deleteProperty(target, key);
    }
  };
}

/** Decodes the binary fields of creation options, as the browser does. */
function parseCreationOptions(
  json: PublicKeyCredentialCreationOptionsJSON
): PublicKeyCredentialCreationOptions {
  const { challenge, user, excludeCredentials, ...rest } = json;
  return {
    ...(rest as Omit<
      PublicKeyCredentialCreationOptions,
      'challenge' | 'user' | 'excludeCredentials'
    >),
    challenge: decodeBase64url(challenge),
    user: { ...user, id: decodeBase64url(user.id) },
    ...(excludeCredentials && {
      excludeCredentials: excludeCredentials.map(toDescriptor),
    }),
  };
}

/** Decodes the binary fields of request options, as the browser does. */
function parseRequestOptions(
  json: PublicKeyCredentialRequestOptionsJSON
): PublicKeyCredentialRequestOptions {
  const { challenge, allowCredentials, ...rest } = json;
  return {
    ...(rest as Omit<
      PublicKeyCredentialRequestOptions,
      'challenge' | 'allowCredentials'
    >),
    challenge: decodeBase64url(challenge),
    ...(allowCredentials && {
      allowCredentials: allowCredentials.map(toDescriptor),
    }),
  };
}

function toDescriptor(
  json: PublicKeyCredentialDescriptorJSON
): PublicKeyCredentialDescriptor {
  return {
    ...json,
    id: decodeBase64url(json.id),
  } as PublicKeyCredentialDescriptor;
}

function fakeCredential(
  rawId: ArrayBuffer,
  response: object
): PublicKeyCredential {
  return {
    type: 'public-key',
    id: encodeBase64url(rawId),
    rawId,
    response,
    authenticatorAttachment: 'platform',
    getClientExtensionResults: () => ({}),
  } as unknown as PublicKeyCredential;
}

function bytes(...values: number[]): ArrayBuffer {
  return new Uint8Array(values).buffer;
}
