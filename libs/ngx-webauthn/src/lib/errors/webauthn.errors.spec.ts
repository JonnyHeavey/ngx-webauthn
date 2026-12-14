import {
  AuthenticatorError,
  CeremonyAbortedError,
  CeremonyAlreadyPendingError,
  CeremonyNotAllowedError,
  InvalidOptionsError,
  InvalidRemoteOptionsError,
  RemoteEndpointError,
  UnsupportedOperationError,
  WebAuthnError,
  WebAuthnErrorType,
  WebAuthnSecurityError,
  WebAuthnTimeoutError,
  toWebAuthnError,
  type CeremonyKind,
} from './webauthn.errors';

type ErrorClass = abstract new (...args: never[]) => WebAuthnError;

describe('toWebAuthnError', () => {
  const kinds: CeremonyKind[] = ['create', 'get'];

  describe.each(kinds)('for %s', (kind) => {
    it.each<[string, ErrorClass, WebAuthnErrorType]>([
      [
        'NotAllowedError',
        CeremonyNotAllowedError,
        WebAuthnErrorType.NOT_ALLOWED,
      ],
      ['AbortError', CeremonyAbortedError, WebAuthnErrorType.ABORTED],
      [
        'OperationError',
        CeremonyAlreadyPendingError,
        WebAuthnErrorType.ALREADY_PENDING,
      ],
      [
        'InvalidStateError',
        AuthenticatorError,
        WebAuthnErrorType.AUTHENTICATOR_ERROR,
      ],
      [
        'NotSupportedError',
        UnsupportedOperationError,
        WebAuthnErrorType.UNSUPPORTED_OPERATION,
      ],
      [
        'SecurityError',
        WebAuthnSecurityError,
        WebAuthnErrorType.SECURITY_ERROR,
      ],
      ['TimeoutError', WebAuthnTimeoutError, WebAuthnErrorType.TIMEOUT_ERROR],
      ['EncodingError', InvalidOptionsError, WebAuthnErrorType.INVALID_OPTIONS],
    ])('maps the DOM error %s', (name, errorClass, type) => {
      const thrown = new DOMException('from the browser', name);

      const result = toWebAuthnError(thrown, kind);

      expect(result).toBeInstanceOf(errorClass);
      expect(result.type).toBe(type);
      expect(result.cause).toBe(thrown);
    });

    it('gives an unknown DOM error name the type UNKNOWN', () => {
      const thrown = new DOMException('odd', 'ConstraintError');

      const result = toWebAuthnError(thrown, kind);

      expect(result).toBeInstanceOf(WebAuthnError);
      expect(result.type).toBe(WebAuthnErrorType.UNKNOWN);
      expect(result.message).toBe('Unknown WebAuthn error: odd');
      expect(result.cause).toBe(thrown);
    });

    it('gives an Error that is not a DOMException the type UNKNOWN', () => {
      const thrown = new TypeError('boom');

      const result = toWebAuthnError(thrown, kind);

      expect(result.type).toBe(WebAuthnErrorType.UNKNOWN);
      expect(result.message).toBe('Unexpected error: boom');
      expect(result.cause).toBe(thrown);
    });

    it.each([
      ['a string', 'boom'],
      ['null', null],
      ['undefined', undefined],
    ])('gives %s the type UNKNOWN and keeps it as the cause', (_, thrown) => {
      const result = toWebAuthnError(thrown, kind);

      expect(result.type).toBe(WebAuthnErrorType.UNKNOWN);
      expect(result.message).toBe('Unexpected error: unknown error occurred');
      expect(result.cause).toBe(thrown);
    });

    it('returns a WebAuthnError unchanged', () => {
      const thrown = new AuthenticatorError('no credential returned');

      expect(toWebAuthnError(thrown, kind)).toBe(thrown);
    });
  });

  it('says on create that the authenticator already holds a credential', () => {
    const result = toWebAuthnError(
      new DOMException('x', 'InvalidStateError'),
      'create'
    );

    expect(result.message).toBe(
      'Authenticator error: the authenticator already holds a credential for this account'
    );
  });

  it('gives InvalidStateError on get the plain state message', () => {
    const result = toWebAuthnError(
      new DOMException('x', 'InvalidStateError'),
      'get'
    );

    expect(result.message).toBe(
      'Authenticator error: invalid authenticator state'
    );
  });

  it('lists the possible reasons in the CeremonyNotAllowedError message', () => {
    const result = toWebAuthnError(
      new DOMException('x', 'NotAllowedError'),
      'get'
    );

    expect(result.message).toMatch(/dismissed.*timed out.*policy/);
  });
});

describe('WebAuthnError', () => {
  it('returns the cause from the deprecated originalError', () => {
    const cause = new Error('underneath');

    const error = new AuthenticatorError('failed', cause);

    expect(error.cause).toBe(cause);
    expect(error.originalError).toBe(cause);
  });

  it('has no originalError when the cause is not an Error', () => {
    const error = new WebAuthnError(WebAuthnErrorType.UNKNOWN, 'x', 'text');

    expect(error.cause).toBe('text');
    expect(error.originalError).toBeUndefined();
  });

  it('has no cause when none is given', () => {
    const error = new InvalidOptionsError('bad');

    expect('cause' in error).toBe(false);
    expect(error.originalError).toBeUndefined();
  });

  it('sets cause on every class that takes one', () => {
    const cause = new Error('underneath');
    const context = {
      url: 'https://api.example.com',
      method: 'POST',
      operation: 'registration' as const,
    };

    const errors = [
      new CeremonyNotAllowedError(cause),
      new CeremonyAbortedError(cause),
      new CeremonyAlreadyPendingError(cause),
      new AuthenticatorError('m', cause),
      new InvalidOptionsError('m', cause),
      new UnsupportedOperationError('m', cause),
      new WebAuthnSecurityError('m', cause),
      new WebAuthnTimeoutError('m', cause),
      new RemoteEndpointError('m', context, cause),
      new InvalidRemoteOptionsError('m', cause),
    ];

    for (const error of errors) {
      expect(error.cause).toBe(cause);
      expect(error.originalError).toBe(cause);
      expect(error.name).toBe(error.constructor.name);
    }
  });
});
