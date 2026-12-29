import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatSnackBar } from '@angular/material/snack-bar';
import { WEBAUTHN_CONFIG, WebAuthnService } from 'ngx-webauthn';
import { of } from 'rxjs';
import { App } from './app';
import { PAGE_URL } from './page-url';
import { BackendClient } from './state/backend-client';

async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
  fixture.detectChanges();
  await new Promise((resolve) => setTimeout(resolve, 0));
  fixture.detectChanges();
}

describe('App', () => {
  let service: Record<string, jest.Mock>;
  let backend: { health: jest.Mock };

  async function render(pageUrl: string): Promise<HTMLElement> {
    TestBed.configureTestingModule({
      providers: [
        { provide: PAGE_URL, useValue: pageUrl },
        { provide: WebAuthnService, useValue: service },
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
    const fixture = TestBed.createComponent(App);
    await settle(fixture);
    return fixture.nativeElement;
  }

  beforeEach(() => {
    service = {
      getSupport: jest.fn().mockReturnValue(
        of({
          isSupported: true,
          isPlatformAuthenticatorAvailable: true,
          isConditionalMediationAvailable: true,
        })
      ),
      register: jest.fn(),
      authenticate: jest.fn(),
      registerRemote: jest.fn(),
      authenticateRemote: jest.fn(),
    };
    backend = { health: jest.fn().mockResolvedValue({ status: 'ok' }) };
  });

  describe.each([
    ['http://127.0.0.1:4200/demo?a=1', 'http://localhost:4200/demo?a=1'],
    ['http://[::1]:4200/', 'http://localhost:4200/'],
  ])('opened at %s', (pageUrl, localhostUrl) => {
    it('tells the visitor to use localhost, with a link to the same page there', async () => {
      const element = await render(pageUrl);

      expect(element.textContent).toContain('Open this demo on localhost');
      expect(element.querySelector('a')?.getAttribute('href')).toBe(
        localhostUrl
      );
    });

    it('titles the notice with a top-level heading', async () => {
      const element = await render(pageUrl);

      expect(element.querySelector('h1')?.textContent?.trim()).toBe(
        'Open this demo on localhost'
      );
    });

    it('offers no ceremony and no mode, and starts no request', async () => {
      const element = await render(pageUrl);

      expect(element.querySelector('app-demo-shell')).toBeNull();
      expect(element.querySelectorAll('button, input')).toHaveLength(0);
      for (const call of [...Object.values(service), backend.health]) {
        expect(call).not.toHaveBeenCalled();
      }
    });
  });

  it.each([
    'http://localhost:4200/',
    'https://jonnyheavey.github.io/ngx-webauthn/',
    'http://192.168.1.20:4200/',
  ])('shows the demo, and no notice, at %s', async (pageUrl) => {
    const element = await render(pageUrl);

    expect(element.querySelector('app-demo-shell')).not.toBeNull();
    expect(element.textContent).toContain('Register Credential');
    expect(element.textContent).not.toContain('Open this demo on localhost');
  });
});
