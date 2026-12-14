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

A verify route answers a failure with status 400 and `{ "verified": false, "error" }`. Other 400 answers carry `{ "error" }`. Extra fields in a request body are ignored.

## What it does

- The server generates every challenge and keeps it for `CHALLENGE_TTL_MS`. A verify route reads the challenge from the response's `clientDataJSON`, removes it from the store, and rejects the request when the challenge is unknown, expired, already used, or issued for the other ceremony. A challenge is used up even when the verification that follows fails.
- Registration verifies the challenge, origin and RP id with `verifyRegistrationResponse`, requests no attestation (`none`), and stores the credential id, public key, counter and transports. A username that is registered again gets another credential under the same user handle.
- The user handle is 32 random bytes. The server makes it for a username with no stored credential, and keeps it with the user's first verified credential. The handle goes into the challenge the options call issues. A username that already has an account always gets that account's handle. When two options calls were made for a username before it had an account, only the first registration to complete is accepted; the other is refused with 400 and the client must ask for new options, so every stored credential is stored with the handle its authenticator was given. The handle is not the username.
- Authentication looks the credential up by `response.id`, rejects the response when it carries a `userHandle` that is not the handle of the account that owns the credential (WebAuthn Level 3, section 7.2, step 6), and does not reject a response with no `userHandle`; step 6 also requires the handle to be present when the user was not identified before the ceremony, and this demo backend does not enforce that part. It then verifies the signature, challenge, origin, RP id and signature counter with `verifyAuthenticationResponse`, and stores the new counter. A counter that does not advance is rejected when the stored or the reported counter is non-zero.
- With a `credentialId`, the authentication options list only that credential, with its transports, whatever `username` the body carries. An unknown `credentialId` is refused with 404 `{ "error" }`, and one that is not a string with 400.
- With no `credentialId` and a known `username`, the authentication options list that user's credentials in `allowCredentials`. With neither, or an unknown `username`, the list is empty and the browser offers any discoverable credential.
- User verification is requested as `preferred` and is not required.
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
