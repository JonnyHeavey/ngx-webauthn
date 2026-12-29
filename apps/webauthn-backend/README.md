# Demo backend

An Express server that the demo uses in its backend mode. It issues WebAuthn options and verifies the responses with [`@simplewebauthn/server`](https://simplewebauthn.dev/docs/packages/server). It is a demo: it keeps everything in memory, has no accounts or sessions, and does not belong in production.

## Run

```bash
npm run backend:start   # nx serve webauthn-backend
npm run backend:dev     # restarts on a change under apps/webauthn-backend/src
npx nx test webauthn-backend
```

The server listens on `http://localhost:3001`. The packages it needs are root `devDependencies`.

## Settings

Environment variables, all optional:

| Variable           | Default                                    |
| ------------------ | ------------------------------------------ |
| `HOST`             | `localhost`                                |
| `PORT`             | `3001`                                     |
| `RP_NAME`          | `WebAuthn Demo`                            |
| `RP_ID`            | `localhost`                                |
| `ORIGIN`           | `http://localhost:4200`                    |
| `CORS_ORIGINS`     | comma-separated list; defaults to `ORIGIN` |
| `CHALLENGE_TTL_MS` | `300000` (5 minutes)                       |

`ORIGIN` is the only origin whose pages can complete a ceremony.

## Routes

| Route                                     | Body                                            | Answer                                   |
| ----------------------------------------- | ----------------------------------------------- | ---------------------------------------- |
| `GET /api/health`                         |                                                 | `{ "status": "ok" }`                     |
| `POST /api/webauthn/register/options`     | `{ username, displayName? }`                    | `PublicKeyCredentialCreationOptionsJSON` |
| `POST /api/webauthn/register/verify`      | `{ response }`, a `RegistrationResponseJSON`    | `{ "verified": true }`                   |
| `POST /api/webauthn/authenticate/options` | `{ username?, credentialId? }`                  | `PublicKeyCredentialRequestOptionsJSON`  |
| `POST /api/webauthn/authenticate/verify`  | `{ response }`, an `AuthenticationResponseJSON` | `{ "verified": true, "username" }`       |

Both register routes answer 409 for a username that already has a passkey: `{ "error" }` from `register/options`, `{ "verified": false, "error" }` from `register/verify`. A verify route answers any other failure with status 400 and `{ "verified": false, "error" }`. Other 400 answers carry `{ "error" }`. Extra fields in a request body are ignored.

## What it does

- The server generates every challenge and keeps it for `CHALLENGE_TTL_MS`. A verify route reads the challenge from the response's `clientDataJSON`, removes it from the store, and rejects the request when the challenge is unknown, expired, already used, or issued for the other ceremony. A challenge is used up even when the verification that follows fails.
- Registration verifies the challenge, origin, RP id and user verification with `verifyRegistrationResponse`, requests no attestation (`none`), and stores the credential id, public key, counter and transports.
- A username holds one passkey. `register/verify` checks this as well as `register/options`, so options issued earlier do not get around the rule. This backend has no session, so without the rule anyone who knows a username could add their own passkey to the account and sign in as that user. A real app adds further passkeys only from an authenticated session.
- The user handle is 32 random bytes and is not the username. The server makes it for each `register/options` call, keeps it with the challenge, and stores it with the passkey once the registration verifies. When two options calls were made for a username before it had a passkey, only the first registration to complete is accepted, so the stored handle is the one its authenticator was given.
- Authentication looks the credential up by `response.id`, rejects the response when it carries a `userHandle` that is not the handle of the account that owns the credential (WebAuthn Level 3, section 7.2, step 6), and does not reject a response with no `userHandle`; step 6 also requires the handle to be present when the user was not identified before the ceremony, and this demo backend does not enforce that part. It then verifies the signature, challenge, origin, RP id, user verification and signature counter with `verifyAuthenticationResponse`, and stores the new counter. A counter that does not advance is rejected when the stored or the reported counter is non-zero.
- With a `credentialId`, the authentication options list only that credential, with its transports, whatever `username` the body carries. An unknown `credentialId` is refused with 404 `{ "error": "Unknown credentialId" }`, which the demo matches to explain the refusal, and one that is not a string with 400.
- With no `credentialId` and a known `username`, the authentication options list that user's credentials in `allowCredentials`. With neither, or an unknown `username`, the list is empty and the browser offers any discoverable credential.
- User verification is required. Both options routes request it as `required`, and both verify routes reject a response whose user-verified (UV) flag is clear. An authenticator that cannot verify the user, with a PIN or biometric for example, cannot register or sign in.
- A restart clears all challenges, users and credentials.

## Layout

```
src/main.ts              starts the server
src/app.ts               builds the Express app
src/config.ts            reads the environment
src/routes.ts            the five routes
src/challenge-store.ts   issue, consume once, expire
src/credential-store.ts  users and credentials
src/webauthn.ts          calls @simplewebauthn/server
src/testing/             a software authenticator for the tests
```

The tests sign real registration and authentication responses with a software authenticator (`src/testing/software-authenticator.ts`), so the verification runs against valid and tampered signatures.
