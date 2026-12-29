import { InvalidOptionsError } from '../errors/webauthn.errors';
import type { AuthenticateConfig, RegisterConfig } from '../model';
import {
  DEFAULT_WEBAUTHN_CONFIG,
  createWebAuthnConfig,
  type WebAuthnConfig,
} from '../model/service-config';
import {
  buildAuthenticationOptions,
  buildRegistrationOptions,
} from './options-builder';

const CHALLENGE_BYTES = new Uint8Array([1, 2, 3, 4]);
const USER_ID_BYTES = new Uint8Array([9, 8, 7, 6]);
const CREDENTIAL_ID_BYTES = new Uint8Array([0xfb, 0xff, 0xbf]);
const CREDENTIAL_ID = '-_-_';
const ES256 = { type: 'public-key', alg: -7 } as const;
const RS256 = { type: 'public-key', alg: -257 } as const;
const EDDSA = { type: 'public-key', alg: -8 } as const;

function serviceConfig(
  overrides: Partial<WebAuthnConfig> = {}
): WebAuthnConfig {
  return {
    relyingParty: { name: 'Test App', id: 'example.com' },
    defaultTimeout: 60000,
    defaultAlgorithms: [{ ...ES256 }, { ...RS256 }],
    defaultAttestation: 'none',
    defaultAuthenticatorSelection: { userVerification: 'preferred' },
    ...overrides,
  };
}

function registerConfig(
  overrides: Partial<RegisterConfig> = {}
): RegisterConfig {
  return {
    username: 'alice',
    userId: USER_ID_BYTES,
    challenge: CHALLENGE_BYTES,
    ...overrides,
  };
}

function authenticateConfig(
  overrides: Partial<AuthenticateConfig> = {}
): AuthenticateConfig {
  return { challenge: CHALLENGE_BYTES, ...overrides };
}

const bytesOf = (buffer: BufferSource | undefined) =>
  new Uint8Array(buffer as ArrayBuffer);

const EMPTY_CHALLENGES: [string, Base64URLString | BufferSource][] = [
  ['an empty string', ''],
  ['one padding character, which decodes to no bytes', '='],
  ['two padding characters, which decode to no bytes', '=='],
  ['an empty ArrayBuffer', new ArrayBuffer(0)],
  ['an empty Uint8Array', new Uint8Array(0)],
  ['an empty DataView', new DataView(new ArrayBuffer(0))],
  ['a zero-length Uint8Array over bytes', new Uint8Array(4).subarray(2, 2)],
  ['a zero-length DataView over bytes', new DataView(new ArrayBuffer(4), 2, 0)],
];

describe('buildRegistrationOptions', () => {
  it('should build creation options with the relying party, user and challenge', () => {
    const options = buildRegistrationOptions(
      registerConfig({ displayName: 'Alice' }),
      serviceConfig()
    );

    expect(options.rp).toEqual({ name: 'Test App', id: 'example.com' });
    expect(options.user.name).toBe('alice');
    expect(options.user.displayName).toBe('Alice');
    expect(bytesOf(options.user.id)).toEqual(USER_ID_BYTES);
    expect(bytesOf(options.challenge)).toEqual(CHALLENGE_BYTES);
  });

  describe('B1: the user handle is never derived from the username', () => {
    it('should set user.id to the given userId bytes and not to the username bytes', () => {
      const options = buildRegistrationOptions(
        registerConfig({ username: 'alice@example.com' }),
        serviceConfig()
      );

      expect(bytesOf(options.user.id)).toEqual(USER_ID_BYTES);
      expect(bytesOf(options.user.id)).not.toEqual(
        new TextEncoder().encode('alice@example.com')
      );
    });

    it.each([
      ['missing', undefined],
      ['an empty string', ''],
    ])(
      'should throw InvalidOptionsError when userId is %s',
      (_label, userId) => {
        const config = {
          ...registerConfig(),
          userId,
        } as unknown as RegisterConfig;

        expect(() => buildRegistrationOptions(config, serviceConfig())).toThrow(
          InvalidOptionsError
        );
      }
    );
  });

  it('should use the username as display name when none is given', () => {
    const options = buildRegistrationOptions(registerConfig(), serviceConfig());

    expect(options.user.displayName).toBe('alice');
  });

  it('should use the per-call relying party over the service relying party', () => {
    const rp = { name: 'Other', id: 'other.example' };

    const options = buildRegistrationOptions(
      registerConfig({ rp }),
      serviceConfig()
    );

    expect(options.rp).toEqual(rp);
  });

  it('should pass extensions through and omit them when not given', () => {
    const extensions = { credProps: true };

    expect(
      buildRegistrationOptions(registerConfig({ extensions }), serviceConfig())
        .extensions
    ).toEqual(extensions);
    expect(
      buildRegistrationOptions(registerConfig(), serviceConfig())
    ).not.toHaveProperty('extensions');
  });

  describe('timeout', () => {
    it('should take the per-call value first', () => {
      const options = buildRegistrationOptions(
        registerConfig({ timeout: 1000, preset: 'passkey' }),
        serviceConfig({ defaultTimeout: 2000 })
      );
      expect(options.timeout).toBe(1000);
    });

    it('should take the service default when no per-call value is given', () => {
      const options = buildRegistrationOptions(
        registerConfig({ preset: 'passkey' }),
        serviceConfig({ defaultTimeout: 2000 })
      );
      expect(options.timeout).toBe(2000);
    });

    it('should take 60000 when the service config has no default', () => {
      const options = buildRegistrationOptions(
        registerConfig(),
        serviceConfig({ defaultTimeout: undefined })
      );
      expect(options.timeout).toBe(60000);
    });
  });

  describe('attestation', () => {
    it('should take the per-call value first', () => {
      const options = buildRegistrationOptions(
        registerConfig({ attestation: 'enterprise' }),
        serviceConfig({ defaultAttestation: 'direct' })
      );
      expect(options.attestation).toBe('enterprise');
    });

    it('should take the service default when no per-call value is given', () => {
      const options = buildRegistrationOptions(
        registerConfig({ preset: 'passkey' }),
        serviceConfig({ defaultAttestation: 'direct' })
      );
      expect(options.attestation).toBe('direct');
    });

    it("should take 'none' when the service config has no default", () => {
      const options = buildRegistrationOptions(
        registerConfig(),
        serviceConfig({ defaultAttestation: undefined })
      );
      expect(options.attestation).toBe('none');
    });
  });

  describe('algorithms', () => {
    it('should take the per-call value first', () => {
      const options = buildRegistrationOptions(
        registerConfig({ pubKeyCredParams: [EDDSA], preset: 'passkey' }),
        serviceConfig({ defaultAlgorithms: [RS256] })
      );
      expect(options.pubKeyCredParams).toEqual([EDDSA]);
    });

    it('should take the preset when no per-call value is given', () => {
      const options = buildRegistrationOptions(
        registerConfig({ preset: 'passkey' }),
        serviceConfig({ defaultAlgorithms: [EDDSA] })
      );
      expect(options.pubKeyCredParams).toEqual([ES256, RS256]);
    });

    it('should take the service default when there is no preset', () => {
      const options = buildRegistrationOptions(
        registerConfig(),
        serviceConfig({ defaultAlgorithms: [EDDSA] })
      );
      expect(options.pubKeyCredParams).toEqual([EDDSA]);
    });

    it('should take ES256 then RS256 when the service config has no default', () => {
      const options = buildRegistrationOptions(
        registerConfig(),
        serviceConfig({ defaultAlgorithms: undefined })
      );
      expect(options.pubKeyCredParams).toEqual([ES256, RS256]);
    });
  });

  describe('B2: a per-call authenticatorSelection does not change the shared defaults', () => {
    const override: AuthenticatorSelectionCriteria = {
      userVerification: 'required',
      authenticatorAttachment: 'platform',
    };

    it('should return the service default on the next call without an override', () => {
      const config = createWebAuthnConfig({
        relyingParty: { name: 'Test App' },
      });

      buildRegistrationOptions(
        registerConfig({ authenticatorSelection: override }),
        config
      );
      const next = buildRegistrationOptions(registerConfig(), config);

      expect(next.authenticatorSelection).toEqual({
        userVerification: 'preferred',
      });
    });

    it('should leave the default config objects unchanged and frozen', () => {
      const config = createWebAuthnConfig({
        relyingParty: { name: 'Test App' },
      });

      buildRegistrationOptions(
        registerConfig({ authenticatorSelection: override }),
        config
      );

      expect(config.defaultAuthenticatorSelection).toEqual({
        userVerification: 'preferred',
      });
      expect(DEFAULT_WEBAUTHN_CONFIG.defaultAuthenticatorSelection).toEqual({
        userVerification: 'preferred',
      });
      expect(Object.isFrozen(DEFAULT_WEBAUTHN_CONFIG)).toBe(true);
      expect(
        Object.isFrozen(DEFAULT_WEBAUTHN_CONFIG.defaultAuthenticatorSelection)
      ).toBe(true);
      expect(Object.isFrozen(DEFAULT_WEBAUTHN_CONFIG.defaultAlgorithms)).toBe(
        true
      );
      expect(
        DEFAULT_WEBAUTHN_CONFIG.defaultAlgorithms?.every(Object.isFrozen)
      ).toBe(true);
    });

    it('should return options that do not share objects with the service config', () => {
      const config = createWebAuthnConfig({
        relyingParty: { name: 'Test App' },
      });

      const options = buildRegistrationOptions(registerConfig(), config);

      expect(options.authenticatorSelection).not.toBe(
        config.defaultAuthenticatorSelection
      );
      expect(options.pubKeyCredParams).not.toBe(config.defaultAlgorithms);
    });
  });

  describe('B7: user verification resolves per-call, then preset, then service default', () => {
    const service = serviceConfig({
      defaultAuthenticatorSelection: { userVerification: 'discouraged' },
    });

    it('should take the per-call value first', () => {
      const options = buildRegistrationOptions(
        registerConfig({
          preset: 'platformAuthenticator',
          authenticatorSelection: { userVerification: 'preferred' },
        }),
        service
      );
      expect(options.authenticatorSelection?.userVerification).toBe(
        'preferred'
      );
    });

    it('should take the preset when no per-call value is given', () => {
      const options = buildRegistrationOptions(
        registerConfig({ preset: 'platformAuthenticator' }),
        service
      );
      expect(options.authenticatorSelection?.userVerification).toBe('required');
    });

    it('should take the service default when there is no per-call value and no preset', () => {
      const options = buildRegistrationOptions(registerConfig(), service);
      expect(options.authenticatorSelection?.userVerification).toBe(
        'discouraged'
      );
    });

    it('should keep the service default when a per-call authenticatorSelection sets other fields', () => {
      const options = buildRegistrationOptions(
        registerConfig({
          authenticatorSelection: { authenticatorAttachment: 'platform' },
        }),
        service
      );
      expect(options.authenticatorSelection).toEqual({
        authenticatorAttachment: 'platform',
        userVerification: 'discouraged',
      });
    });
  });

  describe('presets', () => {
    it.each([
      ['passkey', { residentKey: 'required', userVerification: 'preferred' }],
      [
        'externalSecurityKey',
        {
          residentKey: 'discouraged',
          userVerification: 'preferred',
          authenticatorAttachment: 'cross-platform',
        },
      ],
      [
        'platformAuthenticator',
        {
          authenticatorAttachment: 'platform',
          residentKey: 'required',
          userVerification: 'required',
        },
      ],
    ] as const)(
      'should apply the %s authenticator selection',
      (preset, expected) => {
        const options = buildRegistrationOptions(
          registerConfig({ preset }),
          serviceConfig({ defaultAuthenticatorSelection: undefined })
        );
        expect(options.authenticatorSelection).toEqual(expected);
      }
    );

    it('should fill authenticatorSelection fields the preset leaves out from the service default', () => {
      const options = buildRegistrationOptions(
        registerConfig({ preset: 'passkey' }),
        serviceConfig({
          defaultAuthenticatorSelection: {
            authenticatorAttachment: 'platform',
            userVerification: 'discouraged',
          },
        })
      );
      expect(options.authenticatorSelection).toEqual({
        authenticatorAttachment: 'platform',
        residentKey: 'required',
        userVerification: 'preferred',
      });
    });

    it('should let a per-call authenticatorSelection field override the preset and keep the others', () => {
      const options = buildRegistrationOptions(
        registerConfig({
          preset: 'externalSecurityKey',
          authenticatorSelection: { authenticatorAttachment: 'platform' },
        }),
        serviceConfig()
      );
      expect(options.authenticatorSelection?.authenticatorAttachment).toBe(
        'platform'
      );
      expect(options.authenticatorSelection?.residentKey).toBe('discouraged');
    });
  });

  describe('challenge, userId and credential id forms', () => {
    it.each([
      ['a base64url string', '-_-_'],
      ['a Uint8Array', CREDENTIAL_ID_BYTES],
      ['an ArrayBuffer', CREDENTIAL_ID_BYTES.slice().buffer],
      ['a DataView', new DataView(CREDENTIAL_ID_BYTES.slice().buffer)],
    ])('should accept the challenge as %s', (_label, challenge) => {
      const options = buildRegistrationOptions(
        registerConfig({ challenge }),
        serviceConfig()
      );
      expect(bytesOf(options.challenge)).toEqual(CREDENTIAL_ID_BYTES);
    });

    it.each([
      ['a base64url string', '-_-_'],
      ['a Uint8Array', CREDENTIAL_ID_BYTES],
      ['an ArrayBuffer', CREDENTIAL_ID_BYTES.slice().buffer],
    ])('should accept the userId as %s', (_label, userId) => {
      const options = buildRegistrationOptions(
        registerConfig({ userId }),
        serviceConfig()
      );
      expect(bytesOf(options.user.id)).toEqual(CREDENTIAL_ID_BYTES);
    });

    it('should copy a challenge view so later changes to it do not reach the options', () => {
      const challenge = new Uint8Array([1, 2, 3]);
      const options = buildRegistrationOptions(
        registerConfig({ challenge }),
        serviceConfig()
      );
      challenge[0] = 99;
      expect(bytesOf(options.challenge)).toEqual(new Uint8Array([1, 2, 3]));
    });

    it('should turn base64url excludeCredentials into public-key descriptors', () => {
      const options = buildRegistrationOptions(
        registerConfig({ excludeCredentials: [CREDENTIAL_ID] }),
        serviceConfig()
      );
      expect(options.excludeCredentials).toHaveLength(1);
      expect(options.excludeCredentials?.[0].type).toBe('public-key');
      expect(bytesOf(options.excludeCredentials?.[0].id)).toEqual(
        CREDENTIAL_ID_BYTES
      );
    });

    it('should pass excludeCredentials descriptors through unchanged', () => {
      const descriptor: PublicKeyCredentialDescriptor = {
        type: 'public-key',
        id: CREDENTIAL_ID_BYTES,
        transports: ['usb'],
      };
      const options = buildRegistrationOptions(
        registerConfig({ excludeCredentials: [descriptor] }),
        serviceConfig()
      );
      expect(options.excludeCredentials).toEqual([descriptor]);
    });

    it('should leave excludeCredentials undefined when the list is empty', () => {
      const options = buildRegistrationOptions(
        registerConfig({ excludeCredentials: [] }),
        serviceConfig()
      );
      expect(options.excludeCredentials).toBeUndefined();
    });
  });

  describe('validation', () => {
    it.each(EMPTY_CHALLENGES)(
      'should throw InvalidOptionsError when the challenge is %s',
      (_label, challenge) => {
        const build = () =>
          buildRegistrationOptions(
            registerConfig({ challenge }),
            serviceConfig()
          );

        expect(build).toThrow(InvalidOptionsError);
        expect(build).toThrow('A challenge is required');
      }
    );

    it('should accept a challenge of one byte', () => {
      const options = buildRegistrationOptions(
        registerConfig({ challenge: new Uint8Array([7]) }),
        serviceConfig()
      );

      expect(bytesOf(options.challenge)).toEqual(new Uint8Array([7]));
    });

    it.each([
      ['the username is empty', { username: '' }],
      ['the username is not a string', { username: 42 as unknown as string }],
      ['the challenge is missing', { challenge: undefined }],
      ['the preset is unknown', { preset: 'nope' as RegisterConfig['preset'] }],
      ['the challenge is not base64url', { challenge: 'not base64url!' }],
      ['the userId is not base64url', { userId: 'not base64url!' }],
      ['a credential id is not base64url', { excludeCredentials: ['%%'] }],
    ] as [string, Partial<RegisterConfig>][])(
      'should throw InvalidOptionsError when %s',
      (_label, overrides) => {
        expect(() =>
          buildRegistrationOptions(
            { ...registerConfig(), ...overrides },
            serviceConfig()
          )
        ).toThrow(InvalidOptionsError);
      }
    );
  });
});

describe('buildAuthenticationOptions', () => {
  it('should build request options with the challenge', () => {
    const options = buildAuthenticationOptions(
      authenticateConfig(),
      serviceConfig()
    );
    expect(bytesOf(options.challenge)).toEqual(CHALLENGE_BYTES);
    expect(options.allowCredentials).toBeUndefined();
  });

  describe('B4: authentication options carry the relying party id', () => {
    it('should set rpId to relyingParty.id', () => {
      const options = buildAuthenticationOptions(
        authenticateConfig(),
        serviceConfig({ relyingParty: { name: 'Test App', id: 'example.com' } })
      );
      expect(options.rpId).toBe('example.com');
    });

    it('should leave rpId absent when the relying party has no id', () => {
      const options = buildAuthenticationOptions(
        authenticateConfig(),
        serviceConfig({ relyingParty: { name: 'Test App' } })
      );
      expect(options).not.toHaveProperty('rpId');
    });
  });

  it('should pass extensions through and omit them when not given', () => {
    const extensions = { appid: 'https://example.com' };

    expect(
      buildAuthenticationOptions(
        authenticateConfig({ extensions }),
        serviceConfig()
      ).extensions
    ).toEqual(extensions);
    expect(
      buildAuthenticationOptions(authenticateConfig(), serviceConfig())
    ).not.toHaveProperty('extensions');
  });

  describe('timeout', () => {
    it('should take the per-call value first', () => {
      const options = buildAuthenticationOptions(
        authenticateConfig({ timeout: 1000, preset: 'passkey' }),
        serviceConfig({ defaultTimeout: 2000 })
      );
      expect(options.timeout).toBe(1000);
    });

    it('should take the service default when no per-call value is given', () => {
      const options = buildAuthenticationOptions(
        authenticateConfig({ preset: 'passkey' }),
        serviceConfig({ defaultTimeout: 2000 })
      );
      expect(options.timeout).toBe(2000);
    });

    it('should take 60000 when the service config has no default', () => {
      const options = buildAuthenticationOptions(
        authenticateConfig(),
        serviceConfig({ defaultTimeout: undefined })
      );
      expect(options.timeout).toBe(60000);
    });
  });

  describe('B7: user verification resolves per-call, then preset, then service default', () => {
    it('should take the service default when there is no per-call value and no preset', () => {
      const options = buildAuthenticationOptions(
        authenticateConfig(),
        serviceConfig({
          defaultAuthenticatorSelection: { userVerification: 'discouraged' },
        })
      );
      expect(options.userVerification).toBe('discouraged');
    });

    it('should take the per-call value over the preset', () => {
      const options = buildAuthenticationOptions(
        authenticateConfig({ preset: 'passkey', userVerification: 'required' }),
        serviceConfig()
      );
      expect(options.userVerification).toBe('required');
    });

    it.each([
      ['passkey', 'preferred'],
      ['externalSecurityKey', 'preferred'],
      ['platformAuthenticator', 'required'],
    ] as const)(
      'should take the %s preset value when no per-call value is given',
      (preset, expected) => {
        const options = buildAuthenticationOptions(
          authenticateConfig({ preset }),
          serviceConfig()
        );
        expect(options.userVerification).toBe(expected);
      }
    );
  });

  describe('allowCredentials forms', () => {
    it('should turn base64url ids into public-key descriptors', () => {
      const options = buildAuthenticationOptions(
        authenticateConfig({ allowCredentials: [CREDENTIAL_ID] }),
        serviceConfig()
      );
      expect(options.allowCredentials?.[0].type).toBe('public-key');
      expect(bytesOf(options.allowCredentials?.[0].id)).toEqual(
        CREDENTIAL_ID_BYTES
      );
    });

    it('should pass descriptors through unchanged', () => {
      const descriptor: PublicKeyCredentialDescriptor = {
        type: 'public-key',
        id: CREDENTIAL_ID_BYTES,
      };
      const options = buildAuthenticationOptions(
        authenticateConfig({ allowCredentials: [descriptor] }),
        serviceConfig()
      );
      expect(options.allowCredentials).toEqual([descriptor]);
    });

    it('should accept the challenge as a base64url string', () => {
      const options = buildAuthenticationOptions(
        authenticateConfig({ challenge: '-_-_' }),
        serviceConfig()
      );
      expect(bytesOf(options.challenge)).toEqual(CREDENTIAL_ID_BYTES);
    });
  });

  describe('validation', () => {
    it.each(EMPTY_CHALLENGES)(
      'should throw InvalidOptionsError when the challenge is %s',
      (_label, challenge) => {
        const build = () =>
          buildAuthenticationOptions(
            authenticateConfig({ challenge }),
            serviceConfig()
          );

        expect(build).toThrow(InvalidOptionsError);
        expect(build).toThrow('A challenge is required');
      }
    );

    it('should accept a challenge of one byte', () => {
      const options = buildAuthenticationOptions(
        authenticateConfig({ challenge: new Uint8Array([7]) }),
        serviceConfig()
      );

      expect(bytesOf(options.challenge)).toEqual(new Uint8Array([7]));
    });

    it.each([
      ['the challenge is missing', { challenge: undefined }],
      [
        'the preset is unknown',
        { preset: 'nope' as AuthenticateConfig['preset'] },
      ],
      ['a credential id is not base64url', { allowCredentials: ['%%'] }],
    ] as [string, Partial<AuthenticateConfig>][])(
      'should throw InvalidOptionsError when %s',
      (_label, overrides) => {
        expect(() =>
          buildAuthenticationOptions(
            { ...authenticateConfig(), ...overrides },
            serviceConfig()
          )
        ).toThrow(InvalidOptionsError);
      }
    );
  });
});
