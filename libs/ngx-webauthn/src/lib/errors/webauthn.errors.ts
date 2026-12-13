/**
 * WebAuthn error classes and the one mapping from a thrown value to them.
 * Each class names a failure an app can act on; `cause` holds what the
 * browser or the HTTP client threw.
 */

/**
 * The kind of a `WebAuthnError`, for code that switches on `error.type`
 * instead of testing the class.
 */
export enum WebAuthnErrorType {
  NOT_SUPPORTED = 'NOT_SUPPORTED',
  NOT_ALLOWED = 'NOT_ALLOWED',
  ABORTED = 'ABORTED',
  ALREADY_PENDING = 'ALREADY_PENDING',
  AUTHENTICATOR_ERROR = 'AUTHENTICATOR_ERROR',
  INVALID_OPTIONS = 'INVALID_OPTIONS',
  UNSUPPORTED_OPERATION = 'UNSUPPORTED_OPERATION',
  SECURITY_ERROR = 'SECURITY_ERROR',
  TIMEOUT_ERROR = 'TIMEOUT_ERROR',
  REMOTE_ENDPOINT_ERROR = 'REMOTE_ENDPOINT_ERROR',
  INVALID_REMOTE_OPTIONS = 'INVALID_REMOTE_OPTIONS',
  UNKNOWN = 'UNKNOWN',
}

/**
 * Base class of every error the library gives. `cause` holds the value that
 * was thrown underneath, when there is one.
 *
 * @example
 * ```typescript
 * this.webAuthnService.register(options).subscribe({
 *   error: (error) => {
 *     if (error instanceof WebAuthnError) {
 *       console.log('Error type:', error.type);
 *       console.log('Cause:', error.cause);
 *     }
 *   },
 * });
 * ```
 */
export class WebAuthnError extends Error {
  /**
   * @param type The semantic error type
   * @param message Human-readable error message
   * @param cause What was thrown underneath, as the browser or HTTP client
   * gave it (optional); read it as `error.cause`
   */
  constructor(
    public readonly type: WebAuthnErrorType,
    message: string,
    cause?: unknown
  ) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = 'WebAuthnError';
  }

  /**
   * The `cause`, when it is an `Error`.
   *
   * @deprecated Read `cause`.
   */
  get originalError(): Error | undefined {
    return this.cause instanceof Error ? this.cause : undefined;
  }
}

/**
 * The browser rejected the ceremony with `NotAllowedError`. The spec uses that
 * name for a dismissed prompt, a timeout and a policy block alike, so the
 * library cannot tell that the user cancelled.
 *
 * @example
 * ```typescript
 * this.webAuthnService.register(options).subscribe({
 *   error: (error) => {
 *     if (error instanceof CeremonyNotAllowedError) {
 *       // Offer to try again; do not call it a failure of the user.
 *     }
 *   },
 * });
 * ```
 */
export class CeremonyNotAllowedError extends WebAuthnError {
  /** @param cause The `NotAllowedError` the browser threw (optional) */
  constructor(cause?: unknown) {
    super(
      WebAuthnErrorType.NOT_ALLOWED,
      'The browser did not allow the operation: the user dismissed the prompt, ' +
        'the operation timed out, or a policy blocked it',
      cause
    );
    this.name = 'CeremonyNotAllowedError';
  }
}

/**
 * The ceremony was aborted: the browser rejected it with `AbortError`, or the
 * caller's signal or a newer ceremony aborted it.
 *
 * @example
 * ```typescript
 * this.webAuthnService.authenticate(options, { mediation: 'conditional' }).subscribe({
 *   error: (error) => {
 *     if (error instanceof CeremonyAbortedError) {
 *       // A newer ceremony aborted the autofill request; ignore it.
 *     }
 *   },
 * });
 * ```
 */
export class CeremonyAbortedError extends WebAuthnError {
  /** @param cause The `AbortError` or abort reason (optional) */
  constructor(cause?: unknown) {
    super(
      WebAuthnErrorType.ABORTED,
      'The WebAuthn operation was aborted',
      cause
    );
    this.name = 'CeremonyAbortedError';
  }
}

/**
 * The browser rejected the ceremony with `OperationError`. Chrome does that
 * when another WebAuthn request is already pending, for example a modal
 * ceremony that the app started and has not ended; the library aborts only a
 * pending `'conditional'` request for you. Let that request end, or abort it,
 * and try again.
 *
 * @example
 * ```typescript
 * this.webAuthnService.register(options).subscribe({
 *   error: (error) => {
 *     if (error instanceof CeremonyAlreadyPendingError) {
 *       // Another request is still open; offer to try again once it ends.
 *     }
 *   },
 * });
 * ```
 */
export class CeremonyAlreadyPendingError extends WebAuthnError {
  /** @param cause The `OperationError` the browser threw (optional) */
  constructor(cause?: unknown) {
    super(
      WebAuthnErrorType.ALREADY_PENDING,
      'The browser refused the operation because another WebAuthn request ' +
        'is already pending',
      cause
    );
    this.name = 'CeremonyAlreadyPendingError';
  }
}

/**
 * The authenticator reported a problem: it already holds a credential for the
 * account, it is in an invalid state, or it returned no credential.
 *
 * @example
 * ```typescript
 * this.webAuthnService.register(options).subscribe({
 *   error: (error) => {
 *     if (error instanceof AuthenticatorError) {
 *       console.log('Authenticator issue:', error.message);
 *     }
 *   },
 * });
 * ```
 */
export class AuthenticatorError extends WebAuthnError {
  /**
   * @param message What the authenticator reported
   * @param cause The error that revealed it (optional)
   */
  constructor(message: string, cause?: unknown) {
    super(
      WebAuthnErrorType.AUTHENTICATOR_ERROR,
      `Authenticator error: ${message}`,
      cause
    );
    this.name = 'AuthenticatorError';
  }
}

/**
 * The options or config are invalid or malformed. This is usually a
 * programming error.
 *
 * @example
 * ```typescript
 * try {
 *   this.webAuthnService.buildRegistrationOptions(config);
 * } catch (error) {
 *   if (error instanceof InvalidOptionsError) {
 *     console.error('Invalid options provided:', error.message);
 *   }
 * }
 * ```
 */
export class InvalidOptionsError extends WebAuthnError {
  /**
   * @param message What is invalid
   * @param cause The error that revealed it (optional)
   */
  constructor(message: string, cause?: unknown) {
    super(
      WebAuthnErrorType.INVALID_OPTIONS,
      `Invalid options: ${message}`,
      cause
    );
    this.name = 'InvalidOptionsError';
  }
}

/**
 * WebAuthn, or the requested operation, is not supported in this environment.
 *
 * @example
 * ```typescript
 * this.webAuthnService.register(options).subscribe({
 *   error: (error) => {
 *     if (error instanceof UnsupportedOperationError) {
 *       // Show a fallback sign-in method.
 *     }
 *   },
 * });
 * ```
 */
export class UnsupportedOperationError extends WebAuthnError {
  /**
   * @param message What is not supported
   * @param cause The error that showed it (optional)
   */
  constructor(message: string, cause?: unknown) {
    super(
      WebAuthnErrorType.UNSUPPORTED_OPERATION,
      `Unsupported operation: ${message}`,
      cause
    );
    this.name = 'UnsupportedOperationError';
  }
}

/**
 * A security check failed: the page's origin is not valid for the relying
 * party id, or the page is not a secure context.
 *
 * @example
 * ```typescript
 * this.webAuthnService.register(options).subscribe({
 *   error: (error) => {
 *     if (error instanceof WebAuthnSecurityError) {
 *       console.error('Check the origin, the rp id and HTTPS:', error.message);
 *     }
 *   },
 * });
 * ```
 */
export class WebAuthnSecurityError extends WebAuthnError {
  /**
   * @param message What the security check found
   * @param cause The error that revealed it (optional)
   */
  constructor(message: string, cause?: unknown) {
    super(
      WebAuthnErrorType.SECURITY_ERROR,
      `Security error: ${message}`,
      cause
    );
    this.name = 'WebAuthnSecurityError';
  }
}

/**
 * An operation timed out: the options request of a remote method, or a
 * ceremony the browser rejected with `TimeoutError`.
 *
 * @example
 * ```typescript
 * this.webAuthnService.registerRemote(request).subscribe({
 *   error: (error) => {
 *     if (error instanceof WebAuthnTimeoutError) {
 *       console.log('Timed out; try again');
 *     }
 *   },
 * });
 * ```
 */
export class WebAuthnTimeoutError extends WebAuthnError {
  /**
   * @param message What timed out
   * @param cause The timeout error (optional)
   */
  constructor(message: string, cause?: unknown) {
    super(WebAuthnErrorType.TIMEOUT_ERROR, `Timeout error: ${message}`, cause);
    this.name = 'WebAuthnTimeoutError';
  }
}

/**
 * Context information for remote endpoint errors (security-conscious)
 */
export interface RemoteErrorContext {
  readonly url: string;
  readonly method: string;
  readonly operation: 'registration' | 'authentication';
  readonly status?: number;
  readonly statusText?: string;
  // Intentionally excludes request/response bodies for security
}

/**
 * The options request of a remote method failed: a network error or an HTTP
 * error status. A timeout is a `WebAuthnTimeoutError`.
 *
 * @example
 * ```typescript
 * this.webAuthnService.registerRemote(request).subscribe({
 *   error: (error) => {
 *     if (error instanceof RemoteEndpointError) {
 *       console.log('Endpoint:', error.context.url);
 *       console.log('Status:', error.context.status);
 *     }
 *   },
 * });
 * ```
 */
export class RemoteEndpointError extends WebAuthnError {
  /**
   * Creates a new RemoteEndpointError.
   *
   * @param message Descriptive error message about the remote endpoint failure
   * @param context Contextual information about the failed request
   * @param cause The error that caused this remote endpoint error (optional)
   */
  constructor(
    message: string,
    public readonly context: RemoteErrorContext,
    cause?: unknown
  ) {
    super(
      WebAuthnErrorType.REMOTE_ENDPOINT_ERROR,
      `Remote endpoint error: ${message}`,
      cause
    );
    this.name = 'RemoteEndpointError';
  }
}

/**
 * Error thrown when remote server returns invalid WebAuthn options.
 * This indicates the server response doesn't match expected WebAuthn option format.
 *
 * @example
 * ```typescript
 * this.webAuthnService.registerRemote(request).subscribe({
 *   error: (error) => {
 *     if (error instanceof InvalidRemoteOptionsError) {
 *       console.log('Invalid server response:', error.message);
 *     }
 *   },
 * });
 * ```
 */
export class InvalidRemoteOptionsError extends WebAuthnError {
  /**
   * Creates a new InvalidRemoteOptionsError.
   *
   * @param message Descriptive error message about the invalid remote options
   * @param cause The error that revealed the invalid options (optional)
   */
  constructor(message: string, cause?: unknown) {
    super(
      WebAuthnErrorType.INVALID_REMOTE_OPTIONS,
      `Invalid remote options: ${message}`,
      cause
    );
    this.name = 'InvalidRemoteOptionsError';
  }
}

/** The ceremony that threw: `create` for registration, `get` for authentication. */
export type CeremonyKind = 'create' | 'get';

/**
 * Maps a value thrown by `navigator.credentials.create()` or `get()` to a
 * `WebAuthnError`, following the error names of WebAuthn Level 3 sections
 * 5.1.3 and 5.1.4, plus `OperationError`, which Chrome gives when another
 * request is already pending. A `WebAuthnError` passes through unchanged. A name the
 * library does not know, and any value that is not a `DOMException`, gives
 * a `WebAuthnError` of type `UNKNOWN`. Every result carries the thrown value
 * as `cause`.
 *
 * @param error The thrown value
 * @param kind The ceremony that threw it; on `create`, `InvalidStateError`
 * means the authenticator already holds a credential for the account
 */
export function toWebAuthnError(
  error: unknown,
  kind: CeremonyKind
): WebAuthnError {
  if (error instanceof WebAuthnError) {
    return error;
  }

  if (error instanceof DOMException) {
    switch (error.name) {
      case 'NotAllowedError':
        return new CeremonyNotAllowedError(error);
      case 'AbortError':
        return new CeremonyAbortedError(error);
      case 'OperationError':
        return new CeremonyAlreadyPendingError(error);
      case 'InvalidStateError':
        return new AuthenticatorError(
          kind === 'create'
            ? 'the authenticator already holds a credential for this account'
            : 'invalid authenticator state',
          error
        );
      case 'NotSupportedError':
        return new UnsupportedOperationError('operation not supported', error);
      case 'SecurityError':
        return new WebAuthnSecurityError('security error occurred', error);
      case 'TimeoutError':
        return new WebAuthnTimeoutError('operation timed out', error);
      case 'EncodingError':
        return new InvalidOptionsError('encoding error in options', error);
      default:
        return new WebAuthnError(
          WebAuthnErrorType.UNKNOWN,
          `Unknown WebAuthn error: ${error.message}`,
          error
        );
    }
  }

  const message =
    error instanceof Error ? error.message : 'unknown error occurred';
  return new WebAuthnError(
    WebAuthnErrorType.UNKNOWN,
    `Unexpected error: ${message}`,
    error
  );
}
