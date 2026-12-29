import { TestBed } from '@angular/core/testing';
import { MatSnackBar } from '@angular/material/snack-bar';
import { WEBAUTHN_CONFIG, WebAuthnService } from 'ngx-webauthn';
import { of } from 'rxjs';
import { PAGE_URL } from '../page-url';
import { BackendClient } from './backend-client';
import { DemoStore, StoredCredential } from './demo.store';

const CREDENTIALS_KEY = 'webauthn-demo-credentials';
const names = { name: 'user', displayName: 'User' };

function registrationResponse(
  id: string,
  transports: string[] = ['internal']
): RegistrationResponseJSON {
  return {
    id,
    rawId: id,
    type: 'public-key',
    clientExtensionResults: {},
    response: {
      clientDataJSON: '',
      attestationObject: '',
      transports: transports as AuthenticatorTransport[],
    },
  } as RegistrationResponseJSON;
}

describe('DemoStore', () => {
  let backend: {
    health: jest.Mock;
    verifyRegistration: jest.Mock;
    verifyAuthentication: jest.Mock;
  };
  let snackBar: { open: jest.Mock; dismiss: jest.Mock };

  function createStore(pageUrl = 'http://localhost:4200/'): DemoStore {
    TestBed.configureTestingModule({
      providers: [
        {
          provide: WebAuthnService,
          useValue: {
            getSupport: () =>
              of({
                isSupported: true,
                isPlatformAuthenticatorAvailable: true,
                isConditionalMediationAvailable: false,
              }),
          },
        },
        { provide: PAGE_URL, useValue: pageUrl },
        { provide: BackendClient, useValue: backend },
        { provide: MatSnackBar, useValue: snackBar },
        {
          provide: WEBAUTHN_CONFIG,
          useValue: { relyingParty: { name: 'Demo', id: 'rp.example.com' } },
        },
      ],
    });
    return TestBed.inject(DemoStore);
  }

  const settle = () => jest.advanceTimersByTimeAsync(0);

  beforeEach(() => {
    jest.useFakeTimers();
    localStorage.clear();
    backend = {
      health: jest.fn().mockResolvedValue({ status: 'ok' }),
      verifyRegistration: jest.fn().mockResolvedValue({ verified: true }),
      verifyAuthentication: jest
        .fn()
        .mockResolvedValue({ verified: true, username: 'alice' }),
    };
    snackBar = { open: jest.fn(), dismiss: jest.fn() };
  });

  it.each([
    ['http://localhost:4200/', true],
    ['http://127.0.0.1:4200/', false],
    ['http://[::1]:4200/', false],
    ['https://jonnyheavey.github.io/ngx-webauthn/', false],
    ['http://192.168.1.20:4200/', false],
  ])('at %s offers backend mode: %s', (pageUrl, offered) => {
    expect(createStore(pageUrl).backendModeAvailable()).toBe(offered);
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  const HEALTH_CHECK_INTERVAL_MS = 30000;

  describe('ceremonyPending', () => {
    it('is false when idle', () => {
      expect(createStore().ceremonyPending()).toBe(false);
    });

    it.each([
      'isRegistering',
      'isAuthenticating',
      'isDirectRegistering',
      'isDirectAuthenticating',
    ] as const)('is true while %s is set', (flag) => {
      const store = createStore();

      store[flag].set(true);
      expect(store.ceremonyPending()).toBe(true);

      store[flag].set(false);
      expect(store.ceremonyPending()).toBe(false);
    });
  });

  describe('mode switch', () => {
    it('starts in local simulation', () => {
      const store = createStore();

      expect(store.mode()).toBe('local');
      expect(store.isBackend()).toBe(false);
    });

    it('toggles between local simulation and backend mode', () => {
      const store = createStore();

      store.toggleMode();
      expect(store.mode()).toBe('backend');
      expect(store.isBackend()).toBe(true);

      store.toggleMode();
      expect(store.mode()).toBe('local');
    });

    it('checks the backend on entering backend mode, and not on leaving it', async () => {
      const store = createStore();
      await settle();
      expect(backend.health).not.toHaveBeenCalled();

      store.toggleMode();
      expect(backend.health).toHaveBeenCalledTimes(1);

      store.toggleMode();
      expect(backend.health).toHaveBeenCalledTimes(1);
    });

    it.each([
      ['to backend mode', 0],
      ['back to local simulation', 1],
    ])('dismisses an open message when switching %s', (_name, earlier) => {
      const store = createStore();
      for (let i = 0; i < earlier; i++) {
        store.toggleMode();
      }
      snackBar.dismiss.mockClear();

      store.toggleMode();

      expect(snackBar.dismiss).toHaveBeenCalledTimes(1);
    });

    it('clears the server challenge on leaving backend mode', () => {
      const store = createStore();
      store.toggleMode();
      store.serverChallenge.set('abc');

      store.toggleMode();

      expect(store.serverChallenge()).toBeNull();
    });

    describe('results of the other mode', () => {
      const authenticationResponse = {
        id: 'cred',
        rawId: 'cred',
        type: 'public-key',
        clientExtensionResults: {},
        response: {},
      } as AuthenticationResponseJSON;

      function storeWithResults(): DemoStore {
        const store = createStore();
        store.lastRegistrationResult.set(registrationResponse('cred'));
        store.lastAuthenticationResult.set(authenticationResponse);
        store.verifiedRegistration.set({ username: 'alice' });
        store.verifiedAuthentication.set({ username: 'alice' });
        return store;
      }

      function expectNoResults(store: DemoStore): void {
        expect(store.lastRegistrationResult()).toBeNull();
        expect(store.lastAuthenticationResult()).toBeNull();
        expect(store.verifiedRegistration()).toBeNull();
        expect(store.verifiedAuthentication()).toBeNull();
      }

      it('are cleared on leaving backend mode after a verified authentication', () => {
        const store = createStore();
        store.toggleMode();
        store.lastAuthenticationResult.set(authenticationResponse);
        store.verifiedAuthentication.set({ username: 'alice' });

        store.toggleMode();

        expectNoResults(store);
      });

      it('are cleared on entering backend mode from local simulation', () => {
        const store = storeWithResults();

        store.toggleMode();

        expectNoResults(store);
      });

      it('are cleared on leaving backend mode after a verified registration', () => {
        const store = createStore();
        store.toggleMode();
        store.lastRegistrationResult.set(registrationResponse('cred'));
        store.verifiedRegistration.set({ username: 'alice' });

        store.toggleMode();

        expectNoResults(store);
      });
    });
  });

  describe('health polling', () => {
    it('does not start in local simulation', async () => {
      createStore();

      await jest.advanceTimersByTimeAsync(HEALTH_CHECK_INTERVAL_MS * 3);

      expect(backend.health).not.toHaveBeenCalled();
    });

    it('starts on entering backend mode', async () => {
      const store = createStore();
      store.toggleMode();
      backend.health.mockClear();

      await jest.advanceTimersByTimeAsync(HEALTH_CHECK_INTERVAL_MS * 2);

      expect(backend.health).toHaveBeenCalledTimes(2);
    });

    it('stops on leaving backend mode', async () => {
      const store = createStore();
      store.toggleMode();
      store.toggleMode();
      backend.health.mockClear();

      await jest.advanceTimersByTimeAsync(HEALTH_CHECK_INTERVAL_MS * 3);

      expect(backend.health).not.toHaveBeenCalled();
    });

    it('runs one timer after the mode enters backend twice', async () => {
      const store = createStore();
      store.toggleMode();
      store.toggleMode();
      store.toggleMode();
      backend.health.mockClear();

      await jest.advanceTimersByTimeAsync(HEALTH_CHECK_INTERVAL_MS);

      expect(backend.health).toHaveBeenCalledTimes(1);
    });

    it('stops when the store is destroyed', async () => {
      const store = createStore();
      store.toggleMode();
      TestBed.resetTestingModule();
      backend.health.mockClear();

      await jest.advanceTimersByTimeAsync(HEALTH_CHECK_INTERVAL_MS * 3);

      expect(backend.health).not.toHaveBeenCalled();
    });
  });

  describe('backend status', () => {
    it('is checking, not disconnected, until the first health reply arrives', async () => {
      backend.health.mockReturnValue(new Promise(() => undefined));
      const store = createStore();
      store.toggleMode();
      await settle();

      expect(store.backendStatus()).toBe('checking');
      expect(store.backendConnected()).toBe(false);
      expect(store.backendConnectionError()).toBeNull();
    });

    it('is disconnected only after a health check failed', async () => {
      backend.health.mockRejectedValue(new TypeError('Failed to fetch'));
      const store = createStore();
      store.toggleMode();
      await settle();

      expect(store.backendStatus()).toBe('disconnected');
    });

    it('is checking again when the mode is entered again', async () => {
      const store = createStore();
      store.toggleMode();
      await settle();
      store.toggleMode();
      backend.health.mockReturnValue(new Promise(() => undefined));

      store.toggleMode();

      expect(store.backendStatus()).toBe('checking');
    });

    it('is not connected, with no error, before any check', () => {
      const store = createStore();

      expect(store.backendConnected()).toBe(false);
      expect(store.backendConnectionError()).toBeNull();
    });

    it('becomes connected when the backend answers', async () => {
      const store = createStore();
      store.toggleMode();

      await settle();

      expect(store.backendConnected()).toBe(true);
      expect(store.backendConnectionError()).toBeNull();
    });

    it('becomes disconnected with the reason when the backend does not answer', async () => {
      backend.health.mockRejectedValue(new TypeError('Failed to fetch'));
      const store = createStore();
      store.toggleMode();

      await settle();

      expect(store.backendConnected()).toBe(false);
      expect(store.backendConnectionError()).toBe(
        'Cannot connect to backend. Is the server running?'
      );
    });

    it('recovers when a later check answers', async () => {
      backend.health.mockRejectedValueOnce(new TypeError('Failed to fetch'));
      const store = createStore();
      store.toggleMode();
      await settle();

      store.checkBackendConnection();
      await settle();

      expect(store.backendConnected()).toBe(true);
      expect(store.backendConnectionError()).toBeNull();
    });

    describe('a health reply that a newer check or a mode switch superseded', () => {
      function pendingHealth() {
        let resolve!: (value: { status: string }) => void;
        let reject!: (reason: unknown) => void;
        const promise = new Promise<{ status: string }>((res, rej) => {
          resolve = res;
          reject = rej;
        });
        return { promise, resolve, reject };
      }

      it('keeps connected when an earlier check fails after a later one succeeded', async () => {
        const first = pendingHealth();
        const second = pendingHealth();
        backend.health
          .mockReturnValueOnce(first.promise)
          .mockReturnValueOnce(second.promise);
        const store = createStore();
        store.toggleMode();
        store.toggleMode();
        store.toggleMode();

        second.resolve({ status: 'ok' });
        await settle();
        first.reject(new TypeError('Failed to fetch'));
        await settle();

        expect(store.backendStatus()).toBe('connected');
        expect(store.backendConnectionError()).toBeNull();
      });

      it('stays checking when an earlier check succeeds before this session answered', async () => {
        const first = pendingHealth();
        const second = pendingHealth();
        backend.health
          .mockReturnValueOnce(first.promise)
          .mockReturnValueOnce(second.promise);
        const store = createStore();
        store.toggleMode();
        store.toggleMode();
        store.toggleMode();

        first.resolve({ status: 'ok' });
        await settle();

        expect(store.backendStatus()).toBe('checking');
      });

      it('ignores a failure that arrives after leaving backend mode', async () => {
        const first = pendingHealth();
        backend.health.mockReturnValueOnce(first.promise);
        const store = createStore();
        store.toggleMode();
        store.toggleMode();

        first.reject(new TypeError('Failed to fetch'));
        await settle();

        expect(store.backendStatus()).toBe('checking');
        expect(store.backendConnectionError()).toBeNull();
      });

      it('ignores a success that arrives after leaving backend mode', async () => {
        const first = pendingHealth();
        backend.health.mockReturnValueOnce(first.promise);
        const store = createStore();
        store.toggleMode();
        store.toggleMode();

        first.resolve({ status: 'ok' });
        await settle();

        expect(store.backendStatus()).toBe('checking');
      });

      it('applies the reply of the latest check when polling started another', async () => {
        const first = pendingHealth();
        backend.health.mockReturnValueOnce(first.promise);
        const store = createStore();
        store.toggleMode();

        await jest.advanceTimersByTimeAsync(HEALTH_CHECK_INTERVAL_MS);

        expect(store.backendStatus()).toBe('connected');
        first.reject(new TypeError('Failed to fetch'));
        await settle();
        expect(store.backendStatus()).toBe('connected');
      });
    });
  });

  describe('verification', () => {
    const registration = registrationResponse('cred-1');
    const authentication = {
      id: 'cred-1',
    } as unknown as AuthenticationResponseJSON;

    beforeEach(() => {
      jest.spyOn(console, 'error').mockImplementation(() => undefined);
    });

    it('sets the registration success state with the username when the backend verifies', async () => {
      const store = createStore();

      const verified = await store.verifyRegistration(registration, 'bob');

      expect(verified).toBe(true);
      expect(backend.verifyRegistration).toHaveBeenCalledWith(registration);
      expect(store.verifiedRegistration()).toEqual({ username: 'bob' });
    });

    it('sets no registration success state when the backend rejects, and shows the reason', async () => {
      backend.verifyRegistration.mockResolvedValue({
        verified: false,
        error: 'Unknown, expired or already used challenge',
      });
      const store = createStore();

      const verified = await store.verifyRegistration(registration, 'bob');

      expect(verified).toBe(false);
      expect(store.verifiedRegistration()).toBeNull();
      expect(snackBar.open).toHaveBeenCalledWith(
        'Registration rejected by the backend: Unknown, expired or already used challenge',
        'Close',
        expect.objectContaining({ panelClass: ['error-snackbar'] })
      );
    });

    it('shows a plain message when the backend refuses a username that already has a passkey', async () => {
      backend.verifyRegistration.mockResolvedValue({
        verified: false,
        error:
          'This username already has a passkey. Sign in with it, or register under another username.',
      });
      const store = createStore();

      expect(await store.verifyRegistration(registration, 'bob')).toBe(false);

      expect(snackBar.open).toHaveBeenCalledWith(
        'That username already has a passkey on the backend. Sign in with it, or pick another username.',
        'Close',
        expect.objectContaining({ panelClass: ['error-snackbar'] })
      );
    });

    it('sets no registration success state when the call fails', async () => {
      backend.verifyRegistration.mockRejectedValue(
        new TypeError('Failed to fetch')
      );
      const store = createStore();

      const verified = await store.verifyRegistration(registration, 'bob');

      expect(verified).toBe(false);
      expect(store.verifiedRegistration()).toBeNull();
    });

    it('keeps a verified registration verified, and only logs, when onRegistered throws', async () => {
      const failure = new DOMException('quota', 'QuotaExceededError');
      const store = createStore();

      const verified = await store.verifyRegistration(
        registration,
        'bob',
        store.modeSession(),
        () => {
          throw failure;
        }
      );

      expect(verified).toBe(true);
      expect(store.verifiedRegistration()).toEqual({ username: 'bob' });
      expect(snackBar.open).not.toHaveBeenCalled();
      expect(console.error).toHaveBeenCalledWith(
        'Failed to save the registered credential:',
        failure
      );
    });

    it('clears an earlier registration success state when a later verify fails', async () => {
      const store = createStore();
      await store.verifyRegistration(registration, 'bob');
      backend.verifyRegistration.mockResolvedValue({ verified: false });

      await store.verifyRegistration(registration, 'bob');

      expect(store.verifiedRegistration()).toBeNull();
    });

    it('sets the authentication success state with the username the backend names', async () => {
      const store = createStore();

      const verified = await store.verifyAuthentication(authentication);

      expect(verified).toBe(true);
      expect(backend.verifyAuthentication).toHaveBeenCalledWith(authentication);
      expect(store.verifiedAuthentication()).toEqual({ username: 'alice' });
    });

    it('sets no authentication success state when the backend rejects, and shows the reason', async () => {
      backend.verifyAuthentication.mockResolvedValue({
        verified: false,
        error: 'Authentication could not be verified',
      });
      const store = createStore();

      const verified = await store.verifyAuthentication(authentication);

      expect(verified).toBe(false);
      expect(store.verifiedAuthentication()).toBeNull();
      expect(snackBar.open).toHaveBeenCalledWith(
        'Authentication rejected by the backend: Authentication could not be verified',
        'Close',
        expect.objectContaining({ panelClass: ['error-snackbar'] })
      );
    });

    it('explains an unknown credential: the passkey is on the authenticator, the backend has no record of it, and what to do', async () => {
      backend.verifyAuthentication.mockResolvedValue({
        verified: false,
        error: 'Unknown credential',
      });
      const store = createStore();

      expect(await store.verifyAuthentication(authentication)).toBe(false);

      expect(snackBar.open).toHaveBeenCalledWith(
        'Authentication rejected by the backend: Unknown credential. ' +
          'This passkey is on your authenticator, but this backend has no record of it. ' +
          'It may have been registered in Local simulation or on the Direct Options tab, refused at registration, or lost when the backend restarted (it keeps credentials in memory only). ' +
          "To get a passkey it knows, register in backend mode under a username that has no passkey there, and remove this one in your browser's or system's passkey manager if it is still offered.",
        'Close',
        expect.objectContaining({ panelClass: ['error-snackbar'] })
      );
    });

    it('sets no authentication success state when the call fails', async () => {
      backend.verifyAuthentication.mockRejectedValue(
        new TypeError('Failed to fetch')
      );
      const store = createStore();

      expect(await store.verifyAuthentication(authentication)).toBe(false);
      expect(store.verifiedAuthentication()).toBeNull();
    });

    describe('a reply that arrives after the mode switched', () => {
      type Reply<T> = {
        promise: Promise<T>;
        resolve: (value: T) => void;
        reject: (reason: unknown) => void;
      };
      function deferred<T>(): Reply<T> {
        let resolve!: (value: T) => void;
        let reject!: (reason: unknown) => void;
        const promise = new Promise<T>((res, rej) => {
          resolve = res;
          reject = rej;
        });
        return { promise, resolve, reject };
      }

      function backendStoreWithPending<T>(
        method: 'verifyRegistration' | 'verifyAuthentication'
      ): { store: DemoStore; reply: Reply<T> } {
        const reply = deferred<T>();
        backend[method].mockReturnValue(reply.promise);
        const store = createStore();
        store.toggleMode();
        return { store, reply };
      }

      it('sets no registration success state, shows no message and returns false', async () => {
        const { store, reply } = backendStoreWithPending('verifyRegistration');
        const pending = store.verifyRegistration(registration, 'bob');

        store.toggleMode();
        reply.resolve({ verified: true });

        expect(await pending).toBe(false);
        expect(store.verifiedRegistration()).toBeNull();
        expect(snackBar.open).not.toHaveBeenCalled();
      });

      it('shows no rejection for a rejected registration', async () => {
        const { store, reply } = backendStoreWithPending('verifyRegistration');
        const pending = store.verifyRegistration(registration, 'bob');

        store.toggleMode();
        reply.resolve({ verified: false, error: 'Nope' });

        expect(await pending).toBe(false);
        expect(snackBar.open).not.toHaveBeenCalled();
      });

      it('shows no error for a registration call that failed', async () => {
        const { store, reply } = backendStoreWithPending('verifyRegistration');
        const pending = store.verifyRegistration(registration, 'bob');

        store.toggleMode();
        reply.reject(new TypeError('Failed to fetch'));

        expect(await pending).toBe(false);
        expect(snackBar.open).not.toHaveBeenCalled();
      });

      it('sets no authentication success state, shows no message and returns false', async () => {
        const { store, reply } = backendStoreWithPending(
          'verifyAuthentication'
        );
        const pending = store.verifyAuthentication(authentication);

        store.toggleMode();
        reply.resolve({ verified: true, username: 'alice' });

        expect(await pending).toBe(false);
        expect(store.verifiedAuthentication()).toBeNull();
        expect(snackBar.open).not.toHaveBeenCalled();
      });

      it('shows no rejection for a rejected authentication', async () => {
        const { store, reply } = backendStoreWithPending(
          'verifyAuthentication'
        );
        const pending = store.verifyAuthentication(authentication);

        store.toggleMode();
        reply.resolve({ verified: false, error: 'Unknown credential' });

        expect(await pending).toBe(false);
        expect(snackBar.open).not.toHaveBeenCalled();
      });

      it('shows no error for an authentication call that failed', async () => {
        const { store, reply } = backendStoreWithPending(
          'verifyAuthentication'
        );
        const pending = store.verifyAuthentication(authentication);

        store.toggleMode();
        reply.reject(new TypeError('Failed to fetch'));

        expect(await pending).toBe(false);
        expect(snackBar.open).not.toHaveBeenCalled();
      });

      describe('after a double switch back to the mode it started in', () => {
        it.each([
          ['a registration success', 'verifyRegistration', { verified: true }],
          [
            'a registration rejection',
            'verifyRegistration',
            { verified: false, error: 'Nope' },
          ],
          [
            'an authentication success',
            'verifyAuthentication',
            { verified: true, username: 'alice' },
          ],
          [
            'an authentication rejection',
            'verifyAuthentication',
            { verified: false, error: 'Unknown credential' },
          ],
        ] as const)(
          'sets nothing and shows nothing for %s',
          async (_name, method, body) => {
            const { store, reply } = backendStoreWithPending(method);
            const pending =
              method === 'verifyRegistration'
                ? store.verifyRegistration(registration, 'bob')
                : store.verifyAuthentication(authentication);

            store.toggleMode();
            store.toggleMode();
            reply.resolve(body as never);

            expect(await pending).toBe(false);
            expect(store.verifiedRegistration()).toBeNull();
            expect(store.verifiedAuthentication()).toBeNull();
            expect(snackBar.open).not.toHaveBeenCalled();
          }
        );

        it('shows no error for a call that failed', async () => {
          const { store, reply } =
            backendStoreWithPending('verifyRegistration');
          const pending = store.verifyRegistration(registration, 'bob');

          store.toggleMode();
          store.toggleMode();
          reply.reject(new TypeError('Failed to fetch'));

          expect(await pending).toBe(false);
          expect(snackBar.open).not.toHaveBeenCalled();
        });
      });

      it.each([
        ['verified', { verified: true }, 1],
        ['rejected', { verified: false, error: 'Nope' }, 0],
      ])(
        'reports the registration to the caller only if the backend %s it',
        async (_name, body, calls) => {
          const { store, reply } =
            backendStoreWithPending('verifyRegistration');
          const onRegistered = jest.fn();
          const pending = store.verifyRegistration(
            registration,
            'bob',
            store.modeSession(),
            onRegistered
          );

          store.toggleMode();
          reply.resolve(body);
          await pending;

          expect(onRegistered).toHaveBeenCalledTimes(calls);
        }
      );

      it.each([
        ['registration', 'verifyRegistration'],
        ['authentication', 'verifyAuthentication'],
      ] as const)(
        'sends no %s request for a ceremony of an earlier mode session',
        async (_name, method) => {
          const store = createStore();
          store.toggleMode();
          const earlier = store.modeSession();
          store.toggleMode();
          store.toggleMode();

          const verified =
            method === 'verifyRegistration'
              ? await store.verifyRegistration(registration, 'bob', earlier)
              : await store.verifyAuthentication(authentication, earlier);

          expect(verified).toBe(false);
          expect(backend[method]).not.toHaveBeenCalled();
          expect(store.verifiedRegistration()).toBeNull();
          expect(store.verifiedAuthentication()).toBeNull();
        }
      );
    });
  });

  describe('signalling an unknown credential to the browser', () => {
    const registration = registrationResponse('cred-1');
    const authentication = {
      id: 'cred-1',
    } as unknown as AuthenticationResponseJSON;
    let signalUnknownCredential: jest.Mock;

    function setPublicKeyCredential(value: unknown): void {
      Object.defineProperty(globalThis, 'PublicKeyCredential', {
        value,
        configurable: true,
        writable: true,
      });
    }

    beforeEach(() => {
      jest.spyOn(console, 'error').mockImplementation(() => undefined);
      jest.spyOn(console, 'warn').mockImplementation(() => undefined);
      signalUnknownCredential = jest.fn().mockResolvedValue(undefined);
      setPublicKeyCredential({ signalUnknownCredential });
    });

    afterEach(() => {
      delete (globalThis as { PublicKeyCredential?: unknown })
        .PublicKeyCredential;
    });

    it('sends no signal for a rejection that arrives after the mode switched', async () => {
      let reply!: (value: { verified: boolean; error: string }) => void;
      backend.verifyRegistration.mockReturnValue(
        new Promise((resolve) => (reply = resolve))
      );
      backend.verifyAuthentication.mockReturnValue(
        Promise.resolve({ verified: false, error: 'Unknown credential' })
      );
      const store = createStore();
      store.toggleMode();
      const pendingRegistration = store.verifyRegistration(registration, 'bob');
      const pendingAuthentication = store.verifyAuthentication(authentication);

      store.toggleMode();
      reply({ verified: false, error: 'Nope' });
      await pendingRegistration;
      await pendingAuthentication;

      expect(signalUnknownCredential).not.toHaveBeenCalled();
    });

    it('sends no signal for a rejection that arrives after a double switch', async () => {
      let reply!: (value: { verified: boolean; error: string }) => void;
      backend.verifyAuthentication.mockReturnValue(
        new Promise((resolve) => (reply = resolve))
      );
      const store = createStore();
      store.toggleMode();
      const pending = store.verifyAuthentication(authentication);

      store.toggleMode();
      store.toggleMode();
      reply({ verified: false, error: 'Unknown credential' });
      await pending;

      expect(signalUnknownCredential).not.toHaveBeenCalled();
    });

    it('signals the credential of a registration the backend rejects, with the configured rp id', async () => {
      backend.verifyRegistration.mockResolvedValue({
        verified: false,
        error: 'Registration could not be verified',
      });
      const store = createStore();

      await store.verifyRegistration(registration, 'bob');
      await settle();

      expect(signalUnknownCredential).toHaveBeenCalledWith({
        rpId: 'rp.example.com',
        credentialId: 'cred-1',
      });
    });

    it('signals the credential of a sign-in the backend reports as unknown', async () => {
      backend.verifyAuthentication.mockResolvedValue({
        verified: false,
        error: 'Unknown credential',
      });
      const store = createStore();

      await store.verifyAuthentication(authentication);
      await settle();

      expect(signalUnknownCredential).toHaveBeenCalledWith({
        rpId: 'rp.example.com',
        credentialId: 'cred-1',
      });
    });

    it.each([
      ['a verified registration', () => undefined],
      [
        'a registration whose verify call fails, as the backend may have stored it',
        () =>
          backend.verifyRegistration.mockRejectedValue(
            new TypeError('Failed to fetch')
          ),
      ],
    ])('does not signal %s', async (_case, arrange) => {
      arrange();
      const store = createStore();

      await store.verifyRegistration(registration, 'bob');
      await settle();

      expect(signalUnknownCredential).not.toHaveBeenCalled();
    });

    it.each([
      ['a verified sign-in', { verified: true, username: 'alice' }],
      [
        'a sign-in rejected for another reason',
        { verified: false, error: 'Authentication could not be verified' },
      ],
    ])('does not signal %s', async (_case, reply) => {
      backend.verifyAuthentication.mockResolvedValue(reply);
      const store = createStore();

      await store.verifyAuthentication(authentication);
      await settle();

      expect(signalUnknownCredential).not.toHaveBeenCalled();
    });

    describe('by where the stored list says the credential was registered', () => {
      const entry = {
        id: 'cred-1',
        name: 'alice',
        displayName: 'Alice',
        createdAt: '2026-01-02T03:04:05.000Z',
      };

      function store(entries: object[]): void {
        localStorage.setItem(CREDENTIALS_KEY, JSON.stringify(entries));
      }

      async function signInUnknown(demoStore = createStore()): Promise<void> {
        backend.verifyAuthentication.mockResolvedValue({
          verified: false,
          error: 'Unknown credential',
        });
        await demoStore.verifyAuthentication(authentication);
        await settle();
      }

      function expectExplanation(): void {
        expect(snackBar.open).toHaveBeenCalledWith(
          expect.stringContaining(
            'This passkey is on your authenticator, but this backend has no record of it.'
          ),
          'Close',
          expect.anything()
        );
      }

      it.each([
        ['recorded as local', [{ ...entry, registeredIn: 'local' }]],
        ['stored before the demo recorded this', [entry]],
        [
          'recorded with a value the demo does not know',
          [{ ...entry, registeredIn: 'elsewhere' }],
        ],
        [
          'listed twice, once as local',
          [
            { ...entry, registeredIn: 'backend' },
            { ...entry, registeredIn: 'local' },
          ],
        ],
      ])(
        'explains but does not signal a credential %s',
        async (_case, entries) => {
          store(entries);

          await signInUnknown();

          expect(signalUnknownCredential).not.toHaveBeenCalled();
          expectExplanation();
        }
      );

      it.each([
        ['recorded as backend', [{ ...entry, registeredIn: 'backend' }]],
        [
          'not in the list, whatever the other entries say',
          [{ ...entry, id: 'other', registeredIn: 'local' }],
        ],
      ])('explains and signals a credential %s', async (_case, entries) => {
        store(entries);

        await signInUnknown();

        expect(signalUnknownCredential).toHaveBeenCalledWith({
          rpId: 'rp.example.com',
          credentialId: 'cred-1',
        });
        expectExplanation();
      });

      it('does not signal a local credential that another tab stored after this one loaded', async () => {
        const demoStore = createStore();
        store([{ ...entry, registeredIn: 'local' }]);

        await signInUnknown(demoStore);

        expect(signalUnknownCredential).not.toHaveBeenCalled();
      });

      it('does not signal a local credential that could not be written to local storage', async () => {
        const demoStore = createStore();
        jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
          throw new DOMException('quota', 'QuotaExceededError');
        });
        expect(() =>
          demoStore.saveCredential(registration, names, 'local')
        ).toThrow();

        await signInUnknown(demoStore);

        expect(signalUnknownCredential).not.toHaveBeenCalled();
      });

      it('holds for any caller of the store function', async () => {
        store([{ ...entry, registeredIn: 'local' }]);

        await createStore().signalUnknownCredential('cred-1');

        expect(signalUnknownCredential).not.toHaveBeenCalled();
      });
    });

    it.each([
      ['has no PublicKeyCredential', undefined],
      ['has no Signal API', {}],
    ])(
      'shows only the rejection when the browser %s',
      async (_case, publicKeyCredential) => {
        setPublicKeyCredential(publicKeyCredential);
        backend.verifyAuthentication.mockResolvedValue({
          verified: false,
          error: 'Unknown credential',
        });
        const store = createStore();

        expect(await store.verifyAuthentication(authentication)).toBe(false);
        await settle();

        expect(snackBar.open).toHaveBeenCalledTimes(1);
      }
    );

    it.each([
      ['rejects', () => Promise.reject(new TypeError('Invalid rpId'))],
      [
        'throws',
        () => {
          throw new TypeError('Invalid rpId');
        },
      ],
    ])(
      'shows only the rejection when the signal %s',
      async (_case, behaviour) => {
        signalUnknownCredential.mockImplementation(behaviour);
        backend.verifyRegistration.mockResolvedValue({
          verified: false,
          error: 'Registration could not be verified',
        });
        const store = createStore();

        expect(await store.verifyRegistration(registration, 'bob')).toBe(false);
        await settle();

        expect(signalUnknownCredential).toHaveBeenCalled();
        expect(snackBar.open).toHaveBeenCalledTimes(1);
        expect(snackBar.open).toHaveBeenCalledWith(
          'Registration rejected by the backend: Registration could not be verified',
          'Close',
          expect.anything()
        );
      }
    );
  });

  describe('server challenge', () => {
    function responseWithClientData(clientData: string) {
      return {
        response: {
          clientDataJSON: btoa(clientData)
            .replace(/\+/g, '-')
            .replace(/\//g, '_')
            .replace(/=+$/, ''),
        },
      } as RegistrationResponseJSON;
    }

    it('reads the challenge out of the client data', () => {
      const store = createStore();
      const response = responseWithClientData(
        JSON.stringify({ type: 'webauthn.create', challenge: 'c-h_a-l' })
      );

      expect(store.extractChallenge(response)).toBe('c-h_a-l');
    });

    it('gives null when the client data holds no challenge', () => {
      const response = responseWithClientData('{}');

      expect(createStore().extractChallenge(response)).toBeNull();
    });

    it('gives null when the client data is not JSON', () => {
      const response = responseWithClientData('not json');

      expect(createStore().extractChallenge(response)).toBeNull();
    });

    it('gives null when the client data is not base64url', () => {
      const response = {
        response: { clientDataJSON: '***' },
      } as RegistrationResponseJSON;

      expect(createStore().extractChallenge(response)).toBeNull();
    });
  });

  describe('local values', () => {
    it('makes a challenge of 32 random bytes as base64url', () => {
      const store = createStore();

      const challenge = store.createLocalChallenge();

      expect(challenge).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(store.createLocalChallenge()).not.toBe(challenge);
    });
  });

  describe('stored credentials', () => {
    it('starts empty', () => {
      expect(createStore().storedCredentials()).toEqual([]);
    });

    it('loads from local storage and revives the dates', () => {
      localStorage.setItem(
        CREDENTIALS_KEY,
        JSON.stringify([
          {
            id: 'cred-1',
            name: 'alice',
            displayName: 'Alice',
            createdAt: '2026-01-02T03:04:05.000Z',
            transports: ['usb'],
          },
        ])
      );

      const [credential] = createStore().storedCredentials();

      expect(credential).toEqual<StoredCredential>({
        id: 'cred-1',
        name: 'alice',
        displayName: 'Alice',
        createdAt: new Date('2026-01-02T03:04:05.000Z'),
        transports: ['usb'],
      });
    });

    it('starts empty when local storage holds invalid JSON', () => {
      jest.spyOn(console, 'error').mockImplementation(() => undefined);
      localStorage.setItem(CREDENTIALS_KEY, '{not json');

      expect(createStore().storedCredentials()).toEqual([]);
    });

    it('adds a credential under the names it is given and persists it', () => {
      const store = createStore();
      store.registrationForm.username = 'preset-form';
      store.registrationForm.displayName = 'Preset Form';

      store.saveCredential(
        registrationResponse('cred-2', ['nfc']),
        {
          name: 'bob',
          displayName: 'Bob B',
        },
        'backend'
      );

      expect(store.storedCredentials()).toHaveLength(1);
      expect(store.storedCredentials()[0]).toMatchObject({
        id: 'cred-2',
        name: 'bob',
        displayName: 'Bob B',
        transports: ['nfc'],
        registeredIn: 'backend',
      });
      const saved = JSON.parse(localStorage.getItem(CREDENTIALS_KEY) ?? '[]');
      expect(saved).toMatchObject([{ id: 'cred-2', registeredIn: 'backend' }]);
    });

    it('keeps earlier credentials when it adds one', () => {
      const store = createStore();

      store.saveCredential(registrationResponse('first'), names, 'local');
      store.saveCredential(registrationResponse('second'), names, 'local');

      expect(store.storedCredentials().map((c) => c.id)).toEqual([
        'first',
        'second',
      ]);
    });

    it('removes one credential and persists the rest', () => {
      const store = createStore();
      store.saveCredential(registrationResponse('first'), names, 'local');
      store.saveCredential(registrationResponse('second'), names, 'local');

      store.removeCredential('first');

      expect(store.storedCredentials().map((c) => c.id)).toEqual(['second']);
      const saved = JSON.parse(localStorage.getItem(CREDENTIALS_KEY) ?? '[]');
      expect(saved.map((c: StoredCredential) => c.id)).toEqual(['second']);
      expect(snackBar.open).toHaveBeenCalledWith(
        'Credential removed',
        'Close',
        {
          duration: 2000,
        }
      );
    });

    it('leaves the list as it is when it removes an unknown id', () => {
      const store = createStore();
      store.saveCredential(registrationResponse('first'), names, 'local');

      store.removeCredential('missing');

      expect(store.storedCredentials().map((c) => c.id)).toEqual(['first']);
    });

    it('clears every credential and the stored copy', () => {
      const store = createStore();
      store.saveCredential(registrationResponse('first'), names, 'local');
      store.saveCredential(registrationResponse('second'), names, 'local');

      store.clearAllCredentials();

      expect(store.storedCredentials()).toEqual([]);
      expect(localStorage.getItem(CREDENTIALS_KEY)).toBeNull();
      expect(snackBar.open).toHaveBeenCalledWith(
        'All credentials cleared',
        'Close',
        { duration: 2000 }
      );
    });
  });
});
