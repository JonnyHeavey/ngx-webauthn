import { provideHttpClient, withXhr } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';

import {
  fakeRegistrationCredential,
  useFakeCredentials,
} from '../../testing/fake-credentials';
import {
  AuthenticatorError,
  CeremonyAbortedError,
  WebAuthnError,
} from '../errors/webauthn.errors';
import { WEBAUTHN_CONFIG, createWebAuthnConfig } from '../model/service-config';
import { WebAuthnService } from './webauthn.service';

const REGISTRATION_URL =
  'https://api.example.com/webauthn/registration/options';

const creationOptions: PublicKeyCredentialCreationOptions = {
  rp: { name: 'Test App', id: 'example.com' },
  user: {
    id: new Uint8Array([1, 2, 3, 4]),
    name: 'alice',
    displayName: 'Alice',
  },
  challenge: new Uint8Array([5, 6, 7, 8]),
  pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
};

/** What the fake registration credential gives, as the standard JSON. */
const standardResponse: RegistrationResponseJSON = {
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

describe('WebAuthnService registration response', () => {
  const fake = useFakeCredentials();
  let service: WebAuthnService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        {
          provide: WEBAUTHN_CONFIG,
          useValue: createWebAuthnConfig({
            relyingParty: { name: 'Test App', id: 'example.com' },
            ...{ remoteEndpoints: { registration: REGISTRATION_URL } },
          }),
        },
        provideHttpClient(withXhr()),
        provideHttpClientTesting(),
      ],
    });
    service = TestBed.inject(WebAuthnService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  describe('register', () => {
    it('emits the standard response when the credential has no toJSON()', async () => {
      const response = await firstValueFrom(service.register(creationOptions));

      expect(response).toStrictEqual(standardResponse);
    });

    it('emits the result of toJSON() when the credential has it', async () => {
      const native = { id: 'native' } as unknown as RegistrationResponseJSON;
      const credential = fakeRegistrationCredential() as unknown as {
        toJSON: () => RegistrationResponseJSON;
      };
      credential.toJSON = () => native;
      fake.create.mockResolvedValue(
        credential as unknown as PublicKeyCredential
      );

      const response = await firstValueFrom(service.register(creationOptions));

      expect(response).toBe(native);
    });

    it('gives AuthenticatorError for a null credential', async () => {
      fake.create.mockResolvedValue(null);

      await expect(
        firstValueFrom(service.register(creationOptions))
      ).rejects.toBeInstanceOf(AuthenticatorError);
    });

    it('gives AuthenticatorError for a credential that is not a PublicKeyCredential', async () => {
      fake.create.mockResolvedValue({
        type: 'password',
      } as unknown as Credential);

      await expect(
        firstValueFrom(service.register(creationOptions))
      ).rejects.toBeInstanceOf(AuthenticatorError);
    });

    it('maps InvalidStateError on create to the already-registered message', async () => {
      fake.create.mockRejectedValue(
        new DOMException('excluded', 'InvalidStateError')
      );

      await expect(
        firstValueFrom(service.register(creationOptions))
      ).rejects.toMatchObject({
        message:
          'Authenticator error: the authenticator already holds a credential for this account',
      });
    });
  });

  describe('cancellation', () => {
    it('does not call create() until subscribe', () => {
      service.register(creationOptions);

      expect(fake.create).not.toHaveBeenCalled();
    });

    it('passes publicKey and a signal to create()', async () => {
      await firstValueFrom(service.register(creationOptions));

      expect(fake.create).toHaveBeenCalledWith({
        publicKey: creationOptions,
        signal: expect.any(AbortSignal),
      });
    });

    it('aborts create() when the subscriber unsubscribes', () => {
      let browserSignal: AbortSignal | null | undefined;
      fake.create.mockImplementation((options) => {
        browserSignal = options?.signal;
        return new Promise(() => undefined);
      });

      service.register(creationOptions).subscribe().unsubscribe();

      expect(browserSignal?.aborted).toBe(true);
    });

    it("errors with CeremonyAbortedError when the caller's signal is aborted", async () => {
      await expect(
        firstValueFrom(
          service.register(creationOptions, { signal: AbortSignal.abort() })
        )
      ).rejects.toBeInstanceOf(CeremonyAbortedError);
      expect(fake.create).not.toHaveBeenCalled();
    });

    it('D17: a synchronous throw from create() arrives on the error channel', async () => {
      fake.create.mockImplementation(() => {
        throw new TypeError('boom');
      });
      let result!: ReturnType<typeof service.register>;

      expect(() => (result = service.register(creationOptions))).not.toThrow();

      await expect(firstValueFrom(result)).rejects.toBeInstanceOf(
        WebAuthnError
      );
    });
  });

  describe('registerRemote', () => {
    const serverOptions: PublicKeyCredentialCreationOptionsJSON = {
      rp: { name: 'Test App', id: 'example.com' },
      user: { id: 'AQIDBA', name: 'alice', displayName: 'Alice' },
      challenge: 'BQYHCA',
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
    };

    it('emits the standard response', async () => {
      const result = firstValueFrom(service.registerRemote({}));
      http.expectOne(REGISTRATION_URL).flush(serverOptions);

      expect(await result).toStrictEqual(standardResponse);
    });

    it("passes the caller's signal on to the ceremony", async () => {
      const result = firstValueFrom(
        service.registerRemote({}, { signal: AbortSignal.abort() })
      );
      http.expectOne(REGISTRATION_URL).flush(serverOptions);

      await expect(result).rejects.toBeInstanceOf(CeremonyAbortedError);
      expect(fake.create).not.toHaveBeenCalled();
    });

    it('gives AuthenticatorError for a null credential', async () => {
      fake.create.mockResolvedValue(null);
      const result = firstValueFrom(service.registerRemote({}));
      http.expectOne(REGISTRATION_URL).flush(serverOptions);

      await expect(result).rejects.toBeInstanceOf(AuthenticatorError);
    });
  });
});
