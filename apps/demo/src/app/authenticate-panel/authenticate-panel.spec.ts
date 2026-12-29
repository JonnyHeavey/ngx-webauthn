import { HttpErrorResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatSnackBar } from '@angular/material/snack-bar';
import {
  CeremonyAbortedError,
  CeremonyNotAllowedError,
  RemoteEndpointError,
  UnsupportedOperationError,
  WEBAUTHN_CONFIG,
  WebAuthnService,
} from 'ngx-webauthn';
import { of, Subject, throwError } from 'rxjs';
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
  let snackBar: { open: jest.Mock; dismiss: jest.Mock };

  async function render(
    conditional = false,
    registeredIn?: 'local' | 'backend'
  ) {
    localStorage.setItem(
      'webauthn-demo-credentials',
      JSON.stringify([
        {
          id: 'cred-1',
          name: 'alice',
          displayName: 'Alice',
          createdAt: '2026-01-02T03:04:05.000Z',
          registeredIn,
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
        {
          provide: WEBAUTHN_CONFIG,
          useValue: { relyingParty: { name: 'Demo', id: 'localhost' } },
        },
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
    snackBar = { open: jest.fn(), dismiss: jest.fn() };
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

  describe("when the backend refuses the options for a card's credential", () => {
    let signalUnknownCredential: jest.Mock;

    function refusal(status: number, body: unknown): RemoteEndpointError {
      return new RemoteEndpointError(
        'authentication request failed',
        {
          url: 'http://localhost:3001/api/webauthn/authenticate/options',
          method: 'POST',
          operation: 'authentication',
          status,
        },
        new HttpErrorResponse({ status, error: body })
      );
    }

    const unknownId = () => refusal(404, { error: 'Unknown credentialId' });

    async function clickCard(registeredIn: 'local' | 'backend') {
      const view = await render(false, registeredIn);
      view.store.toggleMode();
      await settle(view.fixture);
      view.element
        .querySelector<HTMLButtonElement>('.credential-card button')
        ?.click();
      await settle(view.fixture);
      return view;
    }

    function expectExplanation(): void {
      expect(snackBar.open).toHaveBeenCalledTimes(1);
      expect(snackBar.open).toHaveBeenCalledWith(
        expect.stringMatching(
          /^Authentication rejected by the backend: Unknown credential\. This passkey is on your authenticator, but this backend has no record of it\./
        ),
        'Close',
        { duration: 15000, panelClass: ['error-snackbar'] }
      );
    }

    beforeEach(() => {
      signalUnknownCredential = jest.fn().mockResolvedValue(undefined);
      Object.defineProperty(globalThis, 'PublicKeyCredential', {
        value: { signalUnknownCredential },
        configurable: true,
      });
    });

    afterEach(() => {
      delete (globalThis as { PublicKeyCredential?: unknown })
        .PublicKeyCredential;
    });

    it('explains an unknown credential recorded as local, and does not signal it', async () => {
      service.authenticateRemote.mockReturnValue(throwError(unknownId));

      const { element } = await clickCard('local');

      expectExplanation();
      expect(signalUnknownCredential).not.toHaveBeenCalled();
      expect(element.textContent).not.toContain('Authenticating...');
    });

    it('explains an unknown credential recorded as backend, and signals it', async () => {
      service.authenticateRemote.mockReturnValue(throwError(unknownId));

      await clickCard('backend');

      expectExplanation();
      expect(signalUnknownCredential).toHaveBeenCalledWith({
        rpId: 'localhost',
        credentialId: 'cred-1',
      });
    });

    it.each([
      [
        'another error status',
        500,
        { error: 'Internal server error' },
        'Backend error: Remote endpoint error: authentication request failed (HTTP 500)',
      ],
      [
        'a 404 that does not name the credential as unknown',
        404,
        '<pre>Cannot POST /api/webauthn/authenticate/options</pre>',
        'Backend error: Remote endpoint error: authentication request failed (HTTP 404)',
      ],
    ])(
      'keeps the general message for %s, and signals nothing',
      async (_case, status, body, message) => {
        service.authenticateRemote.mockReturnValue(
          throwError(() => refusal(status, body))
        );

        await clickCard('backend');

        expect(snackBar.open).toHaveBeenCalledTimes(1);
        expect(snackBar.open).toHaveBeenCalledWith(
          message,
          'Close',
          expect.anything()
        );
        expect(signalUnknownCredential).not.toHaveBeenCalled();
      }
    );

    it('shows and signals nothing when the refusal arrives after the mode switched', async () => {
      const options = new Subject<AuthenticationResponseJSON>();
      service.authenticateRemote.mockReturnValue(options);
      const { fixture, store } = await clickCard('backend');

      store.toggleMode();
      options.error(unknownId());
      await settle(fixture);

      expect(snackBar.open).not.toHaveBeenCalled();
      expect(signalUnknownCredential).not.toHaveBeenCalled();
      expect(store.isAuthenticating()).toBe(false);
    });
  });

  it('in backend mode shows the rejection and no result or success message when the backend rejects', async () => {
    backend.verifyAuthentication.mockResolvedValue({
      verified: false,
      error: 'Authentication could not be verified',
    });
    const { element, click, store } = await render();
    store.toggleMode();

    await click();

    expect(element.querySelector('app-result-view')).toBeNull();
    expect(store.verifiedAuthentication()).toBeNull();
    expect(successShown()).toBe(false);
    expect(snackBar.open).toHaveBeenCalledWith(
      'Authentication rejected by the backend: Authentication could not be verified',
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
        {
          provide: WEBAUTHN_CONFIG,
          useValue: { relyingParty: { name: 'Demo', id: 'localhost' } },
        },
      ],
    });
    const fixture = TestBed.createComponent(AuthenticatePanel);
    await settle(fixture);

    expect(fixture.nativeElement.textContent).toContain(
      'No credentials available'
    );
  });

  describe('a result that arrives after the mode switched', () => {
    it('shows no backend-verified result when the verification ends in local simulation', async () => {
      let verify!: (reply: { verified: boolean; username: string }) => void;
      backend.verifyAuthentication.mockReturnValue(
        new Promise((resolve) => (verify = resolve))
      );
      const { fixture, element, click, store } = await render();
      store.toggleMode();
      await click();

      store.toggleMode();
      verify({ verified: true, username: 'alice' });
      await settle(fixture);

      expect(store.lastAuthenticationResult()).toBeNull();
      expect(store.verifiedAuthentication()).toBeNull();
      expect(element.querySelector('app-result-view')).toBeNull();
      expect(element.textContent).not.toContain('verified by the backend');
      expect(successShown()).toBe(false);
      expect(store.isAuthenticating()).toBe(false);
    });

    it('shows no backend-verified result for an autofill result still being verified', async () => {
      const request = new Subject<AuthenticationResponseJSON>();
      service.authenticateRemote.mockReturnValue(request);
      // Leaving backend mode starts a local request, which never answers here.
      service.authenticate.mockReturnValue(new Subject());
      let verify!: (reply: { verified: boolean; username: string }) => void;
      backend.verifyAuthentication.mockReturnValue(
        new Promise((resolve) => (verify = resolve))
      );
      const { fixture, element, store } = await render(true);
      store.toggleMode();
      await settle(fixture);
      element
        .querySelector<HTMLInputElement>('input[name="autofillUsername"]')
        ?.dispatchEvent(new FocusEvent('focus'));
      await settle(fixture);
      request.next(response);
      await settle(fixture);

      store.toggleMode();
      verify({ verified: true, username: 'alice' });
      await settle(fixture);

      expect(store.lastAuthenticationResult()).toBeNull();
      expect(store.verifiedAuthentication()).toBeNull();
      expect(element.textContent).not.toContain('verified by the backend');
      expect(successShown()).toBe(false);
    });

    it('shows no local result when the ceremony ends in backend mode', async () => {
      const ceremony = new Subject<AuthenticationResponseJSON>();
      service.authenticate.mockReturnValue(ceremony);
      const { fixture, element, click, store } = await render();
      await click();

      store.toggleMode();
      ceremony.next(response);
      ceremony.complete();
      await settle(fixture);

      expect(store.lastAuthenticationResult()).toBeNull();
      expect(element.querySelector('app-result-view')).toBeNull();
      expect(element.textContent).not.toContain('local simulation');
      expect(snackBar.open).not.toHaveBeenCalled();
      expect(store.isAuthenticating()).toBe(false);
    });
  });

  describe('a ceremony that outlives the mode it started in', () => {
    const triggers = [
      ['the button', 'Authenticate with Any'],
      ['a credential card', ''],
    ] as const;

    async function start(
      element: HTMLElement,
      fixture: ComponentFixture<unknown>,
      label: string
    ) {
      const button = label
        ? Array.from(element.querySelectorAll('button')).find((b) =>
            b.textContent?.includes(label)
          )
        : element.querySelector<HTMLButtonElement>('.credential-card button');
      button?.click();
      await settle(fixture);
    }

    function expectNothingShown(element: HTMLElement, store: DemoStore): void {
      expect(store.lastAuthenticationResult()).toBeNull();
      expect(store.verifiedAuthentication()).toBeNull();
      expect(store.serverChallenge()).toBeNull();
      expect(element.querySelector('app-result-view')).toBeNull();
      expect(snackBar.open).not.toHaveBeenCalled();
      expect(store.isAuthenticating()).toBe(false);
    }

    describe.each(triggers)('started from %s', (_name, label) => {
      it('in backend mode, asks the backend to verify nothing and shows nothing when the options arrive after a switch to local', async () => {
        const ceremony = new Subject<AuthenticationResponseJSON>();
        service.authenticateRemote.mockReturnValue(ceremony);
        const { fixture, element, store } = await render();
        store.toggleMode();
        await start(element, fixture, label);

        store.toggleMode();
        ceremony.next(response);
        ceremony.complete();
        await settle(fixture);

        expect(backend.verifyAuthentication).not.toHaveBeenCalled();
        expectNothingShown(element, store);
      });

      it.each([
        ['a success', { verified: true, username: 'alice' }],
        ['a rejection', { verified: false, error: 'Unknown credential' }],
      ])(
        'in backend mode, shows nothing for %s that arrives after a switch to local and back',
        async (_reply, body) => {
          let verify!: (reply: object) => void;
          backend.verifyAuthentication.mockReturnValue(
            new Promise((resolve) => (verify = resolve))
          );
          const { fixture, element, store } = await render();
          store.toggleMode();
          await start(element, fixture, label);

          store.toggleMode();
          store.toggleMode();
          verify(body);
          await settle(fixture);

          expectNothingShown(element, store);
        }
      );

      it('in backend mode, shows no error for a ceremony that fails after a switch to local', async () => {
        const ceremony = new Subject<AuthenticationResponseJSON>();
        service.authenticateRemote.mockReturnValue(ceremony);
        const { fixture, element, store } = await render();
        store.toggleMode();
        await start(element, fixture, label);

        store.toggleMode();
        ceremony.error(new Error('The server is gone'));
        await settle(fixture);

        expectNothingShown(element, store);
      });

      it('in local simulation, shows no result after a switch to backend and back', async () => {
        const ceremony = new Subject<AuthenticationResponseJSON>();
        service.authenticate.mockReturnValue(ceremony);
        const { fixture, element, store } = await render();
        await start(element, fixture, label);

        store.toggleMode();
        store.toggleMode();
        ceremony.next(response);
        ceremony.complete();
        await settle(fixture);

        expectNothingShown(element, store);
      });

      it('in local simulation, shows no error for a ceremony that fails after a switch to backend', async () => {
        const ceremony = new Subject<AuthenticationResponseJSON>();
        service.authenticate.mockReturnValue(ceremony);
        const { fixture, element, store } = await render();
        await start(element, fixture, label);

        store.toggleMode();
        ceremony.error(new Error('Broken'));
        await settle(fixture);

        expectNothingShown(element, store);
      });
    });
  });

  describe('passkey autofill', () => {
    let requests: Subject<AuthenticationResponseJSON>[];

    beforeEach(() => {
      requests = [];
      const track = () => {
        const request = new Subject<AuthenticationResponseJSON>();
        requests.push(request);
        return request;
      };
      service.authenticate.mockImplementation(track);
      service.authenticateRemote.mockImplementation(track);
    });

    const errorShown = () =>
      snackBar.open.mock.calls.some(([, , config]) =>
        config?.panelClass?.includes('error-snackbar')
      );

    const conditional = expect.objectContaining({ mediation: 'conditional' });

    /** Renders with autofill available, and focuses or blurs its field. */
    async function renderAutofill() {
      const rendered = await render(true);
      const field = () =>
        rendered.element.querySelector<HTMLInputElement>(
          'input[name="autofillUsername"]'
        );
      const dispatch = async (type: 'focus' | 'blur') => {
        field()?.dispatchEvent(new FocusEvent(type));
        await settle(rendered.fixture);
      };
      return {
        ...rendered,
        field,
        focus: () => dispatch('focus'),
        blur: () => dispatch('blur'),
      };
    }

    it('offers no field where the browser cannot fill one', async () => {
      const { element } = await render(false);

      expect(element.querySelector('input')).toBeNull();
      expect(service.authenticate).not.toHaveBeenCalled();
    });

    it('offers a field the browser can fill with passkeys, and starts no request when the page loads', async () => {
      const { field } = await renderAutofill();

      expect(field()?.getAttribute('autocomplete')).toBe('username webauthn');
      expect(service.authenticate).not.toHaveBeenCalled();
      expect(service.authenticateRemote).not.toHaveBeenCalled();
    });

    it('starts a conditional request when the field is focused', async () => {
      const { focus } = await renderAutofill();
      expect(service.authenticate).not.toHaveBeenCalled();

      await focus();

      expect(service.authenticate).toHaveBeenCalledTimes(1);
      expect(service.authenticate).toHaveBeenCalledWith(
        expect.anything(),
        conditional
      );
      expect(requests[0].observed).toBe(true);
    });

    it('keeps the request pending when the field loses focus, and starts no second one on the next focus', async () => {
      const { focus, blur } = await renderAutofill();
      await focus();

      await blur();
      expect(requests[0].observed).toBe(true);
      await focus();

      expect(requests).toHaveLength(1);
    });

    it('starts no request on a mode switch while the field is not focused', async () => {
      const { fixture, store } = await renderAutofill();

      store.toggleMode();
      await settle(fixture);

      expect(service.authenticateRemote).not.toHaveBeenCalled();
      expect(service.authenticate).not.toHaveBeenCalled();
    });

    it('cancels the request on a mode switch, and starts one in the new mode on the next focus', async () => {
      const { fixture, store, focus, blur } = await renderAutofill();
      await focus();
      await blur();

      store.toggleMode();
      await settle(fixture);
      expect(requests[0].observed).toBe(false);
      expect(service.authenticateRemote).not.toHaveBeenCalled();

      await focus();
      expect(service.authenticateRemote).toHaveBeenCalledTimes(1);
    });

    it('in local simulation shows the result as not verified, and starts again only on the next focus', async () => {
      const { fixture, element, store, focus, blur } = await renderAutofill();
      await focus();

      requests[0].next(response);
      requests[0].complete();
      await settle(fixture);

      expect(element.textContent).toContain('local simulation, not verified');
      expect(store.verifiedAuthentication()).toBeNull();
      expect(requests).toHaveLength(1);

      await blur();
      await focus();
      expect(requests).toHaveLength(2);
    });

    it('in backend mode asks the backend for options without a username, and shows success after it verifies', async () => {
      const { fixture, element, store, focus } = await renderAutofill();
      store.toggleMode();
      await settle(fixture);
      await focus();

      expect(service.authenticateRemote).toHaveBeenCalledWith(
        expect.not.objectContaining({ username: expect.anything() }),
        conditional
      );

      requests[0].next(response);
      requests[0].complete();
      await settle(fixture);

      expect(backend.verifyAuthentication).toHaveBeenCalledWith(response);
      expect(element.textContent).toContain(
        'Authentication verified by the backend for alice'
      );
      expect(successShown()).toBe(true);
    });

    it('in backend mode shows no success when the backend rejects the autofill result', async () => {
      backend.verifyAuthentication.mockResolvedValue({
        verified: false,
        error: 'Unknown credential',
      });
      const { fixture, element, store, focus } = await renderAutofill();
      store.toggleMode();
      await settle(fixture);
      await focus();

      requests[0].next(response);
      await settle(fixture);

      expect(element.querySelector('app-result-view')).toBeNull();
      expect(successShown()).toBe(false);
    });

    describe('a request that outlives the mode it started in', () => {
      async function startBackendRequest() {
        const rendered = await renderAutofill();
        rendered.store.toggleMode();
        await settle(rendered.fixture);
        await rendered.focus();
        return rendered;
      }

      it('asks the backend to verify nothing, and shows nothing, when the options arrive after a switch to local', async () => {
        const { fixture, element, store } = await startBackendRequest();

        store.toggleMode();
        requests[0].next(response);
        await settle(fixture);

        expect(backend.verifyAuthentication).not.toHaveBeenCalled();
        expect(store.lastAuthenticationResult()).toBeNull();
        expect(store.verifiedAuthentication()).toBeNull();
        expect(store.serverChallenge()).toBeNull();
        expect(element.querySelector('app-result-view')).toBeNull();
        expect(snackBar.open).not.toHaveBeenCalled();
      });

      it.each([
        ['a success', { verified: true, username: 'alice' }],
        ['a rejection', { verified: false, error: 'Unknown credential' }],
      ])(
        'shows nothing for %s that arrives after a switch to local and back',
        async (_reply, body) => {
          let verify!: (reply: object) => void;
          backend.verifyAuthentication.mockReturnValue(
            new Promise((resolve) => (verify = resolve))
          );
          const { fixture, element, store } = await startBackendRequest();
          requests[0].next(response);
          await settle(fixture);

          store.toggleMode();
          store.toggleMode();
          verify(body);
          await settle(fixture);

          expect(store.lastAuthenticationResult()).toBeNull();
          expect(store.verifiedAuthentication()).toBeNull();
          expect(element.querySelector('app-result-view')).toBeNull();
          expect(snackBar.open).not.toHaveBeenCalled();
        }
      );

      it('shows no failure under the field when the request fails after a switch to local', async () => {
        const { fixture, element, store } = await startBackendRequest();

        store.toggleMode();
        requests[0].error(new Error('The server is gone'));
        await settle(fixture);

        expect(element.textContent).not.toContain('Passkey autofill failed');
        expect(snackBar.open).not.toHaveBeenCalled();
      });
    });

    it('ignores the error of a request that another ceremony aborted', async () => {
      const { fixture, element, focus } = await renderAutofill();
      await focus();

      requests[0].error(new CeremonyAbortedError('aborted'));
      await settle(fixture);

      expect(errorShown()).toBe(false);
      expect(element.querySelector('mat-hint')).toBeNull();
    });

    it('ignores the error of a request that the user dismissed or that timed out', async () => {
      const { fixture, element, focus } = await renderAutofill();
      await focus();

      requests[0].error(new CeremonyNotAllowedError('dismissed or timed out'));
      await settle(fixture);

      expect(errorShown()).toBe(false);
      expect(element.querySelector('mat-hint')).toBeNull();
    });

    it('shows a request the browser does not support under the field, with no error message', async () => {
      const { fixture, element, focus } = await renderAutofill();
      await focus();

      requests[0].error(
        new UnsupportedOperationError('operation not supported')
      );
      await settle(fixture);

      expect(errorShown()).toBe(false);
      expect(element.querySelector('mat-hint')?.textContent).toContain(
        'Passkey autofill failed: Unsupported operation: operation not supported'
      );
    });

    it('in backend mode shows a failed options request under the field, with no error message', async () => {
      const { fixture, element, store, focus } = await renderAutofill();
      store.toggleMode();
      await settle(fixture);
      await focus();

      requests[0].error(
        new RemoteEndpointError('authentication request failed', {
          url: '/api/webauthn/authenticate/options',
          method: 'POST',
          operation: 'authentication',
        })
      );
      await settle(fixture);

      expect(errorShown()).toBe(false);
      expect(element.querySelector('mat-hint')?.textContent).toContain(
        'authentication request failed'
      );
    });

    it('clears the failure shown under the field when a new request starts', async () => {
      const { fixture, element, focus, blur } = await renderAutofill();
      await focus();
      requests[0].error(new Error('boom'));
      await settle(fixture);
      expect(element.querySelector('mat-hint')).not.toBeNull();

      await blur();
      await focus();

      expect(requests).toHaveLength(2);
      expect(element.querySelector('mat-hint')).toBeNull();
    });

    describe('a failure shown under the field', () => {
      /** A failed request in backend mode; the field has lost focus since. */
      async function renderFailed() {
        const rendered = await renderAutofill();
        rendered.store.toggleMode();
        await settle(rendered.fixture);
        await rendered.focus();
        requests[0].error(new Error('boom'));
        await settle(rendered.fixture);
        expect(
          rendered.element.querySelector('mat-hint')?.textContent
        ).toContain('Passkey autofill failed: boom');
        await rendered.blur();
        return rendered;
      }

      it('stays while nothing about the mode or the backend changes', async () => {
        const { element } = await renderFailed();

        expect(element.querySelector('mat-hint')?.textContent).toContain(
          'Passkey autofill failed: boom'
        );
      });

      it('gives way to the waiting hint when the backend health fails', async () => {
        const { fixture, element, store } = await renderFailed();

        backend.health.mockRejectedValue(new Error('down'));
        store.checkBackendConnection();
        await settle(fixture);

        expect(element.textContent).not.toContain('Passkey autofill failed');
        expect(element.querySelector('mat-hint')?.textContent).toContain(
          'Passkey autofill starts once the backend is connected.'
        );
      });

      it('is not shown again when the backend recovers', async () => {
        const { fixture, element, store } = await renderFailed();
        backend.health.mockRejectedValue(new Error('down'));
        store.checkBackendConnection();
        await settle(fixture);

        backend.health.mockResolvedValue({ status: 'ok' });
        store.checkBackendConnection();
        await settle(fixture);

        expect(element.textContent).not.toContain('Passkey autofill failed');
      });

      it('is gone in local simulation after a switch from backend mode', async () => {
        const { fixture, element, store } = await renderFailed();

        store.toggleMode();
        await settle(fixture);

        expect(element.textContent).not.toContain('Passkey autofill failed');
        expect(element.querySelector('mat-hint')).toBeNull();
      });
    });

    it('cancels the request while a ceremony runs, and starts a new one when it ends if the field still has focus', async () => {
      const { fixture, store, focus } = await renderAutofill();
      await focus();

      store.isAuthenticating.set(true);
      await settle(fixture);
      expect(requests[0].observed).toBe(false);
      expect(requests).toHaveLength(1);

      store.isAuthenticating.set(false);
      await settle(fixture);
      expect(requests).toHaveLength(2);
      expect(requests[1].observed).toBe(true);
    });

    it('after a ceremony, starts no new request until the field is focused again if it lost focus', async () => {
      const { fixture, store, focus, blur } = await renderAutofill();
      await focus();
      await blur();

      store.isAuthenticating.set(true);
      await settle(fixture);
      store.isAuthenticating.set(false);
      await settle(fixture);
      expect(requests).toHaveLength(1);

      await focus();
      expect(requests).toHaveLength(2);
      expect(requests[1].observed).toBe(true);
    });

    it('starts no request when the field is focused while a ceremony runs', async () => {
      const { fixture, store, focus } = await renderAutofill();
      store.isRegistering.set(true);
      await settle(fixture);

      await focus();

      expect(requests).toHaveLength(0);
    });

    describe('in backend mode while the backend is not confirmed healthy', () => {
      /** Switches to backend mode with a health check that never replies. */
      async function renderChecking() {
        backend.health.mockReturnValue(new Promise(() => undefined));
        const rendered = await renderAutofill();
        rendered.store.toggleMode();
        await settle(rendered.fixture);
        return rendered;
      }

      /** Switches to backend mode with the backend down. */
      async function renderDown() {
        backend.health.mockRejectedValue(new Error('down'));
        const rendered = await renderAutofill();
        rendered.store.toggleMode();
        await settle(rendered.fixture);
        return rendered;
      }

      it('starts no request, and asks the backend for nothing, when the field is focused while the status is checking', async () => {
        const { store, focus } = await renderChecking();
        expect(store.backendStatus()).toBe('checking');

        await focus();

        expect(service.authenticateRemote).not.toHaveBeenCalled();
      });

      it('starts no request, and asks the backend for nothing, when the field is focused while the backend is disconnected', async () => {
        const { store, focus } = await renderDown();
        expect(store.backendStatus()).toBe('disconnected');

        await focus();

        expect(service.authenticateRemote).not.toHaveBeenCalled();
        expect(backend.verifyAuthentication).not.toHaveBeenCalled();
      });

      it('starts the request once the backend is confirmed healthy while the field has focus', async () => {
        const { fixture, store, focus } = await renderDown();
        await focus();
        expect(service.authenticateRemote).not.toHaveBeenCalled();

        backend.health.mockResolvedValue({ status: 'ok' });
        store.checkBackendConnection();
        await settle(fixture);

        expect(service.authenticateRemote).toHaveBeenCalledTimes(1);
        expect(requests[0].observed).toBe(true);
      });

      it('cancels the pending request when the backend stops being confirmed healthy, and starts none while it is down', async () => {
        const { fixture, store, focus } = await renderAutofill();
        store.toggleMode();
        await settle(fixture);
        await focus();
        expect(requests[0].observed).toBe(true);

        backend.health.mockRejectedValue(new Error('down'));
        store.checkBackendConnection();
        await settle(fixture);

        expect(requests[0].observed).toBe(false);
        expect(requests).toHaveLength(1);
      });

      it('tells the visitor under the field that autofill waits for the backend', async () => {
        const { element, fixture, store } = await renderDown();
        expect(element.querySelector('mat-hint')?.textContent).toContain(
          'once the backend is connected'
        );

        backend.health.mockResolvedValue({ status: 'ok' });
        store.checkBackendConnection();
        await settle(fixture);

        expect(element.querySelector('mat-hint')).toBeNull();
      });

      it('leaves the error of the action the user took, with no autofill request or error after it', async () => {
        const { fixture, element, store, focus, click } = await renderDown();
        await focus();
        service.authenticateRemote.mockReturnValue(
          throwError(
            () =>
              new RemoteEndpointError('authentication request failed', {
                url: '/api/webauthn/authenticate/options',
                method: 'POST',
                operation: 'authentication',
              })
          )
        );

        await click();
        await settle(fixture);

        expect(service.authenticateRemote).toHaveBeenCalledTimes(1);
        expect(service.authenticateRemote.mock.calls[0][1]).toBeUndefined();
        const errors = snackBar.open.mock.calls.filter(([, , config]) =>
          config?.panelClass?.includes('error-snackbar')
        );
        expect(errors).toHaveLength(1);
        expect(errors[0][0]).toContain('authentication request failed');
        expect(snackBar.open.mock.calls.at(-1)).toBe(errors[0]);
        expect(element.textContent).not.toContain('Passkey autofill failed');
        expect(store.isAuthenticating()).toBe(false);
      });
    });

    it('cancels the request when the panel is destroyed', async () => {
      const { fixture, focus } = await renderAutofill();
      await focus();

      fixture.destroy();

      expect(requests[0].observed).toBe(false);
    });
  });

  describe('while a ceremony started in another panel is pending', () => {
    const authenticateButtons = (element: HTMLElement) =>
      Array.from(element.querySelectorAll('button')).filter((b) =>
        /Authenticate/.test(b.textContent ?? '')
      );

    it.each([
      ['isRegistering'],
      ['isDirectRegistering'],
      ['isDirectAuthenticating'],
    ] as const)(
      'disables the credential card button and the any-credential button while %s is set, and enables them when that ends',
      async (flag) => {
        const { fixture, element, store } = await render();
        expect(authenticateButtons(element)).toHaveLength(2);
        expect(authenticateButtons(element).map((b) => b.disabled)).toEqual([
          false,
          false,
        ]);

        store[flag].set(true);
        await settle(fixture);
        expect(authenticateButtons(element).map((b) => b.disabled)).toEqual([
          true,
          true,
        ]);

        store[flag].set(false);
        await settle(fixture);
        expect(authenticateButtons(element).map((b) => b.disabled)).toEqual([
          false,
          false,
        ]);
      }
    );

    it('disables nothing for a pending passkey-autofill request', async () => {
      const pending = new Subject<AuthenticationResponseJSON>();
      service.authenticate.mockReturnValue(pending);
      const { fixture, element } = await render(true);

      element
        .querySelector<HTMLInputElement>('input[name="autofillUsername"]')
        ?.dispatchEvent(new FocusEvent('focus'));
      await settle(fixture);

      expect(service.authenticate).toHaveBeenCalledTimes(1);
      expect(authenticateButtons(element).map((b) => b.disabled)).toEqual([
        false,
        false,
      ]);
    });
  });
});
