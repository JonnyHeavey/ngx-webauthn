import { TestBed } from '@angular/core/testing';
import {
  DEFAULT_WEBAUTHN_CONFIG,
  WEBAUTHN_CONFIG,
  createWebAuthnConfig,
} from '../model/service-config';
import { WebAuthnService } from '../services/webauthn.service';
import { provideWebAuthn } from './webauthn.providers';

describe('createWebAuthnConfig', () => {
  it('fills every default around the relying party', () => {
    const config = createWebAuthnConfig({ relyingParty: { name: 'Test App' } });

    expect(config).toEqual({
      relyingParty: { name: 'Test App' },
      ...DEFAULT_WEBAUTHN_CONFIG,
    });
  });

  it('lets a value you set win over the default', () => {
    const config = createWebAuthnConfig({
      relyingParty: { name: 'Test App', id: 'test.example.com' },
      defaultTimeout: 30000,
      defaultAttestation: 'direct',
    });

    expect(config.defaultTimeout).toBe(30000);
    expect(config.defaultAttestation).toBe('direct');
    expect(config.relyingParty).toEqual({
      name: 'Test App',
      id: 'test.example.com',
    });
    expect(config.defaultAlgorithms).toEqual(
      DEFAULT_WEBAUTHN_CONFIG.defaultAlgorithms
    );
  });

  it('takes the default for a field set to undefined', () => {
    const config = createWebAuthnConfig({
      relyingParty: { name: 'Test App' },
      defaultTimeout: undefined,
    });

    expect(config.defaultTimeout).toBe(60000);
  });
});

describe('provideWebAuthn', () => {
  it('provides the configuration with the defaults filled', () => {
    TestBed.configureTestingModule({
      providers: [provideWebAuthn({ relyingParty: { name: 'Test App' } })],
    });

    expect(TestBed.inject(WEBAUTHN_CONFIG)).toEqual({
      relyingParty: { name: 'Test App' },
      ...DEFAULT_WEBAUTHN_CONFIG,
    });
  });

  it('provides the values you override', () => {
    TestBed.configureTestingModule({
      providers: [
        provideWebAuthn({
          relyingParty: { name: 'Test App', id: 'test.example.com' },
          defaultTimeout: 45000,
          defaultAttestation: 'direct',
        }),
      ],
    });

    const config = TestBed.inject(WEBAUTHN_CONFIG);
    expect(config.defaultTimeout).toBe(45000);
    expect(config.defaultAttestation).toBe('direct');
    expect(config.relyingParty.id).toBe('test.example.com');
  });

  it('injects the service in an application with no HttpClient provider', () => {
    TestBed.configureTestingModule({
      providers: [provideWebAuthn({ relyingParty: { name: 'Test App' } })],
    });

    expect(TestBed.inject(WebAuthnService)).toBeInstanceOf(WebAuthnService);
  });
});
