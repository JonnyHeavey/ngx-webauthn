import {
  fakeAuthenticationCredential,
  fakeRegistrationCredential,
  useFakeCredentials,
} from '../../testing/fake-credentials';
import {
  parseCreationOptions,
  parseRequestOptions,
  toAuthenticationJSON,
  toRegistrationJSON,
} from './credential-json';

/** 'AQIDBA' in base64url. */
const BYTES_1234 = new Uint8Array([1, 2, 3, 4]).buffer;
/** '-_-_' in base64url: the two characters that differ from base64. */
const BYTES_FBFFBF = new Uint8Array([0xfb, 0xff, 0xbf]).buffer;
/** 'BQYHCA' in base64url. */
const BYTES_5678 = new Uint8Array([5, 6, 7, 8]).buffer;
/** 'CQo' in base64url. */
const BYTES_910 = new Uint8Array([9, 10]).buffer;

function creationJSON(): PublicKeyCredentialCreationOptionsJSON {
  return {
    rp: { name: 'Server RP', id: 'example.com' },
    user: { id: 'AQIDBA', name: 'alice', displayName: 'Alice' },
    challenge: '-_-_',
    pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
    timeout: 30000,
    attestation: 'direct',
    authenticatorSelection: { residentKey: 'required' },
    hints: ['security-key'],
    excludeCredentials: [
      { type: 'public-key', id: 'BQYHCA', transports: ['hybrid', 'internal'] },
    ],
    extensions: {
      credProps: true,
      prf: { eval: { first: 'CQo', second: 'AQIDBA' } },
      largeBlob: { support: 'preferred' },
    },
  };
}

function requestJSON(): PublicKeyCredentialRequestOptionsJSON {
  return {
    challenge: '-_-_',
    rpId: 'example.com',
    timeout: 30000,
    userVerification: 'required',
    hints: ['client-device'],
    allowCredentials: [
      { type: 'public-key', id: 'BQYHCA', transports: ['usb'] },
    ],
    extensions: {
      appid: 'https://example.com/appid',
      prf: { evalByCredential: { BQYHCA: { first: 'CQo' } } },
      largeBlob: { write: 'AQIDBA' },
    },
  };
}

describe('credential-json', () => {
  const fake = useFakeCredentials();

  describe('with the browser parsers', () => {
    it('parseCreationOptions returns the result of parseCreationOptionsFromJSON', () => {
      const parsed = {} as PublicKeyCredentialCreationOptions;
      const parse = fake.PublicKeyCredential.parseCreationOptionsFromJSON;
      parse?.mockReturnValue(parsed);
      const json = creationJSON();

      expect(parseCreationOptions(json)).toBe(parsed);
      expect(parse).toHaveBeenCalledTimes(1);
      expect(parse?.mock.calls[0][0]).toBe(json);
    });

    it('parseRequestOptions returns the result of parseRequestOptionsFromJSON', () => {
      const parsed = {} as PublicKeyCredentialRequestOptions;
      const parse = fake.PublicKeyCredential.parseRequestOptionsFromJSON;
      parse?.mockReturnValue(parsed);
      const json = requestJSON();

      expect(parseRequestOptions(json)).toBe(parsed);
      expect(parse).toHaveBeenCalledTimes(1);
      expect(parse?.mock.calls[0][0]).toBe(json);
    });

    it('lets an error from the browser parser propagate', () => {
      const failure = new TypeError('bad options');
      fake.PublicKeyCredential.parseRequestOptionsFromJSON?.mockImplementation(
        () => {
          throw failure;
        }
      );

      expect(() => parseRequestOptions(requestJSON())).toThrow(failure);
    });
  });

  describe('without the browser parsers', () => {
    beforeEach(() => {
      delete fake.PublicKeyCredential.parseCreationOptionsFromJSON;
      delete fake.PublicKeyCredential.parseRequestOptionsFromJSON;
    });

    it('converts every binary field of creation options and keeps the rest', () => {
      expect(parseCreationOptions(creationJSON())).toStrictEqual({
        rp: { name: 'Server RP', id: 'example.com' },
        user: { id: BYTES_1234, name: 'alice', displayName: 'Alice' },
        challenge: BYTES_FBFFBF,
        pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
        timeout: 30000,
        attestation: 'direct',
        authenticatorSelection: { residentKey: 'required' },
        hints: ['security-key'],
        excludeCredentials: [
          {
            type: 'public-key',
            id: BYTES_5678,
            transports: ['hybrid', 'internal'],
          },
        ],
        extensions: {
          credProps: true,
          prf: { eval: { first: BYTES_910, second: BYTES_1234 } },
          largeBlob: { support: 'preferred' },
        },
      });
    });

    it('converts every binary field of request options and keeps the rest', () => {
      expect(parseRequestOptions(requestJSON())).toStrictEqual({
        challenge: BYTES_FBFFBF,
        rpId: 'example.com',
        timeout: 30000,
        userVerification: 'required',
        hints: ['client-device'],
        allowCredentials: [
          { type: 'public-key', id: BYTES_5678, transports: ['usb'] },
        ],
        extensions: {
          appid: 'https://example.com/appid',
          prf: { evalByCredential: { BQYHCA: { first: BYTES_910 } } },
          largeBlob: { write: BYTES_1234 },
        },
      });
    });

    it('adds no field that the creation options leave out', () => {
      const json: PublicKeyCredentialCreationOptionsJSON = {
        rp: { name: 'Server RP' },
        user: { id: 'AQIDBA', name: 'alice', displayName: 'Alice' },
        challenge: '-_-_',
        pubKeyCredParams: [],
      };

      expect(parseCreationOptions(json)).toStrictEqual({
        rp: { name: 'Server RP' },
        user: { id: BYTES_1234, name: 'alice', displayName: 'Alice' },
        challenge: BYTES_FBFFBF,
        pubKeyCredParams: [],
      });
    });

    it('adds no field that the request options leave out', () => {
      expect(parseRequestOptions({ challenge: '-_-_' })).toStrictEqual({
        challenge: BYTES_FBFFBF,
      });
    });

    it('leaves the JSON options unchanged', () => {
      const creation = creationJSON();
      const request = requestJSON();

      parseCreationOptions(creation);
      parseRequestOptions(request);

      expect(creation).toEqual(creationJSON());
      expect(request).toEqual(requestJSON());
    });

    it('converts when the global PublicKeyCredential is absent', () => {
      Reflect.deleteProperty(globalThis, 'PublicKeyCredential');

      expect(parseRequestOptions({ challenge: 'AQIDBA' })).toStrictEqual({
        challenge: BYTES_1234,
      });
    });

    it.each<[string, (json: PublicKeyCredentialCreationOptionsJSON) => void]>([
      ['challenge', (json) => (json.challenge = 'not base64url!')],
      ['user.id', (json) => (json.user.id = 'AQIDBA$')],
      [
        'excludeCredentials[].id',
        (json) => (json.excludeCredentials = [{ type: 'public-key', id: 'A' }]),
      ],
      [
        'extensions.prf.eval.first',
        (json) => (json.extensions = { prf: { eval: { first: '+/' } } }),
      ],
    ])(
      'throws for a malformed base64url %s in creation options',
      (_, spoil) => {
        const json = creationJSON();
        spoil(json);

        expect(() => parseCreationOptions(json)).toThrow(TypeError);
      }
    );

    it.each<[string, (json: PublicKeyCredentialRequestOptionsJSON) => void]>([
      ['challenge', (json) => (json.challenge = 'not base64url!')],
      [
        'allowCredentials[].id',
        (json) => (json.allowCredentials = [{ type: 'public-key', id: 'A' }]),
      ],
      [
        'extensions.prf.evalByCredential',
        (json) =>
          (json.extensions = {
            prf: {
              evalByCredential: { BQYHCA: { first: 'CQo', second: 'A' } },
            },
          }),
      ],
      [
        'extensions.largeBlob.write',
        (json) => (json.extensions = { largeBlob: { write: 'A.B' } }),
      ],
    ])('throws for a malformed base64url %s in request options', (_, spoil) => {
      const json = requestJSON();
      spoil(json);

      expect(() => parseRequestOptions(json)).toThrow(TypeError);
    });
  });
});

describe('toRegistrationJSON', () => {
  /** What the fake registration credential gives, as the standard JSON. */
  const FAKE_CREDENTIAL_JSON: RegistrationResponseJSON = {
    id: 'AQIDBA',
    rawId: 'AQIDBA',
    type: 'public-key',
    authenticatorAttachment: 'platform',
    clientExtensionResults: {},
    response: {
      clientDataJSON: 'CgsM',
      attestationObject: 'FBUW',
      authenticatorData: 'KCkq',
      transports: ['internal'],
      publicKey: 'Hh8g',
      publicKeyAlgorithm: -7,
    },
  };

  function credentialWith(
    overrides: Partial<{
      toJSON: () => unknown;
      extensionResults: AuthenticationExtensionsClientOutputs;
      attachment: string | null;
      publicKey: ArrayBuffer | null;
    }> = {}
  ): PublicKeyCredential {
    const credential = fakeRegistrationCredential() as unknown as Record<
      string,
      unknown
    >;
    const response = credential['response'] as Record<string, unknown>;
    if (overrides.toJSON) {
      credential['toJSON'] = overrides.toJSON;
    }
    if (overrides.extensionResults) {
      credential['getClientExtensionResults'] = () =>
        overrides.extensionResults;
    }
    if (overrides.attachment !== undefined) {
      credential['authenticatorAttachment'] = overrides.attachment;
    }
    if (overrides.publicKey !== undefined) {
      response['getPublicKey'] = () => overrides.publicKey;
    }
    return credential as unknown as PublicKeyCredential;
  }

  it('returns the result of toJSON() where the credential has it', () => {
    const native = { id: 'native' } as unknown as RegistrationResponseJSON;
    const toJSON = jest.fn(() => native);

    expect(toRegistrationJSON(credentialWith({ toJSON }))).toBe(native);
    expect(toJSON).toHaveBeenCalledTimes(1);
  });

  it('converts by hand where the credential has no toJSON()', () => {
    expect(toRegistrationJSON(credentialWith())).toStrictEqual(
      FAKE_CREDENTIAL_JSON
    );
  });

  it('gives the fallback result where toJSON() throws', () => {
    const toJSON = jest.fn(() => {
      throw new TypeError('toJSON is broken');
    });

    expect(toRegistrationJSON(credentialWith({ toJSON }))).toStrictEqual(
      FAKE_CREDENTIAL_JSON
    );
    expect(toJSON).toHaveBeenCalledTimes(1);
  });

  it('encodes the binary extension results as base64url', () => {
    const credential = credentialWith({
      extensionResults: {
        credProps: { rk: true },
        prf: {
          enabled: true,
          results: {
            first: new Uint8Array([1, 2, 3, 4]).buffer,
            second: new Uint8Array([5, 6, 7, 8]),
          },
        },
        largeBlob: {
          blob: new Uint8Array([0xfb, 0xff, 0xbf]).buffer,
          supported: true,
        },
      },
    });

    expect(toRegistrationJSON(credential).clientExtensionResults).toStrictEqual(
      {
        credProps: { rk: true },
        prf: { enabled: true, results: { first: 'AQIDBA', second: 'BQYHCA' } },
        largeBlob: { blob: '-_-_', supported: true },
      }
    );
  });

  it('leaves out the public key and the attachment that the credential lacks', () => {
    const expected: RegistrationResponseJSON = {
      ...FAKE_CREDENTIAL_JSON,
      response: { ...FAKE_CREDENTIAL_JSON.response },
    };
    delete expected.authenticatorAttachment;
    delete expected.response.publicKey;

    expect(
      toRegistrationJSON(credentialWith({ publicKey: null, attachment: null }))
    ).toStrictEqual(expected);
  });
});

describe('toAuthenticationJSON', () => {
  /** What the fake authentication credential gives, as the standard JSON. */
  const FAKE_CREDENTIAL_JSON: AuthenticationResponseJSON = {
    id: 'AQIDBA',
    rawId: 'AQIDBA',
    type: 'public-key',
    authenticatorAttachment: 'platform',
    clientExtensionResults: {},
    response: {
      clientDataJSON: 'CgsM',
      authenticatorData: 'KCkq',
      signature: 'MjM0',
      userHandle: 'PD0-',
    },
  };

  function credentialWith(
    overrides: Partial<{
      toJSON: () => unknown;
      userHandle: ArrayBuffer | null;
      extensionResults: AuthenticationExtensionsClientOutputs;
    }> = {}
  ): PublicKeyCredential {
    const credential = fakeAuthenticationCredential() as unknown as Record<
      string,
      unknown
    >;
    const response = credential['response'] as Record<string, unknown>;
    if (overrides.toJSON) {
      credential['toJSON'] = overrides.toJSON;
    }
    if (overrides.userHandle !== undefined) {
      response['userHandle'] = overrides.userHandle;
    }
    if (overrides.extensionResults) {
      credential['getClientExtensionResults'] = () =>
        overrides.extensionResults;
    }
    return credential as unknown as PublicKeyCredential;
  }

  it('returns the result of toJSON() where the credential has it', () => {
    const native = { id: 'native' } as unknown as AuthenticationResponseJSON;
    const toJSON = jest.fn(() => native);

    expect(toAuthenticationJSON(credentialWith({ toJSON }))).toBe(native);
    expect(toJSON).toHaveBeenCalledTimes(1);
  });

  it('converts by hand where the credential has no toJSON()', () => {
    expect(toAuthenticationJSON(credentialWith())).toStrictEqual(
      FAKE_CREDENTIAL_JSON
    );
  });

  it('gives the fallback result where toJSON() throws', () => {
    const toJSON = jest.fn(() => {
      throw new TypeError('toJSON is broken');
    });

    expect(toAuthenticationJSON(credentialWith({ toJSON }))).toStrictEqual(
      FAKE_CREDENTIAL_JSON
    );
    expect(toJSON).toHaveBeenCalledTimes(1);
  });

  it('leaves userHandle out where the authenticator gives none', () => {
    const result = toAuthenticationJSON(credentialWith({ userHandle: null }));

    expect(result.response).not.toHaveProperty('userHandle');
    expect(result.response.signature).toBe('MjM0');
  });

  it('encodes the binary extension results as base64url', () => {
    const result = toAuthenticationJSON(
      credentialWith({
        extensionResults: {
          prf: { enabled: true, results: { first: BYTES_910 } },
          largeBlob: { blob: BYTES_FBFFBF },
        },
      })
    );

    expect(result.clientExtensionResults).toStrictEqual({
      prf: { enabled: true, results: { first: 'CQo' } },
      largeBlob: { blob: '-_-_' },
    });
  });
});
