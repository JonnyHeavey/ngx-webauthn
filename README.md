# ngx-webauthn

[![CI](https://github.com/JonnyHeavey/ngx-webauthn/actions/workflows/ci.yml/badge.svg)](https://github.com/JonnyHeavey/ngx-webauthn/actions/workflows/ci.yml)
[![npm version](https://img.shields.io/npm/v/ngx-webauthn)](https://www.npmjs.com/package/ngx-webauthn)
[![licence: MIT](https://img.shields.io/npm/l/ngx-webauthn)](LICENSE)

An Angular service for passkey (WebAuthn) registration and sign-in. It takes the browser's own option types, returns the browser's standard JSON response, and wraps each ceremony in an RxJS Observable that you can cancel. [Try the live demo](https://jonnyheavey.github.io/ngx-webauthn/).

## What it does and does not do

It does:

- Run `navigator.credentials.create()` and `get()` as cold Observables. Subscribing starts the ceremony; unsubscribing aborts it.
- Accept `PublicKeyCredentialCreationOptions` and `PublicKeyCredentialRequestOptions`, or their JSON forms (what a server sends), and return `RegistrationResponseJSON` and `AuthenticationResponseJSON`, ready to send back to the server.
- Fetch options from your server and run the ceremony in one call (`registerRemote`, `authenticateRemote`).
- Start passkey autofill (conditional mediation) and abort it when another ceremony starts.
- Turn browser failures into typed errors.
- Offer three presets (`passkey`, `externalSecurityKey`, `platformAuthenticator`) that build options from a short config.

It does not:

- Verify anything. A passkey login is only as safe as the server that checks the response. You need a server that issues challenges and verifies responses, for example with [`@simplewebauthn/server`](https://simplewebauthn.dev/docs/packages/server). The [demo backend](apps/webauthn-backend/README.md) is a working example.
- Make challenges or user handles. The server makes both (see [Rules every example follows](#rules-every-example-follows)).
- Store credentials, manage sessions or sign users in to your app.
- Work without a browser that supports WebAuthn. Use `isSupported()` or `getSupport()` to test first.

## Compatibility

| ngx-webauthn | Angular                               | RxJS   |
| ------------ | ------------------------------------- | ------ |
| 2.x          | 22                                    | ^7.8.1 |
| 1.x          | 21 (22 also satisfies its peer range) | ^7.8.1 |

This README documents the 2.x API. A 1.x install has a different API; see [Migrating from 1.0](#migrating-from-10).

The browser needs WebAuthn (`window.PublicKeyCredential` and `navigator.credentials`) and a secure context: HTTPS, or `localhost`. The library uses the browser's own `parse*FromJSON` and `toJSON()` where they exist and work, and converts the same fields itself where they do not, so `isSupported()` is true exactly where every input form works.

## Install

```bash
npm install ngx-webauthn
```

On Angular 21, install the 1.x line instead: `npm install ngx-webauthn@1`.

## Set up

Provide the library once, with your relying party. `id` is the domain that scopes your credentials; set it deliberately, because it decides which credentials a user can sign in with. When it is absent the browser uses the page's host.

```typescript
import { provideHttpClient } from '@angular/common/http';
import { ApplicationConfig } from '@angular/core';
import { provideWebAuthn } from 'ngx-webauthn';

export const appConfig: ApplicationConfig = {
  providers: [
    provideHttpClient(),
    provideWebAuthn({
      relyingParty: { name: 'Example', id: 'example.com' },
      // Only for registerRemote and authenticateRemote:
      remoteEndpoints: {
        registration: 'https://example.com/api/webauthn/register/options',
        authentication: 'https://example.com/api/webauthn/authenticate/options',
      },
    }),
  ],
};
```

The remote methods use your application's `HttpClient`, so interceptors you register with `provideHttpClient(withInterceptors(...))` apply to the options request. See [Configuration](#configuration) for the other settings.

## Rules every example follows

These come from the WebAuthn specification, and the examples below keep to them.

1. **The server makes the challenge** (WebAuthn Level 3, section 13.4.3). A challenge made in the browser proves nothing, because an attacker who controls the browser controls the challenge too. The server issues each challenge, accepts it once and verifies the response against it.
2. **The server makes the user handle** (`user.id`) (section 14.6.1). It is random, up to 64 bytes, stored with the account, and holds no personal data: not the username, not an email address.
3. **Send the whole response to the server.** Send the `RegistrationResponseJSON` or `AuthenticationResponseJSON` as it is. The server parses `attestationObject` and checks the signature itself. Never store a public key or credential id that the client names separately, because the client can send any value.
4. **Enforce user verification on the server.** See [User verification](#user-verification).

## Register a passkey

The shortest route is `registerRemote`. It posts the body you give it to your registration endpoint, treats the reply as `PublicKeyCredentialCreationOptionsJSON`, runs the ceremony and emits the response. You then send that response to your server.

```typescript
import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, switchMap } from 'rxjs';
import { WebAuthnService } from 'ngx-webauthn';

@Injectable({ providedIn: 'root' })
export class PasskeyService {
  private readonly webAuthn = inject(WebAuthnService);
  private readonly http = inject(HttpClient);

  register(username: string): Observable<{ verified: boolean }> {
    return this.webAuthn.registerRemote({ username }).pipe(switchMap((response) => this.http.post<{ verified: boolean }>('/api/webauthn/register/verify', { response })));
  }
}
```

To call your server yourself, fetch the options and pass them to `register`. A string `challenge` marks the options as JSON, and the library decodes them.

```typescript
register(username: string): Observable<{ verified: boolean }> {
  return this.http
    .post<PublicKeyCredentialCreationOptionsJSON>(
      '/api/webauthn/register/options',
      { username }
    )
    .pipe(
      switchMap((options) => this.webAuthn.register(options)),
      switchMap((response) =>
        this.http.post<{ verified: boolean }>(
          '/api/webauthn/register/verify',
          { response }
        )
      )
    );
}
```

## Sign in

```typescript
signIn(): Observable<{ verified: boolean; username?: string }> {
  return this.http
    .post<PublicKeyCredentialRequestOptionsJSON>(
      '/api/webauthn/authenticate/options',
      {}
    )
    .pipe(
      switchMap((options) => this.webAuthn.authenticate(options)),
      switchMap((response) =>
        this.http.post<{ verified: boolean; username?: string }>(
          '/api/webauthn/authenticate/verify',
          { response }
        )
      )
    );
}
```

`authenticateRemote()` does the first two steps through `remoteEndpoints.authentication`.

## Passkey autofill

With `mediation: 'conditional'` the browser offers the user's saved passkeys on an input marked `autocomplete="username webauthn"`. The request stays pending until the user picks one. Test support first.

```html
<input type="text" name="username" autocomplete="username webauthn" />
```

```typescript
import { Subscription, switchMap } from 'rxjs';
import { CeremonyAbortedError, WebAuthnService } from 'ngx-webauthn';

startAutofill(): Subscription {
  return this.http
    .post<PublicKeyCredentialRequestOptionsJSON>('/api/webauthn/authenticate/options', {})
    .pipe(
      switchMap((options) =>
        this.webAuthn.authenticate(options, { mediation: 'conditional' })
      ),
      switchMap((response) =>
        this.http.post('/api/webauthn/authenticate/verify', { response })
      )
    )
    .subscribe({
      next: (result) => console.log('Signed in', result),
      error: (error: unknown) => {
        // Starting any other ceremony aborts the pending autofill request.
        if (error instanceof CeremonyAbortedError) {
          return;
        }
        console.error(error);
      },
    });
}
```

Call `getSupport()` and start the request only when `isConditionalMediationAvailable` is true; the library does not check, and an unsupported browser rejects the request with its own error. The service keeps one conditional request. A second one aborts the first. A modal `register` or `authenticate` aborts it too, so **ignore `CeremonyAbortedError` on the autofill subscription**. It is the expected end of that request, not a failure. If you want the request back after the modal ceremony ends, start it again.

## Cancel a ceremony

Unsubscribing closes the browser prompt. To cancel from elsewhere, pass an `AbortSignal` in the second argument. An aborted signal errors the Observable with `CeremonyAbortedError`, and a signal that is already aborted at subscribe never reaches the browser.

```typescript
const controller = new AbortController();

this.webAuthn.authenticate(options, { signal: controller.signal }).subscribe({ error: (error) => console.log(error) });

controller.abort(); // errors with CeremonyAbortedError
```

In a component, `takeUntilDestroyed()` from `@angular/core/rxjs-interop` ends a ceremony when the component is destroyed.

## Presets and builders

A preset sets sensible defaults for a common case. The builders turn a short config into native options, which you pass to `register` or `authenticate`. The builders do not call the server: the `challenge` and the `userId` come from it.

| Preset                  | Credential                                                | Resident key | User verification |
| ----------------------- | --------------------------------------------------------- | ------------ | ----------------- |
| `passkey`               | Synced or device-bound; platform or cross-platform        | required     | preferred         |
| `externalSecurityKey`   | Hardware key as a second factor; cross-platform           | discouraged  | preferred         |
| `platformAuthenticator` | Made by the device's built-in authenticator (it may sync) | required     | required          |

```typescript
interface ServerChallenge {
  challenge: string; // base64url, made by the server
  userId: string; // base64url, random, made by the server
}

register(username: string, server: ServerChallenge): Observable<RegistrationResponseJSON> {
  const options = this.webAuthn.buildRegistrationOptions({
    preset: 'passkey',
    username,
    userId: server.userId,
    challenge: server.challenge,
  });
  return this.webAuthn.register(options);
}

signIn(challenge: string): Observable<AuthenticationResponseJSON> {
  const options = this.webAuthn.buildAuthenticationOptions({
    preset: 'passkey',
    challenge,
  });
  return this.webAuthn.authenticate(options);
}
```

Each field resolves as the call's own value, then the preset, then the service default from `provideWebAuthn`. A per-call override changes only that call's options. The presets are exported (`PASSKEY_PRESET`, `EXTERNAL_SECURITY_KEY_PRESET`, `PLATFORM_AUTHENTICATOR_PRESET`) so you can read what each sets.

A builder throws `InvalidOptionsError` when `userId` or `challenge` is missing or empty, `username` is empty, or the preset name is unknown. `userId` and `challenge` are base64url strings or `BufferSource`. Built authentication options carry `rpId` from `relyingParty.id`.

## User verification

User verification (`userVerification: 'required'`) asks the authenticator to check the user with a PIN or biometric. It is a request. A browser or authenticator can ignore it, and a client can lie about what happened. The only enforcement is on the server: check the UV flag in the `authenticatorData` of every response, and reject a response where it is clear. With `@simplewebauthn/server`, pass `requireUserVerification: true` to the verify call.

Set the request through `defaultAuthenticatorSelection.userVerification` in `provideWebAuthn`, or per call. The `platformAuthenticator` preset requests `required`, and the other two request `preferred`.

## Check support

```typescript
this.webAuthn.getSupport().subscribe((support) => {
  console.log(support.isSupported);
  console.log(support.isPlatformAuthenticatorAvailable);
  console.log(support.isConditionalMediationAvailable);
});
```

`isSupported()` is a synchronous check of the base API.

## Handle errors

Every error the library gives is a `WebAuthnError` with a `type` (`WebAuthnErrorType`), a `message` and the original value as `cause`. Ceremony errors reach the Observable's error channel, including a synchronous throw from the browser. A bad argument to `register` or `authenticate` errors there too, not at the call.

```typescript
import { AuthenticatorError, CeremonyNotAllowedError, WebAuthnError } from 'ngx-webauthn';

this.webAuthn.register(options).subscribe({
  error: (error: unknown) => {
    if (error instanceof CeremonyNotAllowedError) {
      // Offer to try again.
    } else if (error instanceof AuthenticatorError) {
      // For example, this authenticator already holds a credential here.
    } else if (error instanceof WebAuthnError) {
      console.error(error.type, error.message, error.cause);
    }
  },
});
```

| Error                         | What it means                                                                                                                                                      |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `CeremonyNotAllowedError`     | The browser rejected with `NotAllowedError`. See the note below                                                                                                    |
| `CeremonyAbortedError`        | The ceremony was aborted: by `AbortError`, the caller's `signal`, or a newer ceremony                                                                              |
| `CeremonyAlreadyPendingError` | The browser rejected with `OperationError`, which Chrome gives when another WebAuthn request is already pending. Let that request end, or abort it, then try again |
| `AuthenticatorError`          | The authenticator already holds a credential for the account, is in an invalid state, or returned no credential                                                    |
| `UnsupportedOperationError`   | WebAuthn is missing, or the browser does not support the operation                                                                                                 |
| `WebAuthnSecurityError`       | A security check failed: check the origin, the relying party id and HTTPS                                                                                          |
| `WebAuthnTimeoutError`        | The browser reported a timeout, or the options request timed out                                                                                                   |
| `InvalidOptionsError`         | A bad option or builder config, a malformed base64url field, a missing remote endpoint, or an `HttpClient` provided as `null`                                      |
| `RemoteEndpointError`         | The options request failed; `error.context` holds the URL, the status and the operation                                                                            |
| `InvalidRemoteOptionsError`   | The server's options are not an object with a string `challenge`, or cannot be parsed                                                                              |
| `WebAuthnError`               | The base class, with type `UNKNOWN` for a failure that no other class covers                                                                                       |

**`CeremonyNotAllowedError` is a catch-all.** The specification gives `NotAllowedError` for a dismissed prompt, a timeout, a policy block and other reasons alike, and deliberately does not say which, so that a page cannot learn what the user did. The library cannot tell "the user cancelled" from the rest. Do not show "you cancelled"; say that the operation did not go ahead and offer to try again.

## Configuration

`provideWebAuthn(config)` takes one object. Only `relyingParty` is required.

| Field                                    | Default                             | Purpose                                                                                                           |
| ---------------------------------------- | ----------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `relyingParty`                           | none, required                      | `{ name, id? }`, a `PublicKeyCredentialRpEntity`                                                                  |
| `defaultTimeout`                         | `60000`                             | Ceremony timeout in milliseconds                                                                                  |
| `defaultAlgorithms`                      | ES256, then RS256                   | `pubKeyCredParams` for registration                                                                               |
| `defaultAttestation`                     | `'none'`                            | Attestation conveyance preference                                                                                 |
| `defaultAuthenticatorSelection`          | `{ userVerification: 'preferred' }` | Its `userVerification` is also the default for built authentication options                                       |
| `remoteEndpoints.registration`           | none                                | Absolute URL of the registration options endpoint                                                                 |
| `remoteEndpoints.authentication`         | none                                | Absolute URL of the authentication options endpoint                                                               |
| `remoteEndpoints.requestOptions.timeout` | `10000`                             | Network timeout in milliseconds for the options request, apart from the ceremony's; `0` fails the request at once |

## Demo

The [live demo](https://jonnyheavey.github.io/ngx-webauthn/) runs a local simulation: the browser makes the challenge and nothing verifies the result, so it shows no "verified" state. On GitHub Pages that is the only mode. To see the full flow, run the demo and the demo backend on localhost; the backend issues challenges and verifies signatures, and the demo shows success only after it does.

```bash
npm run backend:start   # terminal 1: the demo backend on http://localhost:3001
npx nx serve demo       # terminal 2: the demo on http://localhost:4200
```

See the [demo README](apps/demo/README.md) and the [backend README](apps/webauthn-backend/README.md). The backend keeps everything in memory, requests user verification as `preferred` without requiring it, and is not for production.

## Migrating from 1.0

2.0 changes the public API. Each row is one change.

| 1.0.0                                                                      | 2.0                                                                                                                                                       |
| -------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `register(config)` with a preset config                                    | `register(service.buildRegistrationOptions(config))`                                                                                                      |
| `authenticate(config)` with a preset config                                | `authenticate(service.buildAuthenticationOptions(config))`                                                                                                |
| `RegistrationResponse`, `AuthenticationResponse`                           | `RegistrationResponseJSON`, `AuthenticationResponseJSON`; send the whole object to the server                                                             |
| `credentialId` on the result                                               | `id` on the result                                                                                                                                        |
| `rawResponse.*` on the result                                              | `response.*` on the result                                                                                                                                |
| `RegisterConfig.userId` optional                                           | Required                                                                                                                                                  |
| `AuthenticateConfig.username`                                              | Removed                                                                                                                                                   |
| `enforceUserVerification`                                                  | Removed; set `defaultAuthenticatorSelection.userVerification`, and check the UV flag on the server                                                        |
| `provideWebAuthn(relyingParty, config)` returns `Provider[]`               | `provideWebAuthn({ relyingParty, ...config })` returns `EnvironmentProviders`; it cannot go in a component's `providers` or be spread into a `Provider[]` |
| `createWebAuthnConfig(relyingParty, overrides)`                            | `createWebAuthnConfig({ relyingParty, ...overrides })`, one config object                                                                                 |
| `DEFAULT_WEBAUTHN_CONFIG` is a plain object with `enforceUserVerification` | Deeply frozen, without `enforceUserVerification`; code that changes it throws in strict mode                                                              |
| `RelyingPartyConfig`                                                       | Removed; `relyingParty` is a `PublicKeyCredentialRpEntity`                                                                                                |
| `UserCancelledError`                                                       | `CeremonyNotAllowedError`, which also covers a timeout and a policy block                                                                                 |
| `TimeoutError`, `SecurityError`                                            | `WebAuthnTimeoutError`, `WebAuthnSecurityError`                                                                                                           |
| `NetworkError`                                                             | Removed                                                                                                                                                   |
| `WebAuthnErrorType.USER_CANCELLED`, `NETWORK_ERROR`                        | Removed; `NOT_ALLOWED`, `ABORTED` and `ALREADY_PENDING` added. The enum is now exported                                                                   |
| A DOM `OperationError` gives a `WebAuthnError` of type `UNKNOWN`           | `CeremonyAlreadyPendingError`, type `ALREADY_PENDING`                                                                                                     |
| `error.originalError`                                                      | Deprecated; read `error.cause`                                                                                                                            |
| `WebAuthnSupport.supportedTransports`                                      | Removed; `isConditionalMediationAvailable` added                                                                                                          |
| The ceremony starts when the method is called                              | The ceremony starts on subscribe; unsubscribing aborts it                                                                                                 |
| Remote methods throw when the endpoint is missing                          | They error on the Observable                                                                                                                              |
| Angular 21 or 22                                                           | Angular 22                                                                                                                                                |

Five behaviours that changed without a type change:

- The user handle is no longer the username. It is required, and the server makes it.
- Built authentication options carry `rpId`, and a per-call `authenticatorSelection` no longer changes later calls.
- `authenticateRemote` accepts options that name the `hybrid` transport, and any enum value the library has not seen.
- With a preset, `defaultAuthenticatorSelection` from the service configuration now fills the fields the preset leaves unset.
- `remoteEndpoints.requestOptions.timeout: 0` no longer means the 10-second default. The options request times out at once; leave the field out to get 10 seconds.

## Development

```bash
npm ci
npx nx run-many -t lint test build
```

See [CONTRIBUTING.md](CONTRIBUTING.md) to propose a change. The project is released under the [MIT licence](LICENSE).

## Resources

- [Web Authentication Level 3](https://w3c.github.io/webauthn/)
- [MDN: Web Authentication API](https://developer.mozilla.org/en-US/docs/Web/API/Web_Authentication_API)
- [passkeys.dev](https://passkeys.dev/)
