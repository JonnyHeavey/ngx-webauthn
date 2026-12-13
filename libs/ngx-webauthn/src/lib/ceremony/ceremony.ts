/**
 * The two WebAuthn ceremonies as cold Observables.
 *
 * Nothing reaches the browser until a subscriber arrives. Each subscription
 * owns one `AbortController`: unsubscribing aborts the browser request, and a
 * caller's `signal` aborts it too. A failure of any kind, including a
 * synchronous throw from `navigator.credentials`, arrives on the error channel
 * as a `WebAuthnError`.
 */

import { Observable } from 'rxjs';

import {
  AuthenticatorError,
  CeremonyAbortedError,
  type CeremonyKind,
  toWebAuthnError,
} from '../errors/webauthn.errors';

/**
 * Runs `navigator.credentials.create({ publicKey })` for each subscriber.
 *
 * @param publicKey Native creation options
 * @param signal The caller's abort signal (optional)
 * @returns Observable of the credential; it errors with `AuthenticatorError`
 * when the browser returns no public key credential
 */
export function createCredential(
  publicKey: PublicKeyCredentialCreationOptions,
  signal?: AbortSignal
): Observable<PublicKeyCredential> {
  return runCeremony(
    'create',
    (abortSignal) =>
      navigator.credentials.create({ publicKey, signal: abortSignal }),
    signal
  );
}

/**
 * Runs `navigator.credentials.get({ publicKey })` for each subscriber.
 *
 * @param publicKey Native request options
 * @param signal The caller's abort signal (optional)
 * @param mediation The browser's credential mediation, e.g. `'conditional'`
 * for passkey autofill (optional; left out of the request when not given)
 * @returns Observable of the credential; it errors with `AuthenticatorError`
 * when the browser returns no public key credential
 */
export function getCredential(
  publicKey: PublicKeyCredentialRequestOptions,
  signal?: AbortSignal,
  mediation?: CredentialMediationRequirement
): Observable<PublicKeyCredential> {
  return runCeremony(
    'get',
    (abortSignal) =>
      navigator.credentials.get({
        publicKey,
        signal: abortSignal,
        ...(mediation !== undefined && { mediation }),
      }),
    signal
  );
}

function runCeremony(
  kind: CeremonyKind,
  start: (signal: AbortSignal) => Promise<Credential | null>,
  callerSignal?: AbortSignal
): Observable<PublicKeyCredential> {
  return new Observable<PublicKeyCredential>((subscriber) => {
    if (callerSignal?.aborted) {
      subscriber.error(new CeremonyAbortedError(callerSignal.reason));
      return undefined;
    }

    const controller = new AbortController();
    let finished = false;

    const onCallerAbort = () => {
      if (finished) {
        return;
      }
      finished = true;
      controller.abort(callerSignal?.reason);
      subscriber.error(new CeremonyAbortedError(callerSignal?.reason));
    };
    callerSignal?.addEventListener('abort', onCallerAbort, { once: true });

    const fail = (error: unknown) => {
      if (finished) {
        return;
      }
      finished = true;
      subscriber.error(toWebAuthnError(error, kind));
    };

    try {
      start(controller.signal).then((credential) => {
        if (finished) {
          return;
        }
        if (credential === null || credential.type !== 'public-key') {
          fail(
            new AuthenticatorError('No credential returned from authenticator')
          );
          return;
        }
        finished = true;
        subscriber.next(credential as PublicKeyCredential);
        subscriber.complete();
      }, fail);
    } catch (error) {
      fail(error);
    }

    return () => {
      callerSignal?.removeEventListener('abort', onCallerAbort);
      if (!finished) {
        finished = true;
        controller.abort();
      }
    };
  });
}
