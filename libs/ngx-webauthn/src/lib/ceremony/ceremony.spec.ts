import { firstValueFrom } from 'rxjs';

import {
  fakeAuthenticationCredential,
  fakeRegistrationCredential,
  useFakeCredentials,
} from '../../testing/fake-credentials';
import {
  AuthenticatorError,
  CeremonyAbortedError,
  CeremonyNotAllowedError,
  WebAuthnError,
  WebAuthnErrorType,
} from '../errors/webauthn.errors';
import { createCredential, getCredential } from './ceremony';

const creationOptions: PublicKeyCredentialCreationOptions = {
  rp: { name: 'Test App', id: 'example.com' },
  user: { id: new Uint8Array([1]), name: 'alice', displayName: 'Alice' },
  challenge: new Uint8Array([5, 6, 7, 8]),
  pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
};

const requestOptions: PublicKeyCredentialRequestOptions = {
  challenge: new Uint8Array([5, 6, 7, 8]),
};

/** A browser request that stays pending until its signal aborts. */
function pendingUntilAborted(
  options: CredentialCreationOptions | CredentialRequestOptions | undefined
): Promise<Credential | null> {
  return new Promise((_resolve, reject) => {
    options?.signal?.addEventListener('abort', () =>
      reject(new DOMException('aborted', 'AbortError'))
    );
  });
}

describe('ceremony', () => {
  const fake = useFakeCredentials();

  const kinds = [
    {
      name: 'createCredential',
      run: (signal?: AbortSignal) => createCredential(creationOptions, signal),
      browser: () => fake.create,
      credential: fakeRegistrationCredential,
      options: creationOptions,
    },
    {
      name: 'getCredential',
      run: (signal?: AbortSignal) => getCredential(requestOptions, signal),
      browser: () => fake.get,
      credential: fakeAuthenticationCredential,
      options: requestOptions,
    },
  ] as const;

  describe.each(kinds)('$name', (kind) => {
    it('does not call the browser before subscribe', () => {
      kind.run();

      expect(kind.browser()).not.toHaveBeenCalled();
    });

    it('calls the browser once for each subscription', async () => {
      const ceremony = kind.run();

      await firstValueFrom(ceremony);
      await firstValueFrom(ceremony);

      expect(kind.browser()).toHaveBeenCalledTimes(2);
    });

    it('passes publicKey and an abort signal to the browser', async () => {
      await firstValueFrom(kind.run());

      expect(kind.browser()).toHaveBeenCalledWith({
        publicKey: kind.options,
        signal: expect.any(AbortSignal),
      });
    });

    it('emits the credential and completes', async () => {
      const credential = kind.credential();
      kind.browser().mockResolvedValue(credential);
      const emitted: PublicKeyCredential[] = [];
      let completed = false;

      await new Promise<void>((resolve) =>
        kind.run().subscribe({
          next: (value) => emitted.push(value),
          complete: () => {
            completed = true;
            resolve();
          },
        })
      );

      expect(emitted).toEqual([credential]);
      expect(completed).toBe(true);
    });

    it('aborts the browser request when the subscriber unsubscribes', () => {
      kind.browser().mockImplementation(async (options) => {
        browserSignal = options?.signal ?? undefined;
        return pendingUntilAborted(options);
      });
      let browserSignal: AbortSignal | undefined;

      const subscription = kind.run().subscribe();
      expect(browserSignal?.aborted).toBe(false);
      subscription.unsubscribe();

      expect(browserSignal?.aborted).toBe(true);
    });

    it('does not abort a request that has already completed', async () => {
      let browserSignal: AbortSignal | undefined;
      kind.browser().mockImplementation(async (options) => {
        browserSignal = options?.signal ?? undefined;
        return kind.credential();
      });

      await firstValueFrom(kind.run());

      expect(browserSignal?.aborted).toBe(false);
    });

    it("errors with CeremonyAbortedError when the caller's signal aborts", async () => {
      kind.browser().mockImplementation(async (options) => {
        browserSignal = options?.signal ?? undefined;
        return pendingUntilAborted(options);
      });
      let browserSignal: AbortSignal | undefined;
      const caller = new AbortController();

      const result = firstValueFrom(kind.run(caller.signal));
      caller.abort();

      await expect(result).rejects.toBeInstanceOf(CeremonyAbortedError);
      expect(browserSignal?.aborted).toBe(true);
    });

    it('errors with CeremonyAbortedError for a signal that is already aborted, without calling the browser', async () => {
      const reason = new Error('too late');

      await expect(
        firstValueFrom(kind.run(AbortSignal.abort(reason)))
      ).rejects.toMatchObject({
        constructor: CeremonyAbortedError,
        cause: reason,
      });
      expect(kind.browser()).not.toHaveBeenCalled();
    });

    it('errors with AuthenticatorError when the browser returns null', async () => {
      kind.browser().mockResolvedValue(null);

      await expect(firstValueFrom(kind.run())).rejects.toBeInstanceOf(
        AuthenticatorError
      );
    });

    it('maps a rejection through toWebAuthnError and keeps it as cause', async () => {
      const rejection = new DOMException('denied', 'NotAllowedError');
      kind.browser().mockRejectedValue(rejection);

      await expect(firstValueFrom(kind.run())).rejects.toMatchObject({
        constructor: CeremonyNotAllowedError,
        cause: rejection,
      });
    });

    it('delivers a synchronous throw from the browser on the error channel', async () => {
      const thrown = new TypeError('boom');
      kind.browser().mockImplementation(() => {
        throw thrown;
      });
      const ceremony = kind.run();

      const error: unknown = await firstValueFrom(ceremony).catch(
        (reason: unknown) => reason
      );

      expect(error).toBeInstanceOf(WebAuthnError);
      expect(error).toMatchObject({
        type: WebAuthnErrorType.UNKNOWN,
        cause: thrown,
      });
    });

    it('ignores a rejection that arrives after unsubscribe', async () => {
      let rejectRequest: (reason: unknown) => void = () => undefined;
      kind.browser().mockImplementation(
        () =>
          new Promise<Credential | null>((_resolve, reject) => {
            rejectRequest = reject;
          })
      );
      const errors: unknown[] = [];

      kind
        .run()
        .subscribe({ error: (error) => errors.push(error) })
        .unsubscribe();
      rejectRequest(new DOMException('aborted', 'AbortError'));
      await Promise.resolve();

      expect(errors).toEqual([]);
    });
  });

  describe('getCredential mediation', () => {
    it('passes mediation to get()', async () => {
      await firstValueFrom(
        getCredential(requestOptions, undefined, 'conditional')
      );

      expect(fake.get).toHaveBeenCalledWith({
        publicKey: requestOptions,
        signal: expect.any(AbortSignal),
        mediation: 'conditional',
      });
    });

    it('leaves mediation out of the request when none is given', async () => {
      await firstValueFrom(getCredential(requestOptions));

      expect(fake.get.mock.calls[0][0]).not.toHaveProperty('mediation');
    });
  });
});
