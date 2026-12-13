import { TestBed } from '@angular/core/testing';
import { MatSnackBar } from '@angular/material/snack-bar';
import { WebAuthnService } from 'ngx-webauthn';
import { of } from 'rxjs';
import { BackendClient } from './backend-client';
import { DemoStore, StoredCredential } from './demo.store';

const CREDENTIALS_KEY = 'webauthn-demo-credentials';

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
  let backend: { health: jest.Mock; verifyRegistration: jest.Mock };
  let snackBar: { open: jest.Mock };

  function createStore(): DemoStore {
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
        { provide: BackendClient, useValue: backend },
        { provide: MatSnackBar, useValue: snackBar },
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
    };
    snackBar = { open: jest.fn() };
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  describe('mode switch', () => {
    it('starts in mock mode', () => {
      const store = createStore();

      expect(store.mode()).toBe('mock');
      expect(store.isRemote()).toBe(false);
    });

    it('toggles between mock and remote', () => {
      const store = createStore();

      store.toggleMode();
      expect(store.mode()).toBe('remote');
      expect(store.isRemote()).toBe(true);

      store.toggleMode();
      expect(store.mode()).toBe('mock');
    });

    it('checks the backend on entering remote mode, and not on leaving it', async () => {
      const store = createStore();
      await settle();
      backend.health.mockClear();

      store.toggleMode();
      expect(backend.health).toHaveBeenCalledTimes(1);

      store.toggleMode();
      expect(backend.health).toHaveBeenCalledTimes(1);
    });

    it('clears the server challenge on leaving remote mode', () => {
      const store = createStore();
      store.toggleMode();
      store.serverChallenge.set('abc');

      store.toggleMode();

      expect(store.serverChallenge()).toBeNull();
    });
  });

  describe('backend status', () => {
    it('is disconnected without an error before the first check answers', () => {
      const store = createStore();

      expect(store.backendConnected()).toBe(false);
      expect(store.backendConnectionError()).toBeNull();
    });

    it('becomes connected when the backend answers', async () => {
      const store = createStore();

      await settle();

      expect(store.backendConnected()).toBe(true);
      expect(store.backendConnectionError()).toBeNull();
    });

    it('becomes disconnected with the reason when the backend does not answer', async () => {
      backend.health.mockRejectedValue(new TypeError('Failed to fetch'));
      const store = createStore();

      await settle();

      expect(store.backendConnected()).toBe(false);
      expect(store.backendConnectionError()).toBe(
        'Cannot connect to backend. Is the server running?'
      );
    });

    it('recovers when a later check answers', async () => {
      backend.health.mockRejectedValueOnce(new TypeError('Failed to fetch'));
      const store = createStore();
      await settle();

      store.checkBackendConnection();
      await settle();

      expect(store.backendConnected()).toBe(true);
      expect(store.backendConnectionError()).toBeNull();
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

    it('adds a credential with the form names and persists it', () => {
      const store = createStore();
      store.registrationForm.username = 'bob';
      store.registrationForm.displayName = 'Bob B';

      store.saveCredential(registrationResponse('cred-2', ['nfc']));

      expect(store.storedCredentials()).toHaveLength(1);
      expect(store.storedCredentials()[0]).toMatchObject({
        id: 'cred-2',
        name: 'bob',
        displayName: 'Bob B',
        transports: ['nfc'],
      });
      const saved = JSON.parse(localStorage.getItem(CREDENTIALS_KEY) ?? '[]');
      expect(saved.map((c: StoredCredential) => c.id)).toEqual(['cred-2']);
    });

    it('keeps earlier credentials when it adds one', () => {
      const store = createStore();

      store.saveCredential(registrationResponse('first'));
      store.saveCredential(registrationResponse('second'));

      expect(store.storedCredentials().map((c) => c.id)).toEqual([
        'first',
        'second',
      ]);
    });

    it('removes one credential and persists the rest', () => {
      const store = createStore();
      store.saveCredential(registrationResponse('first'));
      store.saveCredential(registrationResponse('second'));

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
      store.saveCredential(registrationResponse('first'));

      store.removeCredential('missing');

      expect(store.storedCredentials().map((c) => c.id)).toEqual(['first']);
    });

    it('clears every credential and the stored copy', () => {
      const store = createStore();
      store.saveCredential(registrationResponse('first'));
      store.saveCredential(registrationResponse('second'));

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
