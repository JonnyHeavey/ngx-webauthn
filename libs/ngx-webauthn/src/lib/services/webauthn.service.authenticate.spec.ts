import { provideHttpClient, withXhr } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';

import {
  fakeAuthenticationCredential,
  useFakeCredentials,
} from '../../testing/fake-credentials';
import {
  AuthenticatorError,
  CeremonyAbortedError,
  UnsupportedOperationError,
  WebAuthnError,
} from '../errors/webauthn.errors';
import { WEBAUTHN_CONFIG, createWebAuthnConfig } from '../model/service-config';
import { WebAuthnService } from './webauthn.service';

const AUTHENTICATION_URL =
  'https://api.example.com/webauthn/authentication/options';

const requestOptions: PublicKeyCredentialRequestOptions = {
  challenge: new Uint8Array([5, 6, 7, 8]),
  rpId: 'example.com',
};

/** What the fake authentication credential gives, as the standard JSON. */
const standardResponse: AuthenticationResponseJSON = {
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

describe('WebAuthnService authentication response', () => {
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
            ...{ remoteEndpoints: { authentication: AUTHENTICATION_URL } },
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

  describe('authenticate', () => {
    it('emits the standard response when the credential has no toJSON()', async () => {
      const response = await firstValueFrom(
        service.authenticate(requestOptions)
      );

      expect(response).toStrictEqual(standardResponse);
    });

    it('emits the result of toJSON() when the credential has it', async () => {
      const native = { id: 'native' } as unknown as AuthenticationResponseJSON;
      const credential = fakeAuthenticationCredential() as unknown as {
        toJSON: () => AuthenticationResponseJSON;
      };
      credential.toJSON = () => native;
      fake.get.mockResolvedValue(credential as unknown as PublicKeyCredential);

      const response = await firstValueFrom(
        service.authenticate(requestOptions)
      );

      expect(response).toBe(native);
    });

    it('leaves userHandle out when the authenticator gives none', async () => {
      const credential = fakeAuthenticationCredential() as unknown as {
        response: { userHandle: ArrayBuffer | null };
      };
      credential.response.userHandle = null;
      fake.get.mockResolvedValue(credential as unknown as PublicKeyCredential);

      const response = await firstValueFrom(
        service.authenticate(requestOptions)
      );

      expect(response.response).not.toHaveProperty('userHandle');
    });

    it('gives AuthenticatorError for a null credential', async () => {
      fake.get.mockResolvedValue(null);

      await expect(
        firstValueFrom(service.authenticate(requestOptions))
      ).rejects.toBeInstanceOf(AuthenticatorError);
    });

    it('gives AuthenticatorError for a credential that is not a PublicKeyCredential', async () => {
      fake.get.mockResolvedValue({ type: 'password' } as unknown as Credential);

      await expect(
        firstValueFrom(service.authenticate(requestOptions))
      ).rejects.toBeInstanceOf(AuthenticatorError);
    });

    it('maps InvalidStateError on get to the plain state message', async () => {
      fake.get.mockRejectedValue(
        new DOMException('state', 'InvalidStateError')
      );

      await expect(
        firstValueFrom(service.authenticate(requestOptions))
      ).rejects.toMatchObject({
        message: 'Authenticator error: invalid authenticator state',
      });
    });
  });

  describe('cancellation', () => {
    it('does not call get() until subscribe', () => {
      service.authenticate(requestOptions);

      expect(fake.get).not.toHaveBeenCalled();
    });

    it('passes publicKey and a signal to get()', async () => {
      await firstValueFrom(service.authenticate(requestOptions));

      expect(fake.get).toHaveBeenCalledWith({
        publicKey: requestOptions,
        signal: expect.any(AbortSignal),
      });
    });

    it('aborts get() when the subscriber unsubscribes', () => {
      let browserSignal: AbortSignal | null | undefined;
      fake.get.mockImplementation((options) => {
        browserSignal = options?.signal;
        return new Promise(() => undefined);
      });

      service.authenticate(requestOptions).subscribe().unsubscribe();

      expect(browserSignal?.aborted).toBe(true);
    });

    it("errors with CeremonyAbortedError when the caller's signal is aborted", async () => {
      await expect(
        firstValueFrom(
          service.authenticate(requestOptions, { signal: AbortSignal.abort() })
        )
      ).rejects.toBeInstanceOf(CeremonyAbortedError);
      expect(fake.get).not.toHaveBeenCalled();
    });

    it('D17: a synchronous throw from get() arrives on the error channel', async () => {
      fake.get.mockImplementation(() => {
        throw new TypeError('boom');
      });
      let result!: ReturnType<typeof service.authenticate>;

      expect(
        () => (result = service.authenticate(requestOptions))
      ).not.toThrow();

      await expect(firstValueFrom(result)).rejects.toBeInstanceOf(
        WebAuthnError
      );
    });
  });

  describe('authenticateRemote', () => {
    const serverOptions: PublicKeyCredentialRequestOptionsJSON = {
      challenge: 'BQYHCA',
      rpId: 'example.com',
    };

    it('emits the standard response', async () => {
      const result = firstValueFrom(service.authenticateRemote({}));
      http.expectOne(AUTHENTICATION_URL).flush(serverOptions);

      expect(await result).toStrictEqual(standardResponse);
    });

    it("passes the caller's signal on to the ceremony", async () => {
      const result = firstValueFrom(
        service.authenticateRemote({}, { signal: AbortSignal.abort() })
      );
      http.expectOne(AUTHENTICATION_URL).flush(serverOptions);

      await expect(result).rejects.toBeInstanceOf(CeremonyAbortedError);
      expect(fake.get).not.toHaveBeenCalled();
    });

    it('gives AuthenticatorError for a null credential', async () => {
      fake.get.mockResolvedValue(null);
      const result = firstValueFrom(service.authenticateRemote({}));
      http.expectOne(AUTHENTICATION_URL).flush(serverOptions);

      await expect(result).rejects.toBeInstanceOf(AuthenticatorError);
    });
  });

  describe('without WebAuthn in the browser', () => {
    beforeEach(() => {
      Reflect.deleteProperty(globalThis, 'PublicKeyCredential');
    });

    it('isSupported() is false', () => {
      expect(service.isSupported()).toBe(false);
    });

    it('register gives UnsupportedOperationError', async () => {
      await expect(
        firstValueFrom(
          service.register({
            rp: { name: 'Test App' },
            user: {
              id: new Uint8Array([1]),
              name: 'alice',
              displayName: 'Alice',
            },
            challenge: new Uint8Array([2]),
            pubKeyCredParams: [],
          })
        )
      ).rejects.toBeInstanceOf(UnsupportedOperationError);
      expect(fake.create).not.toHaveBeenCalled();
    });

    it('authenticate gives UnsupportedOperationError', async () => {
      await expect(
        firstValueFrom(service.authenticate(requestOptions))
      ).rejects.toBeInstanceOf(UnsupportedOperationError);
      expect(fake.get).not.toHaveBeenCalled();
    });

    it('authenticateRemote gives UnsupportedOperationError', async () => {
      const result = firstValueFrom(service.authenticateRemote({}));
      http
        .expectOne(AUTHENTICATION_URL)
        .flush({ challenge: 'BQYHCA', rpId: 'example.com' });

      await expect(result).rejects.toBeInstanceOf(UnsupportedOperationError);
      expect(fake.get).not.toHaveBeenCalled();
    });
  });
});
