# 2.0.0 (2026-12-29)

### 🚀 Features

- ⚠️  **ngx-webauthn:** map OperationError to CeremonyAlreadyPendingError ([4ad12de](https://github.com/JonnyHeavey/ngx-webauthn/commit/4ad12de))
- **ngx-webauthn:** resolve HttpClient on the first remote call and settle the export list ([5381748](https://github.com/JonnyHeavey/ngx-webauthn/commit/5381748))
- ⚠️  **ngx-webauthn:** take one config object in provideWebAuthn and createWebAuthnConfig ([e6fd83e](https://github.com/JonnyHeavey/ngx-webauthn/commit/e6fd83e))
- ⚠️  **ngx-webauthn:** add passkey autofill and report conditional mediation support ([bd8dfaf](https://github.com/JonnyHeavey/ngx-webauthn/commit/bd8dfaf))
- ⚠️  **ngx-webauthn:** make each ceremony a cold Observable that aborts on unsubscribe ([a8a4582](https://github.com/JonnyHeavey/ngx-webauthn/commit/a8a4582))
- ⚠️  **ngx-webauthn:** map every ceremony failure through toWebAuthnError ([84ca913](https://github.com/JonnyHeavey/ngx-webauthn/commit/84ca913))
- ⚠️  **ngx-webauthn:** return AuthenticationResponseJSON from authenticate ([eeb8ef3](https://github.com/JonnyHeavey/ngx-webauthn/commit/eeb8ef3))
- ⚠️  **ngx-webauthn:** return RegistrationResponseJSON from register ([9784053](https://github.com/JonnyHeavey/ngx-webauthn/commit/9784053))
- ⚠️  **ngx-webauthn:** require angular 22 ([f9b7ae7](https://github.com/JonnyHeavey/ngx-webauthn/commit/f9b7ae7))

### 🩹 Fixes

- **ngx-webauthn:** reject an empty challenge in the options builders ([a7d8a47](https://github.com/JonnyHeavey/ngx-webauthn/commit/a7d8a47))
- **ngx-webauthn:** forward the caller's signal where AbortSignal.any is missing ([5df4065](https://github.com/JonnyHeavey/ngx-webauthn/commit/5df4065))
- ⚠️  **ngx-webauthn:** report a missing remote endpoint on the Observable ([c7d3d72](https://github.com/JonnyHeavey/ngx-webauthn/commit/c7d3d72))
- **ngx-webauthn:** keep the type of ceremony errors in the remote methods ([eeb5c02](https://github.com/JonnyHeavey/ngx-webauthn/commit/eeb5c02))
- **ngx-webauthn:** accept any server options the browser can parse in the remote methods ([f012d26](https://github.com/JonnyHeavey/ngx-webauthn/commit/f012d26))
- **ngx-webauthn:** parse JSON options where the browser has no JSON parser ([6ccef19](https://github.com/JonnyHeavey/ngx-webauthn/commit/6ccef19))
- ⚠️  **ngx-webauthn:** register and authenticate take only browser options ([1f999b1](https://github.com/JonnyHeavey/ngx-webauthn/commit/1f999b1))
- ⚠️  **ngx-webauthn:** remove enforceUserVerification and resolve options in one order ([b774840](https://github.com/JonnyHeavey/ngx-webauthn/commit/b774840))
- ⚠️  **ngx-webauthn:** require userId and never derive it from the username ([1313137](https://github.com/JonnyHeavey/ngx-webauthn/commit/1313137))
- **ngx-webauthn:** set rpId on authentication options built from a config ([ce7d226](https://github.com/JonnyHeavey/ngx-webauthn/commit/ce7d226))
- **ngx-webauthn:** keep per-call authenticatorSelection out of the shared defaults ([493d43d](https://github.com/JonnyHeavey/ngx-webauthn/commit/493d43d))

### ⚠️  Breaking Changes

- **ngx-webauthn:** map OperationError to CeremonyAlreadyPendingError  ([4ad12de](https://github.com/JonnyHeavey/ngx-webauthn/commit/4ad12de))
  a DOM OperationError from a ceremony, which 1.0.0 gave as
  a WebAuthnError of type UNKNOWN, now arrives as CeremonyAlreadyPendingError
  with type ALREADY_PENDING. Code that matched UNKNOWN for it must match the
  new class or type; an exhaustive switch over WebAuthnErrorType needs a case
  for ALREADY_PENDING.
- **ngx-webauthn:** take one config object in provideWebAuthn and createWebAuthnConfig  ([e6fd83e](https://github.com/JonnyHeavey/ngx-webauthn/commit/e6fd83e))
  provideWebAuthn(relyingParty, config) is now
  provideWebAuthn({ relyingParty, ...config }), and it returns
  EnvironmentProviders instead of Provider[]. createWebAuthnConfig takes the
  same single object. The RelyingPartyConfig type is removed; use
  PublicKeyCredentialRpEntity.
- **ngx-webauthn:** add passkey autofill and report conditional mediation support  ([bd8dfaf](https://github.com/JonnyHeavey/ngx-webauthn/commit/bd8dfaf))
  WebAuthnSupport.supportedTransports is removed, and
  WebAuthnSupport.isConditionalMediationAvailable is added.
- **ngx-webauthn:** make each ceremony a cold Observable that aborts on unsubscribe  ([a8a4582](https://github.com/JonnyHeavey/ngx-webauthn/commit/a8a4582))
  the ceremony starts on subscribe, not when the method
  is called, and unsubscribing aborts it.
- **ngx-webauthn:** map every ceremony failure through toWebAuthnError  ([84ca913](https://github.com/JonnyHeavey/ngx-webauthn/commit/84ca913))
  UserCancelledError is renamed CeremonyNotAllowedError
  (NotAllowedError no longer implies the user cancelled) and its
  WebAuthnErrorType USER_CANCELLED becomes NOT_ALLOWED. CeremonyAbortedError
  is added for AbortError (type ABORTED). TimeoutError is renamed
  WebAuthnTimeoutError and SecurityError is renamed WebAuthnSecurityError.
  NetworkError, its NETWORK_ERROR type and WebAuthnError.fromDOMException
  are removed. originalError is deprecated; read cause.
- **ngx-webauthn:** return AuthenticationResponseJSON from authenticate  ([eeb8ef3](https://github.com/JonnyHeavey/ngx-webauthn/commit/eeb8ef3))
  authenticate() and authenticateRemote() emit
  AuthenticationResponseJSON (id, rawId, type, response, clientExtensionResults)
  instead of AuthenticationResponse. AuthenticationResponse and
  WebAuthnAuthenticationResult are no longer exported; send the whole response
  object to your server.
- **ngx-webauthn:** return RegistrationResponseJSON from register  ([9784053](https://github.com/JonnyHeavey/ngx-webauthn/commit/9784053))
  register() and registerRemote() emit RegistrationResponseJSON
  (id, rawId, type, response, clientExtensionResults) instead of
  RegistrationResponse. RegistrationResponse and WebAuthnRegistrationResult are
  no longer exported; send the whole response object to your server.
- **ngx-webauthn:** report a missing remote endpoint on the Observable  ([c7d3d72](https://github.com/JonnyHeavey/ngx-webauthn/commit/c7d3d72))
  registerRemote and authenticateRemote no longer throw
  when the endpoint is missing; they return an Observable that errors with
  InvalidOptionsError. The types RemoteRegistrationRequest and
  RemoteAuthenticationRequest are removed; use the payload type directly.
- **ngx-webauthn:** register and authenticate take only browser options  ([1f999b1](https://github.com/JonnyHeavey/ngx-webauthn/commit/1f999b1))
  register(config) and authenticate(config) no longer
  accept a preset config. Call
  register(service.buildRegistrationOptions(config)) and
  authenticate(service.buildAuthenticationOptions(config)); the builders
  throw InvalidOptionsError synchronously. The RegisterInput and
  AuthenticateInput types are removed.
- **ngx-webauthn:** remove enforceUserVerification and resolve options in one order  ([b774840](https://github.com/JonnyHeavey/ngx-webauthn/commit/b774840))
  WebAuthnConfig.enforceUserVerification is removed. Set
  defaultAuthenticatorSelection.userVerification to choose the default
  user verification for both ceremonies, and check the UV flag on the
  server. AuthenticateConfig.username, which the library never read, is
  removed. With a preset, the service's defaultAuthenticatorSelection now
  fills the fields the preset does not set.
- **ngx-webauthn:** require userId and never derive it from the username  ([1313137](https://github.com/JonnyHeavey/ngx-webauthn/commit/1313137))
  RegisterConfig.userId is required. Pass a random user
  handle that your server generates and stores with the account, as a
  base64url string or as bytes; the username is no longer used as the
  handle.
- **ngx-webauthn:** require angular 22  ([f9b7ae7](https://github.com/JonnyHeavey/ngx-webauthn/commit/f9b7ae7))
  ngx-webauthn now requires Angular 22. Apps on Angular
  21 stay on ngx-webauthn 1.x.

### ❤️ Thank You

- Jonny Heavey

## 1.0.0 (2025-12-29)

### Added

- Initial library release

### ❤️ Thank You

- Jonny Heavey

## 0.9.0 (2025-12-27)

### 🚀 Features

- hybrid transport detection ([a25a51b](https://github.com/JonnyHeavey/ngx-webauthn/commit/a25a51b))

### 🩹 Fixes

- reduce public api to intended symbols ([88c4a8b](https://github.com/JonnyHeavey/ngx-webauthn/commit/88c4a8b))

### ❤️ Thank You

- Jonny Heavey

## 0.8.0 (2025-12-25)

This was a version bump only for ngx-webauthn to align it with other projects, there were no code changes.

## 0.6.0 (2025-12-25)

- Upgrade to Angular 21. The peer range of `@angular/core` and `@angular/common` becomes `^21.0.0 || ^22.0.0`.

This version has a git tag but no GitHub release.

## 0.5.0 (2025-12-25)

This version is on npm. It has no git tag and no GitHub release, so this entry has no change list.

## 0.4.0 (2025-09-15)

This was a version bump only for ngx-webauthn to align it with other projects, there were no code changes.

The GitHub release carries the text above. The commits between the 0.3.0 and 0.4.0 tags also adopt type imports, refactor array buffer creation, remove the beta notice, and widen the peer range of `@angular/core` and `@angular/common` to `^20.0.0 || ^21.0.0`.

## 0.3.0 (2025-08-04)

- `challenge` is required in the register and authenticate configs, and the library no longer generates one. The challenge comes from the server as a base64url string or a `Uint8Array`.

This version has a git tag but no GitHub release.

## 0.2.0 (2025-07-14)

- Add `registerRemote` and `authenticateRemote`, which fetch the options from a server endpoint and run the ceremony.

This version has a git tag but no GitHub release.

## 0.1.0 (2025-07-13)

- Rename the presets, expand the documentation, and deploy the demo app to GitHub Pages.

This version has a git tag but no GitHub release.

## 0.0.2 (2025-07-08)

- First version published to npm.

This version has a git tag but no GitHub release.
