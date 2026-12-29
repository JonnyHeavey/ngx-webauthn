import { HttpClient, provideHttpClient, withXhr } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Observable, firstValueFrom } from 'rxjs';

import { useFakeCredentials } from '../../testing/fake-credentials';
import {
  CeremonyNotAllowedError,
  InvalidOptionsError,
  InvalidRemoteOptionsError,
  RemoteEndpointError,
  UnsupportedOperationError,
  WebAuthnTimeoutError,
} from '../errors/webauthn.errors';
import type { WebAuthnConfig } from '../model';
import { WEBAUTHN_CONFIG, createWebAuthnConfig } from '../model/service-config';
import { provideWebAuthn } from '../providers/webauthn.providers';
import { WebAuthnService } from './webauthn.service';

const REGISTRATION_URL =
  'https://api.example.com/webauthn/registration/options';
const AUTHENTICATION_URL =
  'https://api.example.com/webauthn/authentication/options';

const creationOptions: PublicKeyCredentialCreationOptionsJSON = {
  rp: { name: 'Test App', id: 'example.com' },
  user: { id: 'AQIDBA', name: 'alice', displayName: 'Alice' },
  challenge: 'Y2hhbGxlbmdl',
  pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
};

const requestOptions: PublicKeyCredentialRequestOptionsJSON = {
  challenge: 'Y2hhbGxlbmdl',
  allowCredentials: [{ type: 'public-key', id: 'AQIDBA' }],
};

describe('WebAuthnService remote methods', () => {
  const fake = useFakeCredentials();
  let service: WebAuthnService;
  let http: HttpTestingController;

  function configure(remoteEndpoints?: WebAuthnConfig['remoteEndpoints']) {
    TestBed.configureTestingModule({
      providers: [
        {
          provide: WEBAUTHN_CONFIG,
          useValue: createWebAuthnConfig({
            relyingParty: { name: 'Test App', id: 'example.com' },
            remoteEndpoints,
          }),
        },
        provideHttpClient(withXhr()),
        provideHttpClientTesting(),
      ],
    });
    service = TestBed.inject(WebAuthnService);
    http = TestBed.inject(HttpTestingController);
  }

  const endpoints = {
    registration: REGISTRATION_URL,
    authentication: AUTHENTICATION_URL,
    requestOptions: { timeout: 10000 },
  };

  describe('with both endpoints configured', () => {
    beforeEach(() => configure(endpoints));

    afterEach(() => http.verify());

    describe('registerRemote', () => {
      it('posts the body, parses the options and runs the ceremony', async () => {
        const result = firstValueFrom(
          service.registerRemote({ username: 'alice' })
        );

        const req = http.expectOne(REGISTRATION_URL);
        expect(req.request.method).toBe('POST');
        expect(req.request.body).toEqual({ username: 'alice' });
        req.flush(creationOptions);

        expect((await result).id).toBe('AQIDBA');
        const publicKey = fake.create.mock.calls[0][0]?.publicKey;
        expect(publicKey?.challenge).toEqual(
          new Uint8Array([0x63, 0x68, 0x61, 0x6c, 0x6c, 0x65, 0x6e, 0x67, 0x65])
            .buffer
        );
      });

      it('accepts an empty body', async () => {
        const result = firstValueFrom(service.registerRemote({}));

        const req = http.expectOne(REGISTRATION_URL);
        expect(req.request.body).toEqual({});
        req.flush(creationOptions);

        expect((await result).id).toBe('AQIDBA');
      });

      it.each([
        ['null', null],
        ['an array', [creationOptions]],
        ['a string', 'options'],
        ['an object with no challenge', { rp: creationOptions.rp }],
        ['an object with a numeric challenge', { challenge: 42 }],
      ])('errors with InvalidRemoteOptionsError for %s', async (_, body) => {
        const result = firstValueFrom(service.registerRemote({}));

        http.expectOne(REGISTRATION_URL).flush(body);

        await expect(result).rejects.toBeInstanceOf(InvalidRemoteOptionsError);
        expect(fake.create).not.toHaveBeenCalled();
      });

      it('errors with InvalidRemoteOptionsError when the options cannot be parsed', async () => {
        const result = firstValueFrom(service.registerRemote({}));

        http
          .expectOne(REGISTRATION_URL)
          .flush({ ...creationOptions, challenge: 'not base64url!' });

        await expect(result).rejects.toBeInstanceOf(InvalidRemoteOptionsError);
        expect(fake.create).not.toHaveBeenCalled();
      });

      it.each([
        [404, 'Not Found'],
        [500, 'Internal Server Error'],
      ])(
        'errors with RemoteEndpointError for HTTP %d',
        async (status, text) => {
          const result = firstValueFrom(service.registerRemote({}));

          http
            .expectOne(REGISTRATION_URL)
            .flush('failure', { status, statusText: text });

          const error = await result.catch((e: unknown) => e);
          expect(error).toBeInstanceOf(RemoteEndpointError);
          expect((error as RemoteEndpointError).context).toMatchObject({
            url: REGISTRATION_URL,
            operation: 'registration',
            status,
          });
        }
      );

      it('B6: a NotAllowedError during the ceremony arrives as CeremonyNotAllowedError', async () => {
        fake.create.mockRejectedValueOnce(
          new DOMException('dismissed', 'NotAllowedError')
        );
        const result = firstValueFrom(service.registerRemote({}));

        http.expectOne(REGISTRATION_URL).flush(creationOptions);

        await expect(result).rejects.toBeInstanceOf(CeremonyNotAllowedError);
      });

      it('errors with UnsupportedOperationError in a browser without WebAuthn', async () => {
        Reflect.deleteProperty(globalThis, 'PublicKeyCredential');
        const result = firstValueFrom(service.registerRemote({}));

        http.expectOne(REGISTRATION_URL).flush(creationOptions);

        await expect(result).rejects.toBeInstanceOf(UnsupportedOperationError);
        expect(fake.create).not.toHaveBeenCalled();
      });

      it('errors with RemoteEndpointError for a network failure', async () => {
        const result = firstValueFrom(service.registerRemote({}));

        http.expectOne(REGISTRATION_URL).error(new ProgressEvent('error'));

        await expect(result).rejects.toBeInstanceOf(RemoteEndpointError);
      });
    });

    describe('authenticateRemote', () => {
      it('posts the body, parses the options and runs the ceremony', async () => {
        const result = firstValueFrom(
          service.authenticateRemote({ sessionId: 'abc' })
        );

        const req = http.expectOne(AUTHENTICATION_URL);
        expect(req.request.method).toBe('POST');
        expect(req.request.body).toEqual({ sessionId: 'abc' });
        req.flush(requestOptions);

        expect((await result).response.signature).toBe('MjM0');
        expect(fake.get).toHaveBeenCalledTimes(1);
      });

      it('posts an empty object when called without a body', async () => {
        const result = firstValueFrom(service.authenticateRemote());

        const req = http.expectOne(AUTHENTICATION_URL);
        expect(req.request.body).toEqual({});
        req.flush(requestOptions);

        expect((await result).response.signature).toBe('MjM0');
      });

      it('B3: options that name the hybrid transport reach get()', async () => {
        const result = firstValueFrom(service.authenticateRemote());

        http.expectOne(AUTHENTICATION_URL).flush({
          challenge: 'Y2hhbGxlbmdl',
          allowCredentials: [
            {
              type: 'public-key',
              id: 'AQIDBA',
              transports: ['hybrid', 'internal'],
            },
          ],
        });

        await result;
        const publicKey = fake.get.mock.calls[0][0]?.publicKey;
        expect(publicKey?.allowCredentials?.[0].transports).toEqual([
          'hybrid',
          'internal',
        ]);
      });

      it('B3: options with a value the library has never seen reach get()', async () => {
        const result = firstValueFrom(service.authenticateRemote());

        http.expectOne(AUTHENTICATION_URL).flush({
          challenge: 'Y2hhbGxlbmdl',
          userVerification: 'some-future-value',
        });

        await result;
        expect(fake.get.mock.calls[0][0]?.publicKey?.userVerification).toBe(
          'some-future-value'
        );
      });

      it.each([
        ['null', null],
        ['an array', [requestOptions]],
        ['an object with no challenge', { timeout: 60000 }],
      ])('errors with InvalidRemoteOptionsError for %s', async (_, body) => {
        const result = firstValueFrom(service.authenticateRemote());

        http.expectOne(AUTHENTICATION_URL).flush(body);

        await expect(result).rejects.toBeInstanceOf(InvalidRemoteOptionsError);
        expect(fake.get).not.toHaveBeenCalled();
      });

      it('errors with InvalidRemoteOptionsError when the options cannot be parsed', async () => {
        const result = firstValueFrom(service.authenticateRemote());

        http
          .expectOne(AUTHENTICATION_URL)
          .flush({ ...requestOptions, challenge: 'not base64url!' });

        await expect(result).rejects.toBeInstanceOf(InvalidRemoteOptionsError);
        expect(fake.get).not.toHaveBeenCalled();
      });

      it('B6: a NotAllowedError during the ceremony arrives as CeremonyNotAllowedError', async () => {
        fake.get.mockRejectedValueOnce(
          new DOMException('dismissed', 'NotAllowedError')
        );
        const result = firstValueFrom(service.authenticateRemote());

        http.expectOne(AUTHENTICATION_URL).flush(requestOptions);

        await expect(result).rejects.toBeInstanceOf(CeremonyNotAllowedError);
      });

      it.each([
        [401, 'Unauthorized'],
        [503, 'Service Unavailable'],
      ])(
        'errors with RemoteEndpointError for HTTP %d',
        async (status, text) => {
          const result = firstValueFrom(service.authenticateRemote());

          http
            .expectOne(AUTHENTICATION_URL)
            .flush('failure', { status, statusText: text });

          const error = await result.catch((e: unknown) => e);
          expect(error).toBeInstanceOf(RemoteEndpointError);
          expect((error as RemoteEndpointError).context).toMatchObject({
            url: AUTHENTICATION_URL,
            operation: 'authentication',
            status,
          });
        }
      );
    });
  });
});

describe('WebAuthnService remote request timeout', () => {
  useFakeCredentials();
  let service: WebAuthnService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        {
          provide: WEBAUTHN_CONFIG,
          useValue: createWebAuthnConfig({
            relyingParty: { name: 'Test App', id: 'example.com' },
            remoteEndpoints: {
              registration: REGISTRATION_URL,
              authentication: AUTHENTICATION_URL,
              requestOptions: { timeout: 5 },
            },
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

  it('registerRemote errors with WebAuthnTimeoutError when the options request is slow', async () => {
    const error = await firstValueFrom(service.registerRemote({})).catch(
      (e: unknown) => e
    );

    expect(error).toBeInstanceOf(WebAuthnTimeoutError);
    expect(http.expectOne(REGISTRATION_URL).cancelled).toBe(true);
  });

  it('authenticateRemote errors with WebAuthnTimeoutError when the options request is slow', async () => {
    const error = await firstValueFrom(service.authenticateRemote()).catch(
      (e: unknown) => e
    );

    expect(error).toBeInstanceOf(WebAuthnTimeoutError);
    expect(http.expectOne(AUTHENTICATION_URL).cancelled).toBe(true);
  });
});

describe('WebAuthnService remote methods without an endpoint', () => {
  useFakeCredentials();
  let service: WebAuthnService;

  function configure(remoteEndpoints?: WebAuthnConfig['remoteEndpoints']) {
    TestBed.configureTestingModule({
      providers: [
        {
          provide: WEBAUTHN_CONFIG,
          useValue: createWebAuthnConfig({
            relyingParty: { name: 'Test App', id: 'example.com' },
            remoteEndpoints,
          }),
        },
        provideHttpClient(withXhr()),
        provideHttpClientTesting(),
      ],
    });
    service = TestBed.inject(WebAuthnService);
  }

  function callWithoutThrowing(call: () => Observable<unknown>) {
    try {
      return call();
    } catch (error) {
      throw new Error('The remote method threw instead of erroring', {
        cause: error,
      });
    }
  }

  it('B9: registerRemote returns an Observable that errors with InvalidOptionsError', async () => {
    configure();

    const result = callWithoutThrowing(() => service.registerRemote({}));

    await expect(firstValueFrom(result)).rejects.toBeInstanceOf(
      InvalidOptionsError
    );
  });

  it('B9: authenticateRemote returns an Observable that errors with InvalidOptionsError', async () => {
    configure();

    const result = callWithoutThrowing(() => service.authenticateRemote());

    await expect(firstValueFrom(result)).rejects.toBeInstanceOf(
      InvalidOptionsError
    );
  });

  it('names only the endpoint that is missing', async () => {
    configure({ authentication: AUTHENTICATION_URL });

    await expect(
      firstValueFrom(service.registerRemote({}))
    ).rejects.toBeInstanceOf(InvalidOptionsError);
  });

  it('keeps a configured request timeout of 0', async () => {
    configure({
      registration: REGISTRATION_URL,
      requestOptions: { timeout: 0 },
    });

    await expect(
      firstValueFrom(service.registerRemote({}))
    ).rejects.toBeInstanceOf(WebAuthnTimeoutError);
  });
});

describe('WebAuthnService remote methods without HttpClient', () => {
  useFakeCredentials();
  let service: WebAuthnService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideWebAuthn({
          relyingParty: { name: 'Test App', id: 'example.com' },
          remoteEndpoints: {
            registration: REGISTRATION_URL,
            authentication: AUTHENTICATION_URL,
          },
        }),
        // Angular 22 provides HttpClient in root, so an application has to
        // take it away on purpose for the service to find none.
        { provide: HttpClient, useValue: null },
      ],
    });
    service = TestBed.inject(WebAuthnService);
  });

  it('injects the service without asking for HttpClient', () => {
    expect(service).toBeInstanceOf(WebAuthnService);
  });

  it.each([
    ['registerRemote', () => service.registerRemote({})],
    ['authenticateRemote', () => service.authenticateRemote()],
  ])(
    '%s errors with InvalidOptionsError that names provideHttpClient()',
    async (_, call) => {
      const error = await firstValueFrom(call()).catch((e: unknown) => e);

      expect(error).toBeInstanceOf(InvalidOptionsError);
      expect((error as InvalidOptionsError).message).toContain(
        'provideHttpClient()'
      );
    }
  );
});
