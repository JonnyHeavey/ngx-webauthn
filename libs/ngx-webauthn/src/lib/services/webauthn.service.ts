/**
 * Enhanced WebAuthn Service
 *
 * Provides a clean, high-level API for WebAuthn operations with:
 * - Modern inject() pattern instead of constructor DI
 * - Flexible options (JSON base64url strings OR native ArrayBuffers)
 * - Enhanced error handling with specific error types
 * - Native browser parsing functions for optimal performance
 * - Clean, developer-friendly response objects
 */

import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, from, throwError } from 'rxjs';
import { catchError, map, switchMap, timeout } from 'rxjs/operators';

import type {
  AuthenticationResponse,
  RegistrationResponse,
  WebAuthnAuthenticationResult,
  WebAuthnRegistrationResult,
  WebAuthnSupport,
} from '../model';

import type { AuthenticateConfig, RegisterConfig } from '../model';
import type {
  RemoteAuthenticationRequest,
  RemoteRegistrationRequest,
} from '../model/remote-config';

import {
  buildAuthenticationOptions,
  buildRegistrationOptions,
} from '../options/options-builder';

import type { RemoteErrorContext } from '../errors/webauthn.errors';
import {
  AuthenticatorError,
  InvalidOptionsError,
  InvalidRemoteOptionsError,
  RemoteEndpointError,
  SecurityError,
  TimeoutError,
  UnsupportedOperationError,
  UserCancelledError,
  WebAuthnError,
  WebAuthnErrorType,
} from '../errors/webauthn.errors';

import { WEBAUTHN_CONFIG } from '../model/service-config';

// Import consolidated utility functions
import { encodeBase64url } from '../ceremony/base64url';
import {
  getSupportedTransports,
  isPublicKeyCredential,
  isWebAuthnSupported,
} from '../utils/webauthn.utils';

// Import remote validation utilities
import {
  validateRemoteCreationOptions,
  validateRemoteRequestOptions,
} from '../utils/remote.utils';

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
 * Enhanced Angular service for WebAuthn operations
 * Provides a clean abstraction over the WebAuthn API with RxJS observables
 * and enhanced error handling
 */
@Injectable({
  providedIn: 'root',
})
export class WebAuthnService {
  private readonly config = inject(WEBAUTHN_CONFIG);
  private readonly http = inject(HttpClient);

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
   * Gets detailed WebAuthn support information for the current browser.
   * Provides information about available authenticator types and capabilities.
   *
   * @returns Observable containing WebAuthn support details
   * @example
   * ```typescript
   * this.webAuthnService.getSupport().subscribe(support => {
   *   console.log('Platform authenticator:', support.platformAuthenticator);
   *   console.log('Cross-platform authenticator:', support.crossPlatformAuthenticator);
   * });
   * ```
   */
  getSupport(): Observable<WebAuthnSupport> {
    if (!this.isSupported()) {
      return throwError(
        () =>
          new UnsupportedOperationError(
            'WebAuthn is not supported in this browser'
          )
      );
    }

    return from(
      PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()
    ).pipe(
      map((isPlatformAvailable) => ({
        isSupported: true,
        isPlatformAuthenticatorAvailable: isPlatformAvailable,
        supportedTransports: getSupportedTransports(),
      })),
      catchError((error) =>
        throwError(
          () =>
            new WebAuthnError(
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
   * @throws {InvalidOptionsError} When the config is incomplete or malformed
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
   * @throws {InvalidOptionsError} When the config is incomplete or malformed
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
   * `challenge` is a string are JSON and go through the browser's parser;
   * any other options go to `navigator.credentials.create()` as they are.
   * The service adds no defaults to them. To start from a preset, build the
   * options with `buildRegistrationOptions`.
   *
   * @param options Native or JSON creation options
   * @returns Observable containing the registration response with credential details
   *
   * @throws {UnsupportedOperationError} When WebAuthn is not supported
   * @throws {InvalidOptionsError} When provided options are invalid
   * @throws {UserCancelledError} When user cancels the registration
   * @throws {AuthenticatorError} When authenticator encounters an error
   * @throws {TimeoutError} When the operation times out
   * @throws {SecurityError} When a security violation occurs
   *
   * @example
   * ```typescript
   * // JSON options from your server
   * this.webAuthnService.register(serverOptions).subscribe({
   *   next: (response) => {
   *     console.log('Registration successful:', response.credentialId);
   *   },
   *   error: (error) => {
   *     if (error instanceof UserCancelledError) {
   *       console.log('User cancelled registration');
   *     }
   *   }
   * });
   * ```
   */
  register(
    options:
      | PublicKeyCredentialCreationOptions
      | PublicKeyCredentialCreationOptionsJSON
  ): Observable<RegistrationResponse> {
    if (!this.isSupported()) {
      return throwError(
        () =>
          new UnsupportedOperationError(
            'WebAuthn is not supported in this browser'
          )
      );
    }

    try {
      const parsedOptions = this.parseRegistrationOptions(options);

      return from(
        navigator.credentials.create({ publicKey: parsedOptions })
      ).pipe(
        map((credential) => this.processRegistrationResult(credential)),
        catchError((error) => this.handleWebAuthnError(error))
      );
    } catch (error) {
      return throwError(
        () =>
          new InvalidOptionsError(
            'Failed to process registration input',
            error as Error
          )
      );
    }
  }

  /**
   * Authenticates a user with an existing WebAuthn credential.
   *
   * Takes the browser's request options, native or JSON. Options whose
   * `challenge` is a string are JSON and go through the browser's parser;
   * any other options go to `navigator.credentials.get()` as they are.
   * The service adds no defaults to them. To start from a preset, build the
   * options with `buildAuthenticationOptions`.
   *
   * @param options Native or JSON request options
   * @returns Observable containing the authentication response with assertion details
   *
   * @throws {UnsupportedOperationError} When WebAuthn is not supported
   * @throws {InvalidOptionsError} When provided options are invalid
   * @throws {UserCancelledError} When user cancels the authentication
   * @throws {AuthenticatorError} When authenticator encounters an error
   * @throws {TimeoutError} When the operation times out
   * @throws {SecurityError} When a security violation occurs
   *
   * @example
   * ```typescript
   * // JSON options from your server
   * this.webAuthnService.authenticate(serverOptions).subscribe({
   *   next: (response) => {
   *     console.log('Authentication successful:', response.credentialId);
   *   },
   *   error: (error) => {
   *     if (error instanceof UserCancelledError) {
   *       console.log('User cancelled authentication');
   *     }
   *   }
   * });
   * ```
   */
  authenticate(
    options:
      | PublicKeyCredentialRequestOptions
      | PublicKeyCredentialRequestOptionsJSON
  ): Observable<AuthenticationResponse> {
    if (!this.isSupported()) {
      return throwError(
        () =>
          new UnsupportedOperationError(
            'WebAuthn is not supported in this browser'
          )
      );
    }

    try {
      const parsedOptions = this.parseAuthenticationOptions(options);

      return from(navigator.credentials.get({ publicKey: parsedOptions })).pipe(
        map((credential) => this.processAuthenticationResult(credential)),
        catchError((error) => this.handleWebAuthnError(error))
      );
    } catch (error) {
      return throwError(
        () =>
          new InvalidOptionsError(
            'Failed to process authentication input',
            error as Error
          )
      );
    }
  }

  /**
   * Registers a new WebAuthn credential using options fetched from a remote server.
   *
   * Sends request data via POST to the configured registration endpoint,
   * receives PublicKeyCredentialCreationOptionsJSON, then proceeds with
   * standard WebAuthn registration flow.
   *
   * @param request Data to send to server (can be any object your server expects)
   * @template T Type constraint for the request payload
   * @returns Observable containing the registration response
   *
   * @throws {InvalidOptionsError} When remote registration endpoint is not configured
   * @throws {RemoteEndpointError} When server request fails
   * @throws {InvalidRemoteOptionsError} When server returns invalid options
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
  registerRemote<T extends Record<string, any> = Record<string, any>>(
    request: RemoteRegistrationRequest<T>
  ): Observable<RegistrationResponse> {
    this.validateRemoteRegistrationConfig();

    const endpoint = this.config.remoteEndpoints!.registration!;
    const timeoutMs =
      this.config.remoteEndpoints?.requestOptions?.timeout || 10000;

    return this.http
      .post<PublicKeyCredentialCreationOptionsJSON>(endpoint, request)
      .pipe(
        timeout(timeoutMs),
        map((options) => {
          validateRemoteCreationOptions(options);
          return options;
        }),
        switchMap((options) => this.register(options)),
        catchError((error) =>
          this.handleRemoteError(error, endpoint, 'registration')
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
   * @template T Type constraint for the request payload
   * @returns Observable containing the authentication response
   *
   * @throws {InvalidOptionsError} When remote authentication endpoint is not configured
   * @throws {RemoteEndpointError} When server request fails
   * @throws {InvalidRemoteOptionsError} When server returns invalid options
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
  authenticateRemote<T extends Record<string, any> = Record<string, any>>(
    request?: RemoteAuthenticationRequest<T>
  ): Observable<AuthenticationResponse> {
    this.validateRemoteAuthenticationConfig();

    const endpoint = this.config.remoteEndpoints!.authentication!;
    const timeoutMs =
      this.config.remoteEndpoints?.requestOptions?.timeout || 10000;

    return this.http
      .post<PublicKeyCredentialRequestOptionsJSON>(endpoint, request || {})
      .pipe(
        timeout(timeoutMs),
        map((options) => {
          validateRemoteRequestOptions(options);
          return options;
        }),
        switchMap((options) => this.authenticate(options)),
        catchError((error) =>
          this.handleRemoteError(error, endpoint, 'authentication')
        )
      );
  }

  /**
   * Validates that remote registration endpoint is configured
   * @private
   */
  private validateRemoteRegistrationConfig(): void {
    if (!this.config.remoteEndpoints?.registration) {
      throw new InvalidOptionsError(
        'Remote registration endpoint not configured. Add remoteEndpoints.registration to your WebAuthn config.'
      );
    }
  }

  /**
   * Validates that remote authentication endpoint is configured
   * @private
   */
  private validateRemoteAuthenticationConfig(): void {
    if (!this.config.remoteEndpoints?.authentication) {
      throw new InvalidOptionsError(
        'Remote authentication endpoint not configured. Add remoteEndpoints.authentication to your WebAuthn config.'
      );
    }
  }

  /**
   * Handles errors from remote HTTP requests
   * @private
   */
  private handleRemoteError(
    error: any,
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

    // Preserve InvalidRemoteOptionsError instances (validation errors)
    if (error instanceof InvalidRemoteOptionsError) {
      return throwError(() => error);
    }

    return throwError(
      () =>
        new WebAuthnError(
          WebAuthnErrorType.UNKNOWN,
          `Unexpected error during remote ${operation}`,
          error
        )
    );
  }

  /**
   * Turns creation options into native options for the browser API.
   * JSON options go through the browser's parser; native options are
   * returned as they are.
   *
   * @param options Creation options in either native or JSON format
   * @returns Native PublicKeyCredentialCreationOptions for the browser API
   * @private
   */
  private parseRegistrationOptions(
    options:
      | PublicKeyCredentialCreationOptions
      | PublicKeyCredentialCreationOptionsJSON
  ): PublicKeyCredentialCreationOptions {
    return isJSONForm<PublicKeyCredentialCreationOptionsJSON>(options)
      ? PublicKeyCredential.parseCreationOptionsFromJSON(options)
      : options;
  }

  /**
   * Turns request options into native options for the browser API.
   * JSON options go through the browser's parser; native options are
   * returned as they are.
   *
   * @param options Request options in either native or JSON format
   * @returns Native PublicKeyCredentialRequestOptions for the browser API
   * @private
   */
  private parseAuthenticationOptions(
    options:
      | PublicKeyCredentialRequestOptions
      | PublicKeyCredentialRequestOptionsJSON
  ): PublicKeyCredentialRequestOptions {
    return isJSONForm<PublicKeyCredentialRequestOptionsJSON>(options)
      ? PublicKeyCredential.parseRequestOptionsFromJSON(options)
      : options;
  }

  /**
   * Validates that the credential is a valid PublicKeyCredential.
   *
   * @param credential Raw credential from navigator.credentials.create()
   * @returns Validated PublicKeyCredential
   * @throws {AuthenticatorError} When credential is invalid or null
   * @private
   */
  private validateRegistrationCredential(
    credential: Credential | null
  ): PublicKeyCredential {
    if (!isPublicKeyCredential(credential)) {
      throw new AuthenticatorError('No credential returned from authenticator');
    }
    return credential;
  }

  /**
   * Extracts basic credential information (ID and transports).
   *
   * @param credential Validated PublicKeyCredential
   * @returns Object containing credential ID and supported transports
   * @private
   */
  private extractCredentialInfo(credential: PublicKeyCredential): {
    credentialId: string;
    transports: AuthenticatorTransport[];
  } {
    const response = credential.response as AuthenticatorAttestationResponse;

    return {
      credentialId: encodeBase64url(credential.rawId),
      transports: (response.getTransports?.() ||
        []) as AuthenticatorTransport[],
    };
  }

  /**
   * Safely extracts the public key with proper error handling.
   *
   * @param response AuthenticatorAttestationResponse
   * @returns Public key as base64url string, or undefined if extraction fails
   * @private
   */
  private extractPublicKey(
    response: AuthenticatorAttestationResponse
  ): string | undefined {
    try {
      const publicKeyBuffer = response.getPublicKey?.();
      if (publicKeyBuffer) {
        return encodeBase64url(publicKeyBuffer);
      }
    } catch {
      // Public key extraction failed - this is okay, not all algorithms are supported
      // Some authenticators or algorithms don't provide extractable public keys
    }

    return undefined;
  }

  /**
   * Creates the complete raw WebAuthn response for advanced use cases.
   * Provides access to all WebAuthn data including attestation objects and metadata.
   *
   * @param credential Validated PublicKeyCredential
   * @param credentialId Already extracted credential ID
   * @param publicKey Extracted public key (may be undefined)
   * @returns Complete WebAuthnRegistrationResult with all WebAuthn data
   * @private
   */
  private createRawRegistrationResponse(
    credential: PublicKeyCredential,
    credentialId: string,
    publicKey: string | undefined
  ): WebAuthnRegistrationResult {
    const response = credential.response as AuthenticatorAttestationResponse;

    return {
      credentialId,
      publicKey: publicKey || encodeBase64url(new ArrayBuffer(0)), // Clean fallback
      attestationObject: encodeBase64url(response.attestationObject),
      clientDataJSON: encodeBase64url(response.clientDataJSON),
      transports: (response.getTransports?.() ||
        []) as AuthenticatorTransport[],
    };
  }

  /**
   * Assembles the final registration response.
   * Combines all extracted data into the final response format.
   *
   * @param credentialInfo Basic credential information
   * @param publicKey Extracted public key
   * @param rawResponse Raw WebAuthn response
   * @returns Complete RegistrationResponse
   * @private
   */
  private assembleRegistrationResponse(
    credentialInfo: {
      credentialId: string;
      transports: AuthenticatorTransport[];
    },
    publicKey: string | undefined,
    rawResponse: WebAuthnRegistrationResult
  ): RegistrationResponse {
    return {
      success: true,
      credentialId: credentialInfo.credentialId,
      publicKey,
      transports: credentialInfo.transports,
      rawResponse,
    };
  }

  /**
   * Processes the result of a WebAuthn registration operation.
   * Converts the browser credential response into a structured RegistrationResponse.
   *
   * @param credential The credential returned by navigator.credentials.create()
   * @returns Structured registration response with parsed credential data
   * @throws {AuthenticatorError} When credential creation fails or returns null
   * @private
   */
  private processRegistrationResult(
    credential: Credential | null
  ): RegistrationResponse {
    const validCredential = this.validateRegistrationCredential(credential);
    const credentialInfo = this.extractCredentialInfo(validCredential);
    const response =
      validCredential.response as AuthenticatorAttestationResponse;
    const publicKey = this.extractPublicKey(response);
    const rawResponse = this.createRawRegistrationResponse(
      validCredential,
      credentialInfo.credentialId,
      publicKey
    );

    return this.assembleRegistrationResponse(
      credentialInfo,
      publicKey,
      rawResponse
    );
  }

  /**
   * Processes the result of a WebAuthn authentication operation.
   * Converts the browser credential response into a structured AuthenticationResponse.
   *
   * @param credential The credential returned by navigator.credentials.get()
   * @returns Structured authentication response with parsed assertion data
   * @throws {AuthenticatorError} When authentication fails or returns null
   * @private
   */
  private processAuthenticationResult(
    credential: Credential | null
  ): AuthenticationResponse {
    if (!isPublicKeyCredential(credential)) {
      throw new AuthenticatorError('No credential returned from authenticator');
    }

    const response = credential.response as AuthenticatorAssertionResponse;
    const credentialId = encodeBase64url(credential.rawId);

    let userHandle: string | undefined;
    if (response.userHandle) {
      userHandle = encodeBase64url(response.userHandle);
    }

    // Create the complete raw response for advanced use cases
    const rawResponse: WebAuthnAuthenticationResult = {
      credentialId,
      authenticatorData: encodeBase64url(response.authenticatorData),
      clientDataJSON: encodeBase64url(response.clientDataJSON),
      signature: encodeBase64url(response.signature),
      userHandle,
    };

    return {
      success: true,
      credentialId,
      userHandle,
      rawResponse,
    };
  }

  /**
   * Central error handling dispatcher for WebAuthn operations.
   * Routes different error types to specialized handlers for proper error classification.
   *
   * @param error The error to handle (can be DOMException, TypeError, or any other error)
   * @returns Observable that throws an appropriate WebAuthnError subclass
   * @private
   */
  private handleWebAuthnError(error: unknown): Observable<never> {
    if (error instanceof DOMException) {
      return this.handleDOMException(error);
    }

    if (this.isJSONParsingError(error)) {
      return this.handleJSONParsingError(error);
    }

    return this.handleUnknownError(error);
  }

  /**
   * Handles DOMExceptions from the WebAuthn API using a mapping approach.
   * Maps specific DOMException names to appropriate WebAuthnError subclasses.
   *
   * @param error The DOMException thrown by the WebAuthn API
   * @returns Observable that throws an appropriate WebAuthnError subclass
   * @private
   */
  private handleDOMException(error: DOMException): Observable<never> {
    const errorMap: Record<string, () => WebAuthnError> = {
      NotAllowedError: () => new UserCancelledError(error),
      InvalidStateError: () =>
        new AuthenticatorError('Invalid authenticator state', error),
      NotSupportedError: () =>
        new UnsupportedOperationError('Operation not supported', error),
      SecurityError: () => new SecurityError('Security error occurred', error),
      TimeoutError: () => new TimeoutError('Operation timed out', error),
      EncodingError: () =>
        new InvalidOptionsError('Encoding error in options', error),
    };

    const errorFactory = errorMap[error.name];
    const webAuthnError = errorFactory
      ? errorFactory()
      : new WebAuthnError(
          WebAuthnErrorType.UNKNOWN,
          `Unknown WebAuthn error: ${error.message}`,
          error
        );

    return throwError(() => webAuthnError);
  }

  /**
   * Determines if an error is related to JSON parsing issues.
   * Specifically checks for TypeError messages indicating JSON parsing failures.
   *
   * @param error The error to check
   * @returns True if the error is a JSON parsing error, false otherwise
   * @private
   */
  private isJSONParsingError(error: unknown): boolean {
    return (
      error instanceof TypeError &&
      (error.message.includes('parseCreationOptionsFromJSON') ||
        error.message.includes('parseRequestOptionsFromJSON'))
    );
  }

  /**
   * Handles JSON parsing errors specifically.
   * These errors occur when invalid JSON format options are provided.
   *
   * @param error The TypeError from JSON parsing
   * @returns Observable that throws an InvalidOptionsError
   * @private
   */
  private handleJSONParsingError(error: unknown): Observable<never> {
    // At this point we know it's a TypeError from isJSONParsingError check
    return throwError(
      () =>
        new InvalidOptionsError(
          'Invalid JSON options format',
          error as TypeError
        )
    );
  }

  /**
   * Handles any unexpected errors that don't fall into other categories.
   * Provides a fallback for errors that aren't DOMExceptions or JSON parsing errors.
   *
   * @param error The unexpected error
   * @returns Observable that throws a generic WebAuthnError
   * @private
   */
  private handleUnknownError(error: unknown): Observable<never> {
    const message =
      error instanceof Error ? error.message : 'Unknown error occurred';
    return throwError(
      () =>
        new WebAuthnError(
          WebAuthnErrorType.UNKNOWN,
          `Unexpected error: ${message}`,
          error instanceof Error ? error : new Error(String(error))
        )
    );
  }
}
