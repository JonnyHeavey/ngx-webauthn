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
