import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatSnackBar } from '@angular/material/snack-bar';
import { WebAuthnService } from 'ngx-webauthn';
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

  async function render() {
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
            getSupport: () => of({ isSupported: true }),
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
});
