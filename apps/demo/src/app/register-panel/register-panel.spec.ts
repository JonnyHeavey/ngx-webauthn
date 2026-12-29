import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatSnackBar } from '@angular/material/snack-bar';
import {
  RemoteEndpointError,
  WEBAUTHN_CONFIG,
  WebAuthnService,
} from 'ngx-webauthn';
import { of, Subject, throwError } from 'rxjs';
import { BackendClient } from '../state/backend-client';
import { DemoStore } from '../state/demo.store';
import { RegisterPanel } from './register-panel';

const response = {
  id: 'cred-1',
  rawId: 'cred-1',
  type: 'public-key',
  clientExtensionResults: {},
  response: {
    clientDataJSON: '',
    attestationObject: '',
    transports: ['internal'],
  },
} as RegistrationResponseJSON;

async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
  fixture.detectChanges();
  await new Promise((resolve) => setTimeout(resolve, 0));
  fixture.detectChanges();
}

describe('RegisterPanel', () => {
  let service: { registerRemote: jest.Mock; register: jest.Mock };
  let backend: { health: jest.Mock; verifyRegistration: jest.Mock };
  let snackBar: { open: jest.Mock; dismiss: jest.Mock };

  function render() {
    TestBed.configureTestingModule({
      providers: [
        {
          provide: WebAuthnService,
          useValue: {
            ...service,
            buildRegistrationOptions: jest.fn().mockReturnValue({}),
            getSupport: () => of({ isSupported: true }),
          },
        },
        { provide: BackendClient, useValue: backend },
        { provide: MatSnackBar, useValue: snackBar },
        {
          provide: WEBAUTHN_CONFIG,
          useValue: { relyingParty: { name: 'Demo', id: 'localhost' } },
        },
      ],
    });
    const fixture = TestBed.createComponent(RegisterPanel);
    fixture.detectChanges();
    const element: HTMLElement = fixture.nativeElement;
    const click = async () => {
      element.querySelector<HTMLButtonElement>('button')?.click();
      await settle(fixture);
    };
    return { fixture, element, click, store: TestBed.inject(DemoStore) };
  }

  const successShown = () =>
    snackBar.open.mock.calls.some(([, , config]) =>
      config?.panelClass?.includes('success-snackbar')
    );

  beforeEach(() => {
    localStorage.clear();
    service = {
      registerRemote: jest.fn().mockReturnValue(of(response)),
      register: jest.fn().mockReturnValue(of(response)),
    };
    backend = {
      health: jest.fn().mockResolvedValue({ status: 'ok' }),
      verifyRegistration: jest.fn().mockResolvedValue({ verified: true }),
    };
    snackBar = { open: jest.fn(), dismiss: jest.fn() };
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  it('in backend mode shows the verified title and saves the credential after the backend verifies', async () => {
    const { element, click, store } = render();
    store.toggleMode();
    store.registrationForm.username = 'bob';

    await click();

    expect(element.textContent).toContain(
      'Registration verified by the backend for bob'
    );
    expect(store.verifiedRegistration()).toEqual({ username: 'bob' });
    expect(store.storedCredentials()).toMatchObject([
      { id: 'cred-1', registeredIn: 'backend' },
    ]);
    expect(successShown()).toBe(true);
  });

  it('in backend mode shows the rejection, and no result, credential or success message, when the backend rejects', async () => {
    backend.verifyRegistration.mockResolvedValue({
      verified: false,
      error: 'Unknown, expired or already used challenge',
    });
    const { element, click, store } = render();
    store.toggleMode();

    await click();

    expect(element.querySelector('app-result-view')).toBeNull();
    expect(store.verifiedRegistration()).toBeNull();
    expect(store.storedCredentials()).toEqual([]);
    expect(successShown()).toBe(false);
    expect(snackBar.open).toHaveBeenCalledWith(
      'Registration rejected by the backend: Unknown, expired or already used challenge',
      'Close',
      expect.anything()
    );
  });

  it('in backend mode shows a plain message when the backend refuses options for a username that has a passkey', async () => {
    service.registerRemote.mockReturnValue(
      throwError(
        () =>
          new RemoteEndpointError('registration request failed', {
            url: 'http://localhost:3001/api/webauthn/register/options',
            method: 'POST',
            operation: 'registration',
            status: 409,
          })
      )
    );
    const { click, store } = render();
    store.toggleMode();

    await click();

    expect(snackBar.open).toHaveBeenCalledWith(
      'That username already has a passkey on the backend. Sign in with it, or pick another username.',
      'Close',
      expect.anything()
    );
    expect(backend.verifyRegistration).not.toHaveBeenCalled();
    expect(store.storedCredentials()).toEqual([]);
    expect(store.isRegistering()).toBe(false);
  });

  it('in backend mode shows the pending state on the button until the verification ends', async () => {
    const ceremony = new Subject<RegistrationResponseJSON>();
    service.registerRemote.mockReturnValue(ceremony);
    const { fixture, element, click, store } = render();
    store.toggleMode();

    await click();

    const button = element.querySelector('button');
    expect(button?.disabled).toBe(true);
    expect(button?.textContent).toContain('Registering...');

    ceremony.next(response);
    ceremony.complete();
    await settle(fixture);

    expect(element.querySelector('button')?.disabled).toBe(false);
    expect(element.querySelector('button')?.textContent).not.toContain(
      'Registering...'
    );
  });

  it('in local simulation names the result as not verified and sets no verified state', async () => {
    const { element, click, store } = render();

    await click();

    expect(element.textContent).toContain('local simulation, not verified');
    expect(element.textContent).not.toContain('verified by the backend');
    expect(store.verifiedRegistration()).toBeNull();
    expect(backend.verifyRegistration).not.toHaveBeenCalled();
    expect(service.registerRemote).not.toHaveBeenCalled();
    expect(store.storedCredentials()).toMatchObject([
      { id: 'cred-1', registeredIn: 'local' },
    ]);
  });

  it('in local simulation says that nothing verified the saved credential', async () => {
    const { click } = render();

    await click();

    expect(snackBar.open.mock.calls).toEqual([
      [
        'Credential created. Local simulation: nothing verified it.',
        'Close',
        { duration: 3000 },
      ],
    ]);
  });

  describe('a credential that cannot be saved', () => {
    const failure = new DOMException('quota', 'QuotaExceededError');

    beforeEach(() => {
      jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw failure;
      });
    });

    afterEach(() => jest.restoreAllMocks());

    it.each(['local', 'backend'] as const)(
      'in %s mode shows the result and that it was not saved, and leaves the button usable',
      async (mode) => {
        const { element, click, store } = render();
        if (mode === 'backend') {
          store.toggleMode();
        }

        await click();

        expect(snackBar.open.mock.calls).toEqual([
          [
            'Passkey created, but it could not be saved to the list, so it will not be listed after a reload.',
            'Close',
            { duration: 7000, panelClass: ['error-snackbar'] },
          ],
        ]);
        expect(console.error).toHaveBeenCalledWith(
          'Failed to save the registered credential:',
          failure
        );
        expect(store.lastRegistrationResult()).toEqual(response);
        expect(store.isRegistering()).toBe(false);
        expect(element.querySelector('button')?.disabled).toBe(false);
      }
    );

    it('in local simulation shows nothing after a mode switch, and clears the pending flag', async () => {
      const ceremony = new Subject<RegistrationResponseJSON>();
      service.register.mockReturnValue(ceremony);
      const { fixture, click, store } = render();
      await click();

      store.toggleMode();
      ceremony.next(response);
      ceremony.complete();
      await settle(fixture);

      expect(snackBar.open).not.toHaveBeenCalled();
      expect(store.isRegistering()).toBe(false);
    });
  });

  describe('a result that arrives after the mode switched', () => {
    it('shows no backend-verified result when the verification ends in local simulation', async () => {
      let verify!: (reply: { verified: boolean }) => void;
      backend.verifyRegistration.mockReturnValue(
        new Promise((resolve) => (verify = resolve))
      );
      const { fixture, element, click, store } = render();
      store.toggleMode();
      await click();

      store.toggleMode();
      verify({ verified: true });
      await settle(fixture);

      expect(store.lastRegistrationResult()).toBeNull();
      expect(store.verifiedRegistration()).toBeNull();
      expect(element.querySelector('app-result-view')).toBeNull();
      expect(element.textContent).not.toContain('verified by the backend');
      expect(successShown()).toBe(false);
      expect(store.storedCredentials().map((c) => c.id)).toEqual(['cred-1']);
    });

    it('shows no local result when the ceremony ends in backend mode', async () => {
      const ceremony = new Subject<RegistrationResponseJSON>();
      service.register.mockReturnValue(ceremony);
      const { fixture, element, click, store } = render();
      await click();

      store.toggleMode();
      ceremony.next(response);
      ceremony.complete();
      await settle(fixture);

      expect(store.lastRegistrationResult()).toBeNull();
      expect(element.querySelector('app-result-view')).toBeNull();
      expect(element.textContent).not.toContain('local simulation');
      expect(snackBar.open).not.toHaveBeenCalled();
      expect(store.isRegistering()).toBe(false);
    });
  });

  describe('a ceremony that outlives the mode it started in', () => {
    it('in backend mode, asks the backend to verify nothing and shows nothing when the options arrive after a switch to local', async () => {
      const ceremony = new Subject<RegistrationResponseJSON>();
      service.registerRemote.mockReturnValue(ceremony);
      const { fixture, element, click, store } = render();
      store.toggleMode();
      await click();

      store.toggleMode();
      ceremony.next(response);
      ceremony.complete();
      await settle(fixture);

      expect(backend.verifyRegistration).not.toHaveBeenCalled();
      expect(store.lastRegistrationResult()).toBeNull();
      expect(store.verifiedRegistration()).toBeNull();
      expect(store.serverChallenge()).toBeNull();
      expect(store.storedCredentials()).toEqual([]);
      expect(element.querySelector('app-result-view')).toBeNull();
      expect(snackBar.open).not.toHaveBeenCalled();
      expect(store.isRegistering()).toBe(false);
    });

    it.each([
      ['a success', { verified: true }, ['cred-1']],
      ['a rejection', { verified: false, error: 'Nope' }, []],
    ])(
      'in backend mode, shows nothing for %s that arrives after a switch to local and back',
      async (_name, reply, savedIds) => {
        let verify!: (reply: { verified: boolean; error?: string }) => void;
        backend.verifyRegistration.mockReturnValue(
          new Promise((resolve) => (verify = resolve))
        );
        const { fixture, element, click, store } = render();
        store.toggleMode();
        await click();

        store.toggleMode();
        store.toggleMode();
        verify(reply);
        await settle(fixture);

        expect(store.lastRegistrationResult()).toBeNull();
        expect(store.verifiedRegistration()).toBeNull();
        expect(store.storedCredentials().map((c) => c.id)).toEqual(savedIds);
        expect(element.querySelector('app-result-view')).toBeNull();
        expect(snackBar.open).not.toHaveBeenCalled();
        expect(store.isRegistering()).toBe(false);
      }
    );

    it('in backend mode, saves nothing and shows nothing when the verify call fails after a switch to local', async () => {
      let fail!: (reason: unknown) => void;
      backend.verifyRegistration.mockReturnValue(
        new Promise((_resolve, reject) => (fail = reject))
      );
      const { fixture, click, store } = render();
      store.toggleMode();
      await click();

      store.toggleMode();
      fail(new TypeError('Failed to fetch'));
      await settle(fixture);

      expect(store.storedCredentials()).toEqual([]);
      expect(snackBar.open).not.toHaveBeenCalled();
      expect(store.isRegistering()).toBe(false);
    });

    it('in backend mode, shows no error for a ceremony that fails after a switch to local', async () => {
      const ceremony = new Subject<RegistrationResponseJSON>();
      service.registerRemote.mockReturnValue(ceremony);
      const { fixture, click, store } = render();
      store.toggleMode();
      await click();

      store.toggleMode();
      ceremony.error(new Error('The server is gone'));
      await settle(fixture);

      expect(snackBar.open).not.toHaveBeenCalled();
      expect(store.isRegistering()).toBe(false);
    });

    it('in local simulation, shows no error for a ceremony that fails after a switch to backend', async () => {
      const ceremony = new Subject<RegistrationResponseJSON>();
      service.register.mockReturnValue(ceremony);
      const { fixture, click, store } = render();
      await click();

      store.toggleMode();
      ceremony.error(new Error('Broken'));
      await settle(fixture);

      expect(snackBar.open).not.toHaveBeenCalled();
      expect(store.isRegistering()).toBe(false);
    });

    it('in local simulation, still saves the credential but shows no result after a switch to backend and back', async () => {
      const ceremony = new Subject<RegistrationResponseJSON>();
      service.register.mockReturnValue(ceremony);
      const { fixture, click, store } = render();
      await click();

      store.toggleMode();
      store.toggleMode();
      ceremony.next(response);
      ceremony.complete();
      await settle(fixture);

      expect(store.storedCredentials().map((c) => c.id)).toEqual(['cred-1']);
      expect(store.lastRegistrationResult()).toBeNull();
      expect(snackBar.open).not.toHaveBeenCalled();
      expect(store.isRegistering()).toBe(false);
    });
  });

  describe('while a ceremony started in another panel is pending', () => {
    it.each([
      ['isAuthenticating'],
      ['isDirectRegistering'],
      ['isDirectAuthenticating'],
    ] as const)(
      'disables the register button while %s is set, and enables it when that ends',
      async (flag) => {
        const { fixture, element, store } = render();
        const button = () => element.querySelector('button');
        expect(button()?.disabled).toBe(false);

        store[flag].set(true);
        await settle(fixture);
        expect(button()?.disabled).toBe(true);

        store[flag].set(false);
        await settle(fixture);
        expect(button()?.disabled).toBe(false);
      }
    );
  });
});
