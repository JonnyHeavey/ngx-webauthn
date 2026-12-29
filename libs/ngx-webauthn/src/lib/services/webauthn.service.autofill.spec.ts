import { provideHttpClient, withXhr } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';

import {
  fakeAuthenticationCredential,
  fakeRegistrationCredential,
  useFakeCredentials,
} from '../../testing/fake-credentials';
import {
  CeremonyAbortedError,
  UnsupportedOperationError,
  WebAuthnError,
  WebAuthnErrorType,
} from '../errors/webauthn.errors';
import type { WebAuthnSupport } from '../model';
import { WEBAUTHN_CONFIG, createWebAuthnConfig } from '../model/service-config';
import { WebAuthnService } from './webauthn.service';

const AUTHENTICATION_URL =
  'https://api.example.com/webauthn/authentication/options';

const requestOptions: PublicKeyCredentialRequestOptions = {
  challenge: new Uint8Array([5, 6, 7, 8]),
  rpId: 'example.com',
};

const creationOptions: PublicKeyCredentialCreationOptions = {
  rp: { name: 'Test App', id: 'example.com' },
  user: { id: new Uint8Array([1]), name: 'alice', displayName: 'Alice' },
  challenge: new Uint8Array([5, 6, 7, 8]),
  pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
};

/** A browser request that stays pending until its signal aborts. */
function pendingUntilAborted(
  options: CredentialCreationOptions | CredentialRequestOptions | undefined
): Promise<Credential | null> {
  return new Promise((_resolve, reject) => {
    options?.signal?.addEventListener('abort', () =>
      reject(new DOMException('aborted', 'AbortError'))
    );
  });
}

describe('WebAuthnService passkey autofill and support', () => {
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
            remoteEndpoints: { authentication: AUTHENTICATION_URL },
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

  /** The controller of the pending conditional request, for the stored-state checks. */
  const pending = () =>
    (service as unknown as { pendingConditional?: AbortController })
      .pendingConditional;

  describe('mediation', () => {
    it('passes mediation to get()', async () => {
      await firstValueFrom(
        service.authenticate(requestOptions, { mediation: 'conditional' })
      );

      expect(fake.get).toHaveBeenCalledWith({
        publicKey: requestOptions,
        signal: expect.any(AbortSignal),
        mediation: 'conditional',
      });
    });

    it('passes a modal mediation to get()', async () => {
      await firstValueFrom(
        service.authenticate(requestOptions, { mediation: 'required' })
      );

      expect(fake.get.mock.calls[0][0]?.mediation).toBe('required');
    });

    it('passes mediation through authenticateRemote', async () => {
      const result = firstValueFrom(
        service.authenticateRemote({}, { mediation: 'conditional' })
      );
      http
        .expectOne(AUTHENTICATION_URL)
        .flush({ challenge: 'BQYHCA', rpId: 'example.com' });

      await result;

      expect(fake.get.mock.calls[0][0]?.mediation).toBe('conditional');
    });
  });

  describe('a pending conditional request', () => {
    beforeEach(() => {
      fake.get.mockImplementation(async (options) =>
        options?.mediation === 'conditional'
          ? pendingUntilAborted(options)
          : fakeAuthenticationCredential()
      );
    });

    it('is aborted by a modal authenticate and errors with CeremonyAbortedError', async () => {
      const errors: unknown[] = [];
      service
        .authenticate(requestOptions, { mediation: 'conditional' })
        .subscribe({ error: (error) => errors.push(error) });

      await firstValueFrom(service.authenticate(requestOptions));

      expect(errors).toHaveLength(1);
      expect(errors[0]).toBeInstanceOf(CeremonyAbortedError);
    });

    it('is aborted by a register', async () => {
      fake.create.mockImplementation(async () => fakeRegistrationCredential());
      const errors: unknown[] = [];
      service
        .authenticate(requestOptions, { mediation: 'conditional' })
        .subscribe({ error: (error) => errors.push(error) });

      await firstValueFrom(service.register(creationOptions));

      expect(errors[0]).toBeInstanceOf(CeremonyAbortedError);
    });

    it('is aborted by a second conditional request, which stays pending', () => {
      const first: unknown[] = [];
      const second: unknown[] = [];
      service
        .authenticate(requestOptions, { mediation: 'conditional' })
        .subscribe({ error: (error) => first.push(error) });
      const firstController = pending();

      service
        .authenticate(requestOptions, { mediation: 'conditional' })
        .subscribe({ error: (error) => second.push(error) });

      expect(firstController?.signal.aborted).toBe(true);
      expect(first[0]).toBeInstanceOf(CeremonyAbortedError);
      expect(second).toEqual([]);
      expect(pending()).toBeDefined();
      expect(pending()).not.toBe(firstController);
    });

    it('is not aborted by a ceremony that never starts', () => {
      const errors: unknown[] = [];
      service
        .authenticate(requestOptions, { mediation: 'conditional' })
        .subscribe({ error: (error) => errors.push(error) });

      service.authenticate(requestOptions);

      expect(errors).toEqual([]);
    });

    it('still honours the caller signal', () => {
      const caller = new AbortController();
      const errors: unknown[] = [];
      service
        .authenticate(requestOptions, {
          mediation: 'conditional',
          signal: caller.signal,
        })
        .subscribe({ error: (error) => errors.push(error) });

      caller.abort();

      expect(errors[0]).toBeInstanceOf(CeremonyAbortedError);
      expect(pending()).toBeUndefined();
    });
  });

  describe('a conditional request where AbortSignal.any is missing', () => {
    const original = Object.getOwnPropertyDescriptor(AbortSignal, 'any');

    beforeEach(() => {
      fake.get.mockImplementation(async (options) =>
        options?.mediation === 'conditional'
          ? pendingUntilAborted(options)
          : fakeAuthenticationCredential()
      );
      Object.defineProperty(AbortSignal, 'any', {
        value: undefined,
        configurable: true,
        writable: true,
      });
    });

    afterEach(() => {
      if (original) {
        Object.defineProperty(AbortSignal, 'any', original);
      }
    });

    it('errors with CeremonyAbortedError when the caller signal aborts', () => {
      const caller = new AbortController();
      const errors: unknown[] = [];
      service
        .authenticate(requestOptions, {
          mediation: 'conditional',
          signal: caller.signal,
        })
        .subscribe({ error: (error) => errors.push(error) });

      caller.abort();

      expect(errors[0]).toBeInstanceOf(CeremonyAbortedError);
      expect(pending()).toBeUndefined();
    });

    it('errors with CeremonyAbortedError when the caller signal is already aborted', () => {
      const caller = new AbortController();
      caller.abort();
      const errors: unknown[] = [];
      service
        .authenticate(requestOptions, {
          mediation: 'conditional',
          signal: caller.signal,
        })
        .subscribe({ error: (error) => errors.push(error) });

      expect(errors[0]).toBeInstanceOf(CeremonyAbortedError);
    });

    it('is still aborted by a later modal ceremony', async () => {
      const caller = new AbortController();
      const errors: unknown[] = [];
      service
        .authenticate(requestOptions, {
          mediation: 'conditional',
          signal: caller.signal,
        })
        .subscribe({ error: (error) => errors.push(error) });

      await firstValueFrom(service.authenticate(requestOptions));

      expect(errors[0]).toBeInstanceOf(CeremonyAbortedError);
    });

    it('removes its listener from the caller signal when the ceremony ends', () => {
      const caller = new AbortController();
      const remove = jest.spyOn(caller.signal, 'removeEventListener');
      service
        .authenticate(requestOptions, {
          mediation: 'conditional',
          signal: caller.signal,
        })
        .subscribe({ error: () => undefined })
        .unsubscribe();

      expect(remove).toHaveBeenCalledWith('abort', expect.any(Function));
    });
  });

  describe('the stored controller', () => {
    it('is not stored for a non-conditional authenticate', async () => {
      fake.get.mockImplementation(() => new Promise(() => undefined));
      const subscription = service.authenticate(requestOptions).subscribe();

      expect(pending()).toBeUndefined();
      subscription.unsubscribe();
    });

    it('is not stored for another mediation', () => {
      fake.get.mockImplementation(() => new Promise(() => undefined));
      const subscription = service
        .authenticate(requestOptions, { mediation: 'optional' })
        .subscribe();

      expect(pending()).toBeUndefined();
      subscription.unsubscribe();
    });

    it('is stored while a conditional request is pending', () => {
      fake.get.mockImplementation(() => new Promise(() => undefined));
      const subscription = service
        .authenticate(requestOptions, { mediation: 'conditional' })
        .subscribe();

      expect(pending()).toBeInstanceOf(AbortController);
      subscription.unsubscribe();
    });

    it('is cleared when the conditional Observable completes', async () => {
      await firstValueFrom(
        service.authenticate(requestOptions, { mediation: 'conditional' })
      );

      expect(pending()).toBeUndefined();
    });

    it('is cleared when the conditional Observable errors', async () => {
      fake.get.mockRejectedValue(new DOMException('no', 'NotAllowedError'));

      await expect(
        firstValueFrom(
          service.authenticate(requestOptions, { mediation: 'conditional' })
        )
      ).rejects.toBeInstanceOf(WebAuthnError);

      expect(pending()).toBeUndefined();
    });

    it('is cleared when the subscriber unsubscribes', () => {
      fake.get.mockImplementation(() => new Promise(() => undefined));

      service
        .authenticate(requestOptions, { mediation: 'conditional' })
        .subscribe()
        .unsubscribe();

      expect(pending()).toBeUndefined();
    });
  });

  describe('getSupport', () => {
    const readout = () => firstValueFrom(service.getSupport());
    const statics = () =>
      fake.PublicKeyCredential as Record<string, unknown> &
        typeof fake.PublicKeyCredential;

    it('reports platform and conditional availability when both statics are present', async () => {
      statics()['isConditionalMediationAvailable'] = jest.fn(async () => true);

      await expect(readout()).resolves.toStrictEqual<WebAuthnSupport>({
        isSupported: true,
        isPlatformAuthenticatorAvailable: true,
        isConditionalMediationAvailable: true,
      });
    });

    it('reports what each static answers', async () => {
      statics()['isConditionalMediationAvailable'] = jest.fn(async () => false);
      fake.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable?.mockResolvedValue(
        false
      );

      await expect(readout()).resolves.toStrictEqual<WebAuthnSupport>({
        isSupported: true,
        isPlatformAuthenticatorAvailable: false,
        isConditionalMediationAvailable: false,
      });
    });

    it('reports conditional mediation as unavailable when its static is absent', async () => {
      await expect(readout()).resolves.toMatchObject({
        isPlatformAuthenticatorAvailable: true,
        isConditionalMediationAvailable: false,
      });
    });

    it('has no supportedTransports field', async () => {
      await expect(readout()).resolves.not.toHaveProperty(
        'supportedTransports'
      );
    });

    it('errors with UnsupportedOperationError where WebAuthn is missing', async () => {
      Reflect.deleteProperty(globalThis, 'PublicKeyCredential');

      await expect(readout()).rejects.toBeInstanceOf(UnsupportedOperationError);
    });

    it('errors with an UNKNOWN WebAuthnError that keeps the cause when a check rejects', async () => {
      const cause = new Error('Platform check failed');
      fake.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable?.mockRejectedValue(
        cause
      );

      await expect(readout()).rejects.toMatchObject({
        type: WebAuthnErrorType.UNKNOWN,
        message: 'Failed to check WebAuthn support',
        cause,
      });
    });

    it('errors the same way when the conditional check rejects', async () => {
      statics()['isConditionalMediationAvailable'] = jest.fn(async () => {
        throw new Error('boom');
      });

      await expect(readout()).rejects.toBeInstanceOf(WebAuthnError);
    });
  });
});
