/**
 * @jest-environment-options {"url": "https://demo.example.com/"}
 */
import { TestBed } from '@angular/core/testing';
import { WEBAUTHN_CONFIG } from 'ngx-webauthn';
import { appConfig } from './app.config';

describe('appConfig on another host', () => {
  it("uses the page's host as the relying party id", () => {
    TestBed.configureTestingModule({ providers: appConfig.providers });

    expect(TestBed.inject(WEBAUTHN_CONFIG).relyingParty.id).toBe(
      'demo.example.com'
    );
  });
});
