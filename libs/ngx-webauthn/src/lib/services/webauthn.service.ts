/**
 * WebAuthn service
 *
 * An Angular service over the browser's WebAuthn API:
 * - Takes the browser's own option types, native or JSON
 * - Returns the standard `RegistrationResponseJSON` and `AuthenticationResponseJSON`
 * - Cold Observables: the ceremony starts on subscribe and unsubscribing aborts it
 * - Typed errors, each with the underlying `cause`
 * - Remote methods that fetch options from your server
 */

import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, Injector, inject } from '@angular/core';
import {
  Observable,
  TimeoutError as RxTimeoutError,
  defer,
  throwError,
} from 'rxjs';
import { catchError, finalize, map, switchMap, timeout } from 'rxjs/operators';

import type {
  AuthenticateCeremonyOptions,
  AuthenticateConfig,
  RegisterCeremonyOptions,
  RegisterConfig,
  WebAuthnSupport,
} from '../model';
import {
  buildAuthenticationOptions,
  buildRegistrationOptions,
} from '../options/options-builder';

import type { RemoteErrorContext } from '../errors/webauthn.errors';
import {
  InvalidOptionsError,
  InvalidRemoteOptionsError,
  RemoteEndpointError,
  UnsupportedOperationError,
  WebAuthnError,
  WebAuthnErrorType,
  WebAuthnTimeoutError,
  toWebAuthnError,
} from '../errors/webauthn.errors';

import { WEBAUTHN_CONFIG } from '../model/service-config';

import { createCredential, getCredential } from '../ceremony/ceremony';
import {
  parseCreationOptions,
  parseRequestOptions,
  toAuthenticationJSON,
  toRegistrationJSON,
} from '../ceremony/credential-json';
import {
  isConditionalMediationAvailable,
  isPlatformAuthenticatorAvailable,
  isWebAuthnSupported,
} from '../support/support';

/**
 * Tells JSON options from native options. `challenge` is required in both
 * forms and is a string only in the JSON form.
 */
function isJSONForm<T extends { challenge: Base64URLString }>(
  options: T | { challenge: BufferSource }
): options is T {
  return typeof options.challenge === 'string';
}

/**
 * Checks that a remote response is an object with a string `challenge` and
 * parses it. The browser's parser, or the library's fallback, decides
 * everything else, so values the library has never seen are not rejected.
 */
function parseRemoteOptions<
  JSON extends { challenge: Base64URLString },
  Native
>(body: unknown, parse: (json: JSON) => Native): Native {
  if (
    typeof body !== 'object' ||
    body === null ||
    Array.isArray(body) ||
    typeof (body as { challenge?: unknown }).challenge !== 'string'
  ) {
    throw new InvalidRemoteOptionsError(
      'the response is not an object with a string challenge'
    );
  }

  try {
    return parse(body as JSON);
  } catch (error) {
    throw new InvalidRemoteOptionsError(
      'the options could not be parsed',
      error as Error
    );
  }
}

/**
 * Runs WebAuthn registration and sign-in as cold Observables. See the file
 * header for what it does.
 */
@Injectable({
  providedIn: 'root',
})
export class WebAuthnService {
  private readonly config = inject(WEBAUTHN_CONFIG);
  private readonly injector = inject(Injector);

  /** The controller of the pending passkey autofill request, if there is one. */
  private pendingConditional: AbortController | undefined;

  /**
   * Checks if WebAuthn is supported in the current browser environment.
   *
   * @returns True if WebAuthn is supported, false otherwise
   * @example
   * ```typescript
   * if (this.webAuthnService.isSupported()) {
   *   // Proceed with WebAuthn operations
   * } else {
   *   // Show fallback authentication method
   * }
   * ```
   */
  isSupported(): boolean {
    return isWebAuthnSupported();
  }

  /**
   * Gets what the current browser offers: the base API, a user-verifying
   * platform authenticator, and passkey autofill (conditional mediation).
   * Test `isConditionalMediationAvailable` before calling `authenticate` with
   * `mediation: 'conditional'`.
   *
   * @returns Cold Observable of the support readout. It errors with
   * `UnsupportedOperationError` where WebAuthn is missing, and with a
   * `WebAuthnError` of type `UNKNOWN` when a browser check fails.
   * @example
   * ```typescript
   * this.webAuthnService.getSupport().subscribe(support => {
   *   if (support.isConditionalMediationAvailable) {
   *     // Start an autofill request
   *   }
   * });
   * ```
   */
  getSupport(): Observable<WebAuthnSupport> {
    return defer(() => {
      if (!this.isSupported()) {
        return throwError(
          () =>
            new UnsupportedOperationError(
              'WebAuthn is not supported in this browser'
            )
        );
      }

      return Promise.all([
        isPlatformAuthenticatorAvailable(),
        isConditionalMediationAvailable(),
      ]).then(
        ([isPlatformAvailable, isConditionalAvailable]): WebAuthnSupport => ({
          isSupported: true,
          isPlatformAuthenticatorAvailable: isPlatformAvailable,
          isConditionalMediationAvailable: isConditionalAvailable,
        })
      );
    }).pipe(
      catchError((error) =>
        throwError(() =>
          error instanceof WebAuthnError
            ? error
            : new WebAuthnError(
                WebAuthnErrorType.UNKNOWN,
                'Failed to check WebAuthn support',
                error
              )
        )
      )
    );
  }

  /**
   * Builds native creation options from a preset config.
   *
   * Each field resolves as the config's own value, then the preset, then the
   * service default from `provideWebAuthn`. Pass the result to `register`.
   *
   * @param config Preset config; `userId` and `challenge` come from your server
   * @returns Options for `navigator.credentials.create()`
   * @throws {InvalidOptionsError} When the config is incomplete or malformed,
   * including a `userId` or `challenge` that is empty or decodes to no bytes
   *
   * @example
   * ```typescript
   * const options = this.webAuthnService.buildRegistrationOptions({
   *   preset: 'passkey',
   *   username: 'user@example.com',
   *   userId: serverOptions.userId,
   *   challenge: serverOptions.challenge,
   * });
   * this.webAuthnService.register(options).subscribe(response => {
   *   // Send the response to your server
   * });
   * ```
   */
  buildRegistrationOptions(
    config: RegisterConfig
  ): PublicKeyCredentialCreationOptions {
    return buildRegistrationOptions(config, this.config);
  }

  /**
   * Builds native request options from a preset config.
   *
   * Each field resolves as the config's own value, then the preset, then the
   * service default from `provideWebAuthn`. `rpId` is the configured relying
   * party id. Pass the result to `authenticate`.
   *
   * @param config Preset config; `challenge` comes from your server
   * @returns Options for `navigator.credentials.get()`
   * @throws {InvalidOptionsError} When the config is incomplete or malformed,
   * including a `challenge` that is empty or decodes to no bytes
   *
   * @example
   * ```typescript
   * const options = this.webAuthnService.buildAuthenticationOptions({
   *   preset: 'passkey',
   *   challenge: serverOptions.challenge,
   * });
   * this.webAuthnService.authenticate(options).subscribe(response => {
   *   // Send the response to your server
   * });
   * ```
   */
  buildAuthenticationOptions(
    config: AuthenticateConfig
  ): PublicKeyCredentialRequestOptions {
    return buildAuthenticationOptions(config, this.config);
  }

  /**
   * Registers a new WebAuthn credential.
   *
   * Takes the browser's creation options, native or JSON. Options whose
   * `challenge` is a string are JSON and go through the browser's parser,
   * or the library's own conversion where the browser has no parser; any
   * other options go to `navigator.credentials.create()` as they are.
   * The service adds no defaults to them. To start from a preset, build the
   * options with `buildRegistrationOptions`.
   *
   * @param options Native or JSON creation options
   * @param ceremony Optional `signal` that aborts the ceremony
   * @returns Cold Observable of the standard `RegistrationResponseJSON`, ready to
   * send to your server. The ceremony starts on subscribe; unsubscribing aborts it.
   *
   * Errors (on the Observable; the call itself does not throw):
   * `UnsupportedOperationError` when WebAuthn is not supported;
   * `InvalidOptionsError` when the options are invalid;
   * `CeremonyNotAllowedError` when the user dismisses the prompt, the
   * operation times out, or a policy blocks it; `CeremonyAbortedError` when
   * the browser or the caller's `signal` aborts it;
   * `CeremonyAlreadyPendingError` when the browser reports that another
   * WebAuthn request is already pending;
   * `AuthenticatorError` when the authenticator already holds a credential
   * for the account, or reports an error; `WebAuthnTimeoutError` when the
   * browser reports a timeout;
   * `WebAuthnSecurityError` when a security violation occurs.
   *
   * @example
   * ```typescript
   * // JSON options from your server
   * this.webAuthnService.register(serverOptions).subscribe({
   *   next: (response) => {
   *     console.log('Registration successful:', response.id);
   *   },
   *   error: (error) => {
   *     if (error instanceof CeremonyNotAllowedError) {
   *       console.log('The browser did not allow the registration');
   *     }
   *   }
   * });
   * ```
   */
  register(
    options:
      | PublicKeyCredentialCreationOptions
      | PublicKeyCredentialCreationOptionsJSON,
    ceremony?: RegisterCeremonyOptions
  ): Observable<RegistrationResponseJSON> {
    return defer(() => {
      if (!this.isSupported()) {
        return throwError(
          () =>
            new UnsupportedOperationError(
              'WebAuthn is not supported in this browser'
            )
        );
      }

      let publicKey: PublicKeyCredentialCreationOptions;
      try {
        publicKey = isJSONForm<PublicKeyCredentialCreationOptionsJSON>(options)
          ? parseCreationOptions(options)
          : options;
      } catch (error) {
        return throwError(
          () =>
            new InvalidOptionsError(
              'JSON creation options could not be parsed',
              error as Error
            )
        );
      }

      this.abortPendingConditional();

      return createCredential(publicKey, ceremony?.signal).pipe(
        map(toRegistrationJSON),
        catchError((error) =>
          throwError(() => toWebAuthnError(error, 'create'))
        )
      );
    });
  }

  /**
   * Authenticates a user with an existing WebAuthn credential.
   *
   * Takes the browser's request options, native or JSON. Options whose
   * `challenge` is a string are JSON and go through the browser's parser,
   * or the library's own conversion where the browser has no parser; any
   * other options go to `navigator.credentials.get()` as they are.
   * The service adds no defaults to them. To start from a preset, build the
   * options with `buildAuthenticationOptions`.
   *
   * @param options Native or JSON request options
   * @param ceremony Optional `signal` that aborts the ceremony, and `mediation`;
   * `'conditional'` starts a passkey autofill request that stays pending until a
   * user picks a passkey. Starting any other ceremony aborts a pending autofill
   * request, which errors with `CeremonyAbortedError`; ignore that error on the
   * autofill subscription. Test `getSupport()` first.
   * @returns Cold Observable of the standard `AuthenticationResponseJSON`, ready to
   * send to your server. The ceremony starts on subscribe; unsubscribing aborts it.
   *
   * Errors (on the Observable; the call itself does not throw):
   * `UnsupportedOperationError` when WebAuthn is not supported;
   * `InvalidOptionsError` when the options are invalid;
   * `CeremonyNotAllowedError` when the user dismisses the prompt, the
   * operation times out, or a policy blocks it; `CeremonyAbortedError` when
   * the browser or the caller's `signal` aborts it, or, for a `'conditional'`
   * request, when a newer ceremony starts;
   * `CeremonyAlreadyPendingError` when the browser reports that another
   * WebAuthn request is already pending;
   * `AuthenticatorError` when the authenticator reports an error;
   * `WebAuthnTimeoutError` when the browser reports a timeout;
   * `WebAuthnSecurityError` when a security violation occurs.
   *
   * @example
   * ```typescript
   * // JSON options from your server
   * this.webAuthnService.authenticate(serverOptions).subscribe({
   *   next: (response) => {
   *     console.log('Authentication successful:', response.id);
   *   },
   *   error: (error) => {
   *     if (error instanceof CeremonyNotAllowedError) {
   *       console.log('The browser did not allow the authentication');
   *     }
   *   }
   * });
   * ```
   */
  authenticate(
    options:
      | PublicKeyCredentialRequestOptions
      | PublicKeyCredentialRequestOptionsJSON,
    ceremony?: AuthenticateCeremonyOptions
  ): Observable<AuthenticationResponseJSON> {
    return defer(() => {
      if (!this.isSupported()) {
        return throwError(
          () =>
            new UnsupportedOperationError(
              'WebAuthn is not supported in this browser'
            )
        );
      }

      let publicKey: PublicKeyCredentialRequestOptions;
      try {
        publicKey = isJSONForm<PublicKeyCredentialRequestOptionsJSON>(options)
          ? parseRequestOptions(options)
          : options;
      } catch (error) {
        return throwError(
          () =>
            new InvalidOptionsError(
              'JSON request options could not be parsed',
              error as Error
            )
        );
      }

      this.abortPendingConditional();

      const mediation = ceremony?.mediation;
      if (mediation !== 'conditional') {
        return getCredential(publicKey, ceremony?.signal, mediation).pipe(
          map(toAuthenticationJSON),
          catchError((error) => throwError(() => toWebAuthnError(error, 'get')))
        );
      }

      // An autofill request stays pending for the life of the page, so the
      // service keeps its controller to abort it when another ceremony starts.
      const controller = new AbortController();
      this.pendingConditional = controller;
      const callerSignal = ceremony?.signal;
      // Where AbortSignal.any is missing, the caller's abort is forwarded by hand.
      const canCombine = typeof AbortSignal.any === 'function';
      const forwardAbort = () => controller.abort(callerSignal?.reason);
      let signal = controller.signal;
      if (callerSignal && canCombine) {
        signal = AbortSignal.any([controller.signal, callerSignal]);
      } else if (callerSignal?.aborted) {
        forwardAbort();
      } else {
        callerSignal?.addEventListener('abort', forwardAbort);
      }

      return getCredential(publicKey, signal, mediation).pipe(
        map(toAuthenticationJSON),
        catchError((error) => throwError(() => toWebAuthnError(error, 'get'))),
        finalize(() => {
          callerSignal?.removeEventListener('abort', forwardAbort);
          if (this.pendingConditional === controller) {
            this.pendingConditional = undefined;
          }
        })
      );
    });
  }

  /**
   * Registers a new WebAuthn credential using options fetched from a remote server.
   *
   * Sends request data via POST to the configured registration endpoint,
   * receives PublicKeyCredentialCreationOptionsJSON, then proceeds with
   * standard WebAuthn registration flow.
   *
   * @param request Data to send to server (can be any object your server expects)
   * @param ceremony Optional `signal` that reaches the ceremony
   * @template T Type constraint for the request payload
   * @returns Observable containing the registration response. Every failure
   * arrives as an error on the Observable; the call itself does not throw.
   *
   * Errors: `InvalidOptionsError` when the registration endpoint is not
   * configured, or when the injector gives no `HttpClient` (for example, one
   * provided as `null`); `RemoteEndpointError` when the request fails;
   * `WebAuthnTimeoutError` when it times out; `InvalidRemoteOptionsError` when the server's options
   * are not valid; the ceremony's own errors, unchanged.
   *
   * @example
   * ```typescript
   * // Simple request
   * this.webAuthnService.registerRemote({
   *   username: 'john.doe@example.com'
   * }).subscribe(response => console.log('Success:', response));
   *
   * // Typed request with additional context
   * interface ServerPayload {
   *   tenantId: string;
   *   department: string;
   * }
   *
   * this.webAuthnService.registerRemote<ServerPayload>({
   *   tenantId: 'acme-corp',
   *   department: 'engineering'
   * }).subscribe(response => console.log('Success:', response));
   * ```
   */
  registerRemote<T extends object>(
    request: T,
    ceremony?: RegisterCeremonyOptions
  ): Observable<RegistrationResponseJSON> {
    const endpoint = this.config.remoteEndpoints?.registration;
    if (!endpoint) {
      return throwError(
        () =>
          new InvalidOptionsError(
            'Remote registration endpoint not configured. Add remoteEndpoints.registration to your WebAuthn config.'
          )
      );
    }
    return this.postForOptions(endpoint, request, 'registration').pipe(
      switchMap((body) =>
        this.register(
          parseRemoteOptions<
            PublicKeyCredentialCreationOptionsJSON,
            PublicKeyCredentialCreationOptions
          >(body, parseCreationOptions),
          ceremony
        )
      )
    );
  }

  /**
   * Authenticates using WebAuthn with options fetched from a remote server.
   *
   * Sends request data via POST to the configured authentication endpoint,
   * receives PublicKeyCredentialRequestOptionsJSON, then proceeds with
   * standard WebAuthn authentication flow.
   *
   * @param request Optional data to send to server (defaults to empty object)
   * @param ceremony Optional `signal` and `mediation`, as for `authenticate`
   * @template T Type constraint for the request payload
   * @returns Observable containing the authentication response. Every failure
   * arrives as an error on the Observable; the call itself does not throw.
   *
   * Errors: `InvalidOptionsError` when the authentication endpoint is not
   * configured, or when the injector gives no `HttpClient` (for example, one
   * provided as `null`); `RemoteEndpointError` when the request fails;
   * `WebAuthnTimeoutError` when it times out; `InvalidRemoteOptionsError` when the server's options
   * are not valid; the ceremony's own errors, unchanged.
   *
   * @example
   * ```typescript
   * // Simple request
   * this.webAuthnService.authenticateRemote({
   *   username: 'john.doe@example.com'
   * }).subscribe(response => console.log('Success:', response));
   *
   * // Request with no payload (server uses session/context)
   * this.webAuthnService.authenticateRemote()
   *   .subscribe(response => console.log('Success:', response));
   * ```
   */
  authenticateRemote<T extends object>(
    request?: T,
    ceremony?: AuthenticateCeremonyOptions
  ): Observable<AuthenticationResponseJSON> {
    const endpoint = this.config.remoteEndpoints?.authentication;
    if (!endpoint) {
      return throwError(
        () =>
          new InvalidOptionsError(
            'Remote authentication endpoint not configured. Add remoteEndpoints.authentication to your WebAuthn config.'
          )
      );
    }
    return this.postForOptions(endpoint, request || {}, 'authentication').pipe(
      switchMap((body) =>
        this.authenticate(
          parseRemoteOptions<
            PublicKeyCredentialRequestOptionsJSON,
            PublicKeyCredentialRequestOptions
          >(body, parseRequestOptions),
          ceremony
        )
      )
    );
  }

  /**
   * Aborts the pending passkey autofill request, which errors with
   * `CeremonyAbortedError`. The field is cleared first, so the aborted
   * request's own cleanup leaves a newer controller alone.
   */
  private abortPendingConditional(): void {
    const pending = this.pendingConditional;
    this.pendingConditional = undefined;
    pending?.abort();
  }

  /**
   * POSTs to the options endpoint. `HttpClient` is resolved on subscribe, so
   * an app that never calls a remote method never asks for it. Angular provides
   * `HttpClient` in root, so it is there without `provideHttpClient()`; the
   * Observable errors with `InvalidOptionsError` only when the injector gives
   * no `HttpClient`, for example one provided as `null`. The timeout
   * is the configured one in milliseconds; a configured `0` is kept, and only
   * a missing value takes the default.
   */
  private postForOptions(
    endpoint: string,
    body: object,
    operation: 'registration' | 'authentication'
  ): Observable<unknown> {
    const timeoutMs =
      this.config.remoteEndpoints?.requestOptions?.timeout ?? 10000;

    return defer(() => {
      const http = this.injector.get(HttpClient, null);
      if (!http) {
        return throwError(
          () =>
            new InvalidOptionsError(
              `HttpClient is not available for the ${operation} options request. Add provideHttpClient() to your application providers.`
            )
        );
      }

      return http.post<unknown>(endpoint, body);
    }).pipe(
      timeout(timeoutMs),
      catchError((error) =>
        this.handleRemoteRequestError(error, endpoint, operation)
      )
    );
  }

  /**
   * Maps a failure of the options request. Only the request stage uses it, so
   * a ceremony error never passes through here.
   */
  private handleRemoteRequestError(
    error: unknown,
    url: string,
    operation: 'registration' | 'authentication'
  ): Observable<never> {
    if (error instanceof HttpErrorResponse) {
      const context: RemoteErrorContext = {
        url,
        method: 'POST',
        operation,
        status: error.status,
        statusText: error.statusText,
      };

      return throwError(
        () =>
          new RemoteEndpointError(`${operation} request failed`, context, error)
      );
    }

    if (error instanceof RxTimeoutError) {
      return throwError(
        () =>
          new WebAuthnTimeoutError(
            `The ${operation} options request timed out`,
            error
          )
      );
    }

    return throwError(() => error);
  }
}
