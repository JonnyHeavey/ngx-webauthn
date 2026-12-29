import { TestBed } from '@angular/core/testing';
import { WEBAUTHN_CONFIG } from 'ngx-webauthn';
import { appConfig } from './app.config';

describe('appConfig', () => {
  it("uses the page's host, localhost here, as the relying party id", () => {
    TestBed.configureTestingModule({ providers: appConfig.providers });

    expect(TestBed.inject(WEBAUTHN_CONFIG).relyingParty.id).toBe('localhost');
  });
});
