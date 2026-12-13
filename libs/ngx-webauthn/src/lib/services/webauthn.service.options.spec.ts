import { provideHttpClient, withXhr } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';

import {
  fakeAuthenticationCredential,
  useFakeCredentials,
} from '../../testing/fake-credentials';
import { InvalidOptionsError } from '../errors/webauthn.errors';
import type { AuthenticateConfig, RegisterConfig } from '../model';
import { WEBAUTHN_CONFIG, createWebAuthnConfig } from '../model/service-config';
import { WebAuthnService } from './webauthn.service';

describe('WebAuthnService options input', () => {
  const fake = useFakeCredentials();
  let service: WebAuthnService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        {
          provide: WEBAUTHN_CONFIG,
          useValue: createWebAuthnConfig({
            relyingParty: { name: 'Test App', id: 'example.com' },
            ...{
              defaultTimeout: 30000,
              defaultAuthenticatorSelection: { userVerification: 'required' },
            },
          }),
        },
        provideHttpClient(withXhr()),
      ],
    });
    service = TestBed.inject(WebAuthnService);
  });

  const registerConfig: RegisterConfig = {
    username: 'alice',
    userId: 'AQIDBA',
    challenge: 'Y2hhbGxlbmdl',
    preset: 'passkey',
  };

  const authenticateConfig: AuthenticateConfig = {
    challenge: 'Y2hhbGxlbmdl',
    preset: 'passkey',
  };

  /** 'Y2hhbGxlbmdl' decoded: the bytes of "challenge". */
  const CHALLENGE_BYTES = new Uint8Array([
    0x63, 0x68, 0x61, 0x6c, 0x6c, 0x65, 0x6e, 0x67, 0x65,
  ]).buffer;

  function publicKeyPassedToGet(): PublicKeyCredentialRequestOptions {
    const options = fake.get.mock.calls[0][0];
    if (!options?.publicKey) {
      throw new Error('get() was not called with publicKey');
    }
    return options.publicKey;
  }

  describe('B5: JSON options take no service default', () => {
    it('passes JSON request options with only a challenge to the parser unchanged', async () => {
      const options: PublicKeyCredentialRequestOptionsJSON = {
        challenge: 'Y2hhbGxlbmdl',
      };
      const snapshot = JSON.parse(JSON.stringify(options));

      await firstValueFrom(service.authenticate(options));

      const parse = fake.PublicKeyCredential.parseRequestOptionsFromJSON;
      expect(parse).toHaveBeenCalledTimes(1);
      expect(parse?.mock.calls[0][0]).toBe(options);
      expect(options).toEqual(snapshot);
      expect(publicKeyPassedToGet()).toEqual({
        challenge: new Uint8Array([
          0x63, 0x68, 0x61, 0x6c, 0x6c, 0x65, 0x6e, 0x67, 0x65,
        ]).buffer,
      });
    });

    it('passes JSON request options with string-id descriptors to the parser unchanged', async () => {
      const options: PublicKeyCredentialRequestOptionsJSON = {
        challenge: 'Y2hhbGxlbmdl',
        allowCredentials: [
          { type: 'public-key', id: 'AQIDBA', transports: ['hybrid'] },
        ],
      };
      const snapshot = JSON.parse(JSON.stringify(options));

      await firstValueFrom(service.authenticate(options));

      const parse = fake.PublicKeyCredential.parseRequestOptionsFromJSON;
      expect(parse).toHaveBeenCalledTimes(1);
      expect(parse?.mock.calls[0][0]).toBe(options);
      expect(options).toEqual(snapshot);
      const publicKey = publicKeyPassedToGet();
      expect(Object.keys(publicKey).sort()).toEqual([
        'allowCredentials',
        'challenge',
      ]);
      expect(publicKey.allowCredentials).toEqual([
        {
          type: 'public-key',
          id: new Uint8Array([1, 2, 3, 4]).buffer,
          transports: ['hybrid'],
        },
      ]);
    });

    it('passes JSON creation options to the parser unchanged', async () => {
      const options: PublicKeyCredentialCreationOptionsJSON = {
        rp: { name: 'Server RP' },
        user: { id: 'AQIDBA', name: 'alice', displayName: 'Alice' },
        challenge: 'Y2hhbGxlbmdl',
        pubKeyCredParams: [{ type: 'public-key', alg: -8 }],
      };
      const snapshot = JSON.parse(JSON.stringify(options));

      await firstValueFrom(service.register(options));

      const parse = fake.PublicKeyCredential.parseCreationOptionsFromJSON;
      expect(parse).toHaveBeenCalledTimes(1);
      expect(parse?.mock.calls[0][0]).toBe(options);
      expect(options).toEqual(snapshot);
      expect(fake.create.mock.calls[0][0]?.publicKey).toBe(
        parse?.mock.results[0].value
      );
    });
  });

  describe('B8: JSON options work where the browser has no JSON parser or toJSON', () => {
    beforeEach(() => {
      delete fake.PublicKeyCredential.parseCreationOptionsFromJSON;
      delete fake.PublicKeyCredential.parseRequestOptionsFromJSON;
    });

    it('reports WebAuthn as supported', () => {
      expect(service.isSupported()).toBe(true);
    });

    it('register(json) reaches create() with binary fields', async () => {
      const options: PublicKeyCredentialCreationOptionsJSON = {
        rp: { name: 'Server RP' },
        user: { id: 'AQIDBA', name: 'alice', displayName: 'Alice' },
        challenge: 'Y2hhbGxlbmdl',
        pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
        excludeCredentials: [{ type: 'public-key', id: 'BQYHCA' }],
      };

      const response = await firstValueFrom(service.register(options));

      expect(response.response).toHaveProperty('attestationObject', 'FBUW');
      expect(fake.create).toHaveBeenCalledTimes(1);
      expect(fake.create.mock.calls[0][0]?.publicKey).toEqual({
        rp: { name: 'Server RP' },
        user: {
          id: new Uint8Array([1, 2, 3, 4]).buffer,
          name: 'alice',
          displayName: 'Alice',
        },
        challenge: CHALLENGE_BYTES,
        pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
        excludeCredentials: [
          { type: 'public-key', id: new Uint8Array([5, 6, 7, 8]).buffer },
        ],
      });
    });

    it('authenticate(json) reaches get() with binary fields', async () => {
      const options: PublicKeyCredentialRequestOptionsJSON = {
        challenge: 'Y2hhbGxlbmdl',
        allowCredentials: [{ type: 'public-key', id: 'BQYHCA' }],
      };

      const response = await firstValueFrom(service.authenticate(options));

      expect(response.response.signature).toBe('MjM0');
      expect(fake.get).toHaveBeenCalledTimes(1);
      expect(publicKeyPassedToGet()).toEqual({
        challenge: CHALLENGE_BYTES,
        allowCredentials: [
          { type: 'public-key', id: new Uint8Array([5, 6, 7, 8]).buffer },
        ],
      });
    });
  });

  describe.each([
    ['with', () => undefined],
    [
      'without',
      () => {
        delete fake.PublicKeyCredential.parseCreationOptionsFromJSON;
        delete fake.PublicKeyCredential.parseRequestOptionsFromJSON;
      },
    ],
  ])('a malformed JSON field, %s the browser parser', (_, setUp) => {
    beforeEach(setUp);

    it('register gives InvalidOptionsError and does not call create()', async () => {
      const options: PublicKeyCredentialCreationOptionsJSON = {
        rp: { name: 'Server RP' },
        user: { id: 'not base64url!', name: 'alice', displayName: 'Alice' },
        challenge: 'Y2hhbGxlbmdl',
        pubKeyCredParams: [],
      };

      await expect(firstValueFrom(service.register(options))).rejects.toThrow(
        InvalidOptionsError
      );
      expect(fake.create).not.toHaveBeenCalled();
    });

    it('authenticate gives InvalidOptionsError and does not call get()', async () => {
      const options: PublicKeyCredentialRequestOptionsJSON = {
        challenge: 'not base64url!',
      };

      await expect(
        firstValueFrom(service.authenticate(options))
      ).rejects.toThrow(InvalidOptionsError);
      expect(fake.get).not.toHaveBeenCalled();
    });
  });

  describe('native options', () => {
    it('passes native creation options to create() unchanged', async () => {
      const options: PublicKeyCredentialCreationOptions = {
        rp: { name: 'Native RP' },
        user: {
          id: new Uint8Array([1, 2, 3, 4]),
          name: 'alice',
          displayName: 'Alice',
        },
        challenge: new Uint8Array([5, 6, 7, 8]),
        pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
      };

      await firstValueFrom(service.register(options));

      expect(fake.create).toHaveBeenCalledTimes(1);
      expect(fake.create.mock.calls[0][0]?.publicKey).toBe(options);
      expect(
        fake.PublicKeyCredential.parseCreationOptionsFromJSON
      ).not.toHaveBeenCalled();
    });

    it('passes native request options to get() unchanged', async () => {
      const options: PublicKeyCredentialRequestOptions = {
        challenge: new Uint8Array([5, 6, 7, 8]),
      };

      await firstValueFrom(service.authenticate(options));

      expect(fake.get).toHaveBeenCalledTimes(1);
      expect(publicKeyPassedToGet()).toBe(options);
      expect(publicKeyPassedToGet()).toEqual({
        challenge: new Uint8Array([5, 6, 7, 8]),
      });
      expect(
        fake.PublicKeyCredential.parseRequestOptionsFromJSON
      ).not.toHaveBeenCalled();
    });
  });

  describe('builders', () => {
    it('buildRegistrationOptions applies the service defaults', () => {
      const options = service.buildRegistrationOptions(registerConfig);

      expect(options.rp).toEqual({ name: 'Test App', id: 'example.com' });
      expect(options.timeout).toBe(30000);
      expect(options.user.name).toBe('alice');
    });

    it('buildAuthenticationOptions applies the service defaults', () => {
      const options = service.buildAuthenticationOptions({
        challenge: 'Y2hhbGxlbmdl',
      });

      expect(options.rpId).toBe('example.com');
      expect(options.timeout).toBe(30000);
      expect(options.userVerification).toBe('required');
    });

    it('buildRegistrationOptions throws InvalidOptionsError synchronously for a bad config', () => {
      const badConfig = { ...registerConfig, username: '' };

      expect(() => service.buildRegistrationOptions(badConfig)).toThrow(
        InvalidOptionsError
      );
    });

    it('buildAuthenticationOptions throws InvalidOptionsError synchronously for a bad config', () => {
      const badConfig = {
        ...authenticateConfig,
        preset: 'no-such-preset',
      } as unknown as AuthenticateConfig;

      expect(() => service.buildAuthenticationOptions(badConfig)).toThrow(
        InvalidOptionsError
      );
    });

    it('register(service.buildRegistrationOptions(config)) runs the ceremony', async () => {
      const options = service.buildRegistrationOptions(registerConfig);

      const response = await firstValueFrom(service.register(options));

      expect(fake.create.mock.calls[0][0]?.publicKey).toBe(options);
      expect(response.id).toBe('AQIDBA');
    });

    it('authenticate(service.buildAuthenticationOptions(config)) runs the ceremony', async () => {
      fake.get.mockResolvedValue(
        fakeAuthenticationCredential(new Uint8Array([9, 9]).buffer)
      );
      const options = service.buildAuthenticationOptions(authenticateConfig);

      const response = await firstValueFrom(service.authenticate(options));

      expect(publicKeyPassedToGet()).toBe(options);
      expect(response.id).toBe('CQk');
      expect(response.response.signature).toBe('MjM0');
    });
  });
});
