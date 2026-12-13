import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatSnackBar } from '@angular/material/snack-bar';
import {
  CeremonyAbortedError,
  CeremonyNotAllowedError,
  WebAuthnService,
} from 'ngx-webauthn';
import { of, Subject } from 'rxjs';
import { BackendClient } from '../state/backend-client';
import { DemoStore } from '../state/demo.store';
import { AuthenticatePanel } from './authenticate-panel';

const response = {
  id: 'cred-1',
  rawId: 'cred-1',
  type: 'public-key',
  clientExtensionResults: {},
  response: { clientDataJSON: '', authenticatorData: '', signature: '' },
} as AuthenticationResponseJSON;

async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
  fixture.detectChanges();
  await new Promise((resolve) => setTimeout(resolve, 0));
  fixture.detectChanges();
}

describe('AuthenticatePanel', () => {
  let service: { authenticateRemote: jest.Mock; authenticate: jest.Mock };
  let backend: { health: jest.Mock; verifyAuthentication: jest.Mock };
  let snackBar: { open: jest.Mock };

  async function render(conditional = false) {
    localStorage.setItem(
      'webauthn-demo-credentials',
      JSON.stringify([
        {
          id: 'cred-1',
          name: 'alice',
          displayName: 'Alice',
          createdAt: '2026-01-02T03:04:05.000Z',
        },
      ])
    );
    TestBed.configureTestingModule({
      providers: [
        {
          provide: WebAuthnService,
          useValue: {
            ...service,
            buildAuthenticationOptions: jest.fn().mockReturnValue({}),
            getSupport: () =>
              of({
                isSupported: true,
                isPlatformAuthenticatorAvailable: true,
                isConditionalMediationAvailable: conditional,
              }),
          },
        },
        { provide: BackendClient, useValue: backend },
        { provide: MatSnackBar, useValue: snackBar },
      ],
    });
    const fixture = TestBed.createComponent(AuthenticatePanel);
    const store = TestBed.inject(DemoStore);
    await settle(fixture);
    const element: HTMLElement = fixture.nativeElement;
    const click = async () => {
      Array.from(element.querySelectorAll('button'))
        .find((b) => b.textContent?.includes('Authenticate with Any'))
        ?.click();
      await settle(fixture);
    };
    return { fixture, element, click, store };
  }

  const successShown = () =>
    snackBar.open.mock.calls.some(([, , config]) =>
      config?.panelClass?.includes('success-snackbar')
    );

  beforeEach(() => {
    localStorage.clear();
    service = {
      authenticateRemote: jest.fn().mockReturnValue(of(response)),
      authenticate: jest.fn().mockReturnValue(of(response)),
    };
    backend = {
      health: jest.fn().mockResolvedValue({ status: 'ok' }),
      verifyAuthentication: jest
        .fn()
        .mockResolvedValue({ verified: true, username: 'alice' }),
    };
    snackBar = { open: jest.fn() };
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  it('in backend mode shows the verified title with the username the backend names', async () => {
    const { element, click, store } = await render();
    store.toggleMode();

    await click();

    expect(element.textContent).toContain(
      'Authentication verified by the backend for alice'
    );
    expect(store.verifiedAuthentication()).toEqual({ username: 'alice' });
    expect(successShown()).toBe(true);
  });

  it('in backend mode asks for the options of the credential on the card that was clicked', async () => {
    const { element, store, fixture } = await render();
    store.toggleMode();
    store.registrationForm.username = 'someone-else';
    await settle(fixture);

    const cardButton = element.querySelector<HTMLButtonElement>(
      '.credential-card button'
    );
    cardButton?.click();
    await settle(fixture);

    expect(service.authenticateRemote).toHaveBeenCalledTimes(1);
    expect(service.authenticateRemote.mock.calls[0][0]).toEqual(
      expect.objectContaining({ credentialId: 'cred-1' })
    );
  });

  it('in backend mode shows the rejection and no result or success message when the backend rejects', async () => {
    backend.verifyAuthentication.mockResolvedValue({
      verified: false,
      error: 'Unknown credential',
    });
    const { element, click, store } = await render();
    store.toggleMode();

    await click();

    expect(element.querySelector('app-result-view')).toBeNull();
    expect(store.verifiedAuthentication()).toBeNull();
    expect(successShown()).toBe(false);
    expect(snackBar.open).toHaveBeenCalledWith(
      'Authentication rejected by the backend: Unknown credential',
      'Close',
      expect.anything()
    );
  });

  it('in backend mode shows the pending state on the buttons until the verification ends', async () => {
    const ceremony = new Subject<AuthenticationResponseJSON>();
    service.authenticateRemote.mockReturnValue(ceremony);
    const { fixture, element, click, store } = await render();
    store.toggleMode();

    await click();

    expect(element.textContent).toContain('Authenticating...');
    expect(
      Array.from(element.querySelectorAll('button')).every((b) => b.disabled)
    ).toBe(true);

    ceremony.next(response);
    ceremony.complete();
    await settle(fixture);

    expect(element.textContent).not.toContain('Authenticating...');
  });

  it('in local simulation names the result as not verified and sets no verified state', async () => {
    const { element, click, store } = await render();

    await click();

    expect(element.textContent).toContain('local simulation, not verified');
    expect(element.textContent).not.toContain('verified by the backend');
    expect(store.verifiedAuthentication()).toBeNull();
    expect(backend.verifyAuthentication).not.toHaveBeenCalled();
  });

  it('shows "No credentials" when none are stored', async () => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        {
          provide: WebAuthnService,
          useValue: { getSupport: () => of({ isSupported: true }) },
        },
        { provide: BackendClient, useValue: backend },
        { provide: MatSnackBar, useValue: snackBar },
      ],
    });
    const fixture = TestBed.createComponent(AuthenticatePanel);
    await settle(fixture);

    expect(fixture.nativeElement.textContent).toContain(
      'No credentials available'
    );
  });

  describe('passkey autofill', () => {
    beforeEach(() => {
      // An autofill request that ends at once would start again at once
      service.authenticate.mockImplementation(() => new Subject());
      service.authenticateRemote.mockImplementation(() => new Subject());
    });

    const errorShown = () =>
      snackBar.open.mock.calls.some(([, , config]) =>
        config?.panelClass?.includes('error-snackbar')
      );

    it('offers no field where the browser cannot fill one', async () => {
      const { element } = await render(false);

      expect(element.querySelector('input')).toBeNull();
      expect(service.authenticate).not.toHaveBeenCalled();
    });

    it('offers a field the browser can fill with passkeys, and waits on a conditional request', async () => {
      const pending = new Subject<AuthenticationResponseJSON>();
      service.authenticate.mockReturnValue(pending);

      const { element } = await render(true);

      expect(element.querySelector('input')?.getAttribute('autocomplete')).toBe(
        'username webauthn'
      );
      expect(service.authenticate).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ mediation: 'conditional' })
      );
    });

    it('in local simulation shows the result as not verified, and does not ask again until another ceremony has run', async () => {
      const first = new Subject<AuthenticationResponseJSON>();
      service.authenticate.mockReturnValueOnce(first);
      const { fixture, element, store } = await render(true);

      first.next(response);
      first.complete();
      await settle(fixture);

      expect(element.textContent).toContain('local simulation, not verified');
      expect(store.verifiedAuthentication()).toBeNull();
      expect(service.authenticate).toHaveBeenCalledTimes(1);

      store.isAuthenticating.set(true);
      await settle(fixture);
      store.isAuthenticating.set(false);
      await settle(fixture);

      expect(service.authenticate).toHaveBeenCalledTimes(2);
    });

    it('in backend mode asks the backend for options without a username, and shows success after it verifies', async () => {
      const pending = new Subject<AuthenticationResponseJSON>();
      service.authenticateRemote.mockReturnValue(pending);
      const { fixture, element, store } = await render(true);
      store.toggleMode();
      await settle(fixture);

      expect(service.authenticateRemote).toHaveBeenCalledWith(
        expect.not.objectContaining({ username: expect.anything() }),
        expect.objectContaining({ mediation: 'conditional' })
      );

      pending.next(response);
      pending.complete();
      await settle(fixture);

      expect(backend.verifyAuthentication).toHaveBeenCalledWith(response);
      expect(element.textContent).toContain(
        'Authentication verified by the backend for alice'
      );
    });

    it('in backend mode shows no success when the backend rejects the autofill result', async () => {
      backend.verifyAuthentication.mockResolvedValue({
        verified: false,
        error: 'Unknown credential',
      });
      const pending = new Subject<AuthenticationResponseJSON>();
      service.authenticateRemote.mockReturnValue(pending);
      const { fixture, element, store } = await render(true);
      store.toggleMode();
      await settle(fixture);

      pending.next(response);
      await settle(fixture);

      expect(element.querySelector('app-result-view')).toBeNull();
      expect(successShown()).toBe(false);
    });

    it('ignores the error of a request that another ceremony aborted', async () => {
      const pending = new Subject<AuthenticationResponseJSON>();
      service.authenticate.mockReturnValue(pending);
      const { fixture } = await render(true);

      pending.error(new CeremonyAbortedError('aborted'));
      await settle(fixture);

      expect(errorShown()).toBe(false);
    });

    it('ignores the error of a request that the user dismissed or that timed out', async () => {
      const pending = new Subject<AuthenticationResponseJSON>();
      service.authenticate.mockReturnValue(pending);
      const { fixture } = await render(true);

      pending.error(new CeremonyNotAllowedError('dismissed or timed out'));
      await settle(fixture);

      expect(errorShown()).toBe(false);
    });

    it('shows any other error', async () => {
      const pending = new Subject<AuthenticationResponseJSON>();
      service.authenticate.mockReturnValue(pending);
      const { fixture } = await render(true);

      pending.error(new Error('boom'));
      await settle(fixture);

      expect(errorShown()).toBe(true);
    });

    it('cancels the request while a ceremony runs and starts a new one when it ends', async () => {
      const requests: Subject<AuthenticationResponseJSON>[] = [];
      service.authenticate.mockImplementation(() => {
        const request = new Subject<AuthenticationResponseJSON>();
        requests.push(request);
        return request;
      });
      const { fixture, store } = await render(true);
      expect(requests[0].observed).toBe(true);

      store.isAuthenticating.set(true);
      await settle(fixture);
      expect(requests[0].observed).toBe(false);
      expect(requests).toHaveLength(1);

      store.isAuthenticating.set(false);
      await settle(fixture);
      expect(requests).toHaveLength(2);
      expect(requests[1].observed).toBe(true);
    });

    it('cancels the request when the panel is destroyed', async () => {
      const pending = new Subject<AuthenticationResponseJSON>();
      service.authenticate.mockReturnValue(pending);
      const { fixture } = await render(true);

      fixture.destroy();

      expect(pending.observed).toBe(false);
    });
  });
});
