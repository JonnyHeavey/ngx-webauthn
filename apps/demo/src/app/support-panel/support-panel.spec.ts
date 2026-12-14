import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatSnackBar } from '@angular/material/snack-bar';
import {
  WEBAUTHN_CONFIG,
  WebAuthnService,
  WebAuthnSupport,
} from 'ngx-webauthn';
import { of } from 'rxjs';
import { BackendClient } from '../state/backend-client';
import { DemoStore } from '../state/demo.store';
import { SupportPanel } from './support-panel';

const allAvailable: WebAuthnSupport = {
  isSupported: true,
  isPlatformAuthenticatorAvailable: true,
  isConditionalMediationAvailable: true,
};

const noneAvailable: WebAuthnSupport = {
  isSupported: false,
  isPlatformAuthenticatorAvailable: false,
  isConditionalMediationAvailable: false,
};

async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
  fixture.detectChanges();
  await new Promise((resolve) => setTimeout(resolve, 0));
  fixture.detectChanges();
}

describe('SupportPanel', () => {
  async function render(support: WebAuthnSupport) {
    TestBed.configureTestingModule({
      providers: [
        {
          provide: WebAuthnService,
          useValue: { getSupport: () => of(support) },
        },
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
          useValue: { relyingParty: { name: 'Demo', id: 'localhost' } },
        },
      ],
    });
    const fixture = TestBed.createComponent(SupportPanel);
    TestBed.inject(DemoStore);
    await settle(fixture);
    const chips = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll('mat-chip')
    ).map((chip) => chip.textContent?.replace(/\s+/g, ' ').trim());
    return chips;
  }

  it('shows the three chips as available when the browser supports everything', async () => {
    const chips = await render(allAvailable);

    expect(chips).toEqual([
      expect.stringContaining('WebAuthn Supported'),
      expect.stringContaining('Platform Authenticator Available'),
      expect.stringContaining('Passkey Autofill Available'),
    ]);
  });

  it('shows the three chips as unavailable when the browser supports nothing', async () => {
    const chips = await render(noneAvailable);

    expect(chips).toEqual([
      expect.stringContaining('WebAuthn Not Supported'),
      expect.stringContaining('Platform Authenticator Not Available'),
      expect.stringContaining('Passkey Autofill Not Available'),
    ]);
  });
});
