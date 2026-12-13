import * as api from './index';

describe('the public API', () => {
  it.each([
    'TimeoutError',
    'SecurityError',
    'NetworkError',
    'UserCancelledError',
  ])('exports nothing named %s', (name) => {
    expect(Object.keys(api)).not.toContain(name);
  });

  it('exports the renamed and added error classes and WebAuthnErrorType', () => {
    expect(Object.keys(api)).toEqual(
      expect.arrayContaining([
        'CeremonyNotAllowedError',
        'CeremonyAbortedError',
        'WebAuthnTimeoutError',
        'WebAuthnSecurityError',
        'WebAuthnErrorType',
      ])
    );
  });
});
