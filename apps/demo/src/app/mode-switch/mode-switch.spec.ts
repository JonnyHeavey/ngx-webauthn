import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatSnackBar } from '@angular/material/snack-bar';
import { WEBAUTHN_CONFIG, WebAuthnService } from 'ngx-webauthn';
import { of } from 'rxjs';
import { BackendClient } from '../state/backend-client';
import { DemoStore } from '../state/demo.store';
import { ModeSwitch } from './mode-switch';

async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
  fixture.detectChanges();
  await new Promise((resolve) => setTimeout(resolve, 0));
  fixture.detectChanges();
}

describe('ModeSwitch', () => {
  let backend: { health: jest.Mock };

  function render() {
    TestBed.configureTestingModule({
      providers: [
        {
          provide: WebAuthnService,
          useValue: { getSupport: () => of({ isSupported: true }) },
        },
        { provide: BackendClient, useValue: backend },
        {
          provide: MatSnackBar,
          useValue: { open: jest.fn(), dismiss: jest.fn() },
        },
        {
          provide: WEBAUTHN_CONFIG,
          useValue: { relyingParty: { name: 'Demo', id: 'localhost' } },
        },
      ],
    });
    const fixture = TestBed.createComponent(ModeSwitch);
    const element: HTMLElement = fixture.nativeElement;
    const button = (label: string) =>
      Array.from(element.querySelectorAll('button')).find((b) =>
        b.textContent?.includes(label)
      );
    return { fixture, element, button, store: TestBed.inject(DemoStore) };
  }

  beforeEach(() => {
    backend = { health: jest.fn().mockResolvedValue({ status: 'ok' }) };
  });

  it('names the mode without a backend "Local simulation" and says nothing is verified', async () => {
    const { fixture, element } = render();
    await settle(fixture);

    expect(element.querySelector('.local-badge')?.textContent).toContain(
      'Local simulation'
    );
    expect(element.textContent).toContain('nothing is verified');
    expect(element.textContent).not.toContain('Mock');
  });

  it('switches to backend mode from the backend button and back from the local one', async () => {
    const { fixture, button, store } = render();
    await settle(fixture);

    button('Backend mode')?.click();
    await settle(fixture);
    expect(store.isBackend()).toBe(true);

    button('Local simulation')?.click();
    await settle(fixture);
    expect(store.isBackend()).toBe(false);
  });

  it('marks the button of the active mode as pressed', async () => {
    const { fixture, button } = render();
    await settle(fixture);

    expect(button('Local simulation')?.getAttribute('aria-pressed')).toBe(
      'true'
    );
    expect(button('Backend mode')?.getAttribute('aria-pressed')).toBe('false');

    button('Backend mode')?.click();
    await settle(fixture);

    expect(button('Local simulation')?.getAttribute('aria-pressed')).toBe(
      'false'
    );
    expect(button('Backend mode')?.getAttribute('aria-pressed')).toBe('true');
  });

  it('keeps the mode when the button of the active mode is pressed', async () => {
    const { fixture, button, store } = render();
    await settle(fixture);

    button('Local simulation')?.click();
    await settle(fixture);

    expect(store.isBackend()).toBe(false);
  });

  it('shows the backend status and the reason when the backend does not answer', async () => {
    backend.health.mockRejectedValue(new TypeError('Failed to fetch'));
    const { fixture, element, button } = render();
    await settle(fixture);

    button('Backend mode')?.click();
    await settle(fixture);

    expect(element.textContent).toContain('Backend Disconnected');
    expect(element.textContent).toContain(
      'Cannot connect to backend. Is the server running?'
    );
  });

  it('shows a neutral checking state, not Disconnected, until the first health reply', async () => {
    backend.health.mockReturnValue(new Promise(() => undefined));
    const { fixture, element, button } = render();
    await settle(fixture);

    button('Backend mode')?.click();
    await settle(fixture);

    const indicator = element.querySelector('.backend-status-indicator');
    expect(indicator?.classList).toContain('checking');
    expect(indicator?.textContent).toContain('Checking backend');
    expect(indicator?.textContent).not.toContain('Backend Disconnected');
    expect(indicator?.textContent).not.toContain('Backend Connected');
  });

  it('shows the challenge the backend issued, read from the response', async () => {
    const { fixture, element, button, store } = render();
    await settle(fixture);
    button('Backend mode')?.click();

    store.serverChallenge.set('issued-challenge');
    await settle(fixture);

    expect(element.querySelector('.challenge-value')?.textContent).toContain(
      'issued-challenge'
    );
  });
});
