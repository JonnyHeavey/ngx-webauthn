import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatSnackBar } from '@angular/material/snack-bar';
import { WEBAUTHN_CONFIG, WebAuthnService } from 'ngx-webauthn';
import { of, Subject } from 'rxjs';
import { BackendClient } from '../state/backend-client';
import { DemoStore } from '../state/demo.store';
import { DirectOptions } from './direct-options';

const response = {
  id: 'new-cred',
  rawId: 'new-cred',
  type: 'public-key',
  clientExtensionResults: {},
  response: { clientDataJSON: '', attestationObject: '', transports: [] },
} as RegistrationResponseJSON;

function base64Url(text: string): string {
  return btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
  fixture.detectChanges();
  await new Promise((resolve) => setTimeout(resolve, 0));
  fixture.detectChanges();
}

describe('DirectOptions', () => {
  let service: { register: jest.Mock; authenticate: jest.Mock };

  function render() {
    TestBed.configureTestingModule({
      providers: [
        { provide: WebAuthnService, useValue: service },
        {
          provide: BackendClient,
          useValue: { health: jest.fn().mockResolvedValue({ status: 'ok' }) },
        },
        {
          provide: MatSnackBar,
          useValue: { open: jest.fn(), dismiss: jest.fn() },
        },
        {
          provide: WEBAUTHN_CONFIG,
          useValue: {
            relyingParty: { name: 'Configured RP', id: 'rp.example.com' },
          },
        },
      ],
    });
    const store = TestBed.inject(DemoStore);
    const fixture = TestBed.createComponent(DirectOptions);
    return { fixture, store };
  }

  function press(fixture: ComponentFixture<unknown>, label: string): void {
    const button = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll('button')
    ).find((b) => b.textContent?.includes(label));
    button?.click();
  }

  beforeEach(() => {
    localStorage.clear();
    service = {
      register: jest.fn().mockReturnValue(of(response)),
      authenticate: jest.fn().mockReturnValue(of({})),
    };
    // The store reads support through the service
    (service as Record<string, unknown>)['getSupport'] = () =>
      of({ isSupported: true });
  });

  afterEach(() => jest.restoreAllMocks());

  it('registers with the configured relying party and a random user handle that is not the username', async () => {
    const { fixture } = render();
    await settle(fixture);

    press(fixture, 'Register with Direct Options');

    const options = service.register.mock
      .calls[0][0] as PublicKeyCredentialCreationOptionsJSON;
    expect(options.rp).toEqual({ name: 'Configured RP', id: 'rp.example.com' });
    expect(options.user.name).toBe('direct-user');
    expect(options.user.id).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(options.user.id).not.toBe(base64Url('direct-user'));
    expect(options.challenge).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it('gives each registration a new user handle', async () => {
    const { fixture } = render();
    await settle(fixture);

    press(fixture, 'Register with Direct Options');
    press(fixture, 'Register with Direct Options');

    const [first, second] = service.register.mock.calls.map(
      ([options]) => (options as PublicKeyCredentialCreationOptionsJSON).user.id
    );
    expect(first).not.toBe(second);
  });

  it('passes the stored base64url credential ids as they are, to allow, and to exclude for the same user', async () => {
    const { fixture, store } = render();
    store.saveCredential(
      { ...response, id: 'AbC-_9' },
      { name: 'direct-user', displayName: 'Direct User' },
      'local'
    );
    await settle(fixture);

    press(fixture, 'Authenticate with Direct Options');
    press(fixture, 'Register with Direct Options');

    const registration = service.register.mock
      .calls[0][0] as PublicKeyCredentialCreationOptionsJSON;
    const authentication = service.authenticate.mock
      .calls[0][0] as PublicKeyCredentialRequestOptionsJSON;
    expect(registration.excludeCredentials?.map((c) => c.id)).toEqual([
      'AbC-_9',
    ]);
    expect(authentication.allowCredentials?.map((c) => c.id)).toEqual([
      'AbC-_9',
    ]);
    expect(authentication.rpId).toBe('rp.example.com');
  });

  it('excludes only the credentials stored under the username being registered', async () => {
    const { fixture, store } = render();
    store.saveCredential(
      { ...response, id: 'other-user-cred' },
      { name: 'demo-user', displayName: 'Demo User' },
      'local'
    );
    store.saveCredential(
      { ...response, id: 'same-user-cred' },
      { name: 'direct-user', displayName: 'Direct User' },
      'local'
    );
    await settle(fixture);

    press(fixture, 'Register with Direct Options');

    const registration = service.register.mock
      .calls[0][0] as PublicKeyCredentialCreationOptionsJSON;
    expect(registration.excludeCredentials?.map((c) => c.id)).toEqual([
      'same-user-cred',
    ]);
  });

  it('sends an empty exclude list when only other users hold credentials', async () => {
    const { fixture, store } = render();
    store.saveCredential(
      { ...response, id: 'other-user-cred' },
      { name: 'demo-user', displayName: 'Demo User' },
      'local'
    );
    await settle(fixture);

    press(fixture, 'Register with Direct Options');

    const registration = service.register.mock
      .calls[0][0] as PublicKeyCredentialCreationOptionsJSON;
    expect(registration.excludeCredentials).toEqual([]);
  });

  it('saves the credential under the names of this form, not the preset form', async () => {
    const { fixture, store } = render();
    store.registrationForm.username = 'preset-name';
    store.registrationForm.displayName = 'Preset Name';
    await settle(fixture);

    press(fixture, 'Register with Direct Options');

    expect(store.storedCredentials()).toMatchObject([
      { id: 'new-cred', name: 'direct-user', displayName: 'Direct User' },
    ]);
  });

  it('records its credential as local, in backend mode too', async () => {
    const { fixture, store } = render();
    store.toggleMode();
    await settle(fixture);

    press(fixture, 'Register with Direct Options');

    expect(store.storedCredentials()).toMatchObject([
      { id: 'new-cred', registeredIn: 'local' },
    ]);
  });

  it('clears an earlier verified state when it shows a result nothing verified', async () => {
    const { fixture, store } = render();
    store.verifiedRegistration.set({ username: 'earlier' });
    store.verifiedAuthentication.set({ username: 'earlier' });
    await settle(fixture);

    press(fixture, 'Register with Direct Options');
    await settle(fixture);
    press(fixture, 'Authenticate with Direct Options');

    expect(store.verifiedRegistration()).toBeNull();
    expect(store.verifiedAuthentication()).toBeNull();
  });

  it('says that nothing verified the saved credential', async () => {
    const { fixture } = render();
    await settle(fixture);

    press(fixture, 'Register with Direct Options');

    expect(jest.mocked(TestBed.inject(MatSnackBar).open).mock.calls).toEqual([
      [
        'Credential created. Local simulation: nothing verified it.',
        'Close',
        { duration: 3000 },
      ],
    ]);
  });

  it('says that a credential could not be saved, and leaves the buttons usable', async () => {
    const failure = new DOMException('quota', 'QuotaExceededError');
    jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw failure;
    });
    const consoleError = jest
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    const { fixture, store } = render();
    await settle(fixture);

    press(fixture, 'Register with Direct Options');
    await settle(fixture);

    expect(jest.mocked(TestBed.inject(MatSnackBar).open).mock.calls).toEqual([
      [
        'Passkey created, but it could not be saved to the list, so it will not be listed after a reload.',
        'Close',
        { duration: 7000, panelClass: ['error-snackbar'] },
      ],
    ]);
    expect(consoleError).toHaveBeenCalledWith(
      'Failed to save the registered credential:',
      failure
    );
    expect(store.lastRegistrationResult()).toEqual(response);
    expect(store.isDirectRegistering()).toBe(false);
    const buttons = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll('button')
    );
    expect(buttons.filter((button) => button.disabled)).toEqual([]);
  });

  describe('a ceremony that outlives the mode it started in', () => {
    it('saves the credential the browser created but shows no result or message after a mode switch', async () => {
      const ceremony = new Subject<RegistrationResponseJSON>();
      service.register.mockReturnValue(ceremony);
      const { fixture, store } = render();
      const showMessage = jest.spyOn(store, 'showMessage');
      await settle(fixture);
      press(fixture, 'Register with Direct Options');

      store.toggleMode();
      ceremony.next(response);
      ceremony.complete();
      await settle(fixture);

      expect(store.storedCredentials().map((c) => c.id)).toEqual(['new-cred']);
      expect(store.lastRegistrationResult()).toBeNull();
      expect(showMessage).not.toHaveBeenCalled();
      expect(store.isDirectRegistering()).toBe(false);
    });

    it('shows no result or message for an assertion that arrives after a mode switch', async () => {
      const ceremony = new Subject<AuthenticationResponseJSON>();
      service.authenticate.mockReturnValue(ceremony);
      const { fixture, store } = render();
      const showMessage = jest.spyOn(store, 'showMessage');
      await settle(fixture);
      press(fixture, 'Authenticate with Direct Options');

      store.toggleMode();
      ceremony.next({} as AuthenticationResponseJSON);
      ceremony.complete();
      await settle(fixture);

      expect(store.lastAuthenticationResult()).toBeNull();
      expect(showMessage).not.toHaveBeenCalled();
      expect(store.isDirectAuthenticating()).toBe(false);
    });

    it.each([
      ['register', 'Register with Direct Options'],
      ['authenticate', 'Authenticate with Direct Options'],
    ] as const)(
      'shows no error for a %s ceremony that fails after a mode switch',
      async (method, label) => {
        const ceremony = new Subject<never>();
        service[method].mockReturnValue(ceremony);
        const { fixture, store } = render();
        const handleError = jest.spyOn(store, 'handleError');
        await settle(fixture);
        press(fixture, label);

        store.toggleMode();
        ceremony.error(new Error('Broken'));
        await settle(fixture);

        expect(handleError).not.toHaveBeenCalled();
        expect(store.ceremonyPending()).toBe(false);
      }
    );
  });

  describe('while a ceremony started in another panel is pending', () => {
    const buttons = (fixture: ComponentFixture<unknown>) =>
      Array.from(
        (fixture.nativeElement as HTMLElement).querySelectorAll('button')
      ).filter((b) => /Direct Options/.test(b.textContent ?? ''));

    it.each([['isRegistering'], ['isAuthenticating']] as const)(
      'disables both buttons while %s is set, and enables them when that ends',
      async (flag) => {
        const { fixture, store } = render();
        store.storedCredentials.set([
          {
            id: 'cred-1',
            name: 'alice',
            displayName: 'Alice',
            createdAt: new Date(),
          },
        ]);
        await settle(fixture);
        expect(buttons(fixture)).toHaveLength(2);
        expect(buttons(fixture).map((b) => b.disabled)).toEqual([false, false]);

        store[flag].set(true);
        await settle(fixture);
        expect(buttons(fixture).map((b) => b.disabled)).toEqual([true, true]);

        store[flag].set(false);
        await settle(fixture);
        expect(buttons(fixture).map((b) => b.disabled)).toEqual([false, false]);
      }
    );
  });
});
