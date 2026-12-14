import { loadConfig } from './config';

describe('config', () => {
  it('defaults to the local demo', () => {
    expect(loadConfig({})).toEqual({
      host: 'localhost',
      port: 3001,
      rpName: 'WebAuthn Demo',
      rpID: 'localhost',
      origin: 'http://localhost:4200',
      corsOrigins: ['http://localhost:4200'],
      challengeTtlMs: 300000,
    });
  });

  it('reads every setting from the environment', () => {
    expect(
      loadConfig({
        HOST: '0.0.0.0',
        PORT: '8080',
        RP_NAME: 'Example',
        RP_ID: 'example.com',
        ORIGIN: 'https://example.com',
        CORS_ORIGINS: 'https://a.example, https://b.example',
        CHALLENGE_TTL_MS: '1000',
      })
    ).toEqual({
      host: '0.0.0.0',
      port: 8080,
      rpName: 'Example',
      rpID: 'example.com',
      origin: 'https://example.com',
      corsOrigins: ['https://a.example', 'https://b.example'],
      challengeTtlMs: 1000,
    });
  });

  it.each(['abc', '0', '-1', '1.5'])('rejects PORT=%s', (port) => {
    expect(() => loadConfig({ PORT: port })).toThrow('PORT');
  });
});
