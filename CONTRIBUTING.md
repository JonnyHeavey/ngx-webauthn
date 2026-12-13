# Contributing

Thank you for helping with ngx-webauthn. Bug reports, fixes, documentation and feature proposals are all welcome. Report a bug or propose a feature in the [issue tracker](https://github.com/JonnyHeavey/ngx-webauthn/issues).

A good bug report has a short summary, the steps to reproduce, what you expected, and what happened instead.

## Set up

The repo is an Nx workspace with the library (`libs/ngx-webauthn`), a demo app (`apps/demo`) and a demo backend (`apps/webauthn-backend`). It needs the Node version in `.nvmrc`.

```bash
nvm use
npm ci
```

## Change the code

1. Fork the repo and create your branch from `main`.
2. Make your change. A change to library behaviour comes with a test, and a change to the public API comes with an update to `README.md`.
3. Run the checks below until they pass.
4. Open a pull request against `main` and describe the change. Link the issue it addresses.

### Commands

| Command                              | What it does                                    |
| ------------------------------------ | ----------------------------------------------- |
| `npx nx run-many -t lint test build` | Lint, test and build every project              |
| `npx nx test ngx-webauthn`           | Run the library's Jest tests                    |
| `npx nx lint ngx-webauthn`           | Lint the library                                |
| `npx nx build ngx-webauthn`          | Build the library into `dist/libs/ngx-webauthn` |
| `npx nx serve demo`                  | Serve the demo app                              |
| `npx nx serve webauthn-backend`      | Run the demo backend                            |
| `npx prettier --check .`             | Check formatting                                |
| `npx prettier --write .`             | Format the files                                |

### Commit messages

Commits follow [Conventional Commits](https://www.conventionalcommits.org/). The type and scope decide where the change appears in the changelog.

- Types: `feat`, `fix`, `docs`, `refactor`, `test`, `chore`, `ci` and `style`.
- Scopes: `ngx-webauthn`, `demo` and `backend`. A change to the workspace has no scope.
- A commit that breaks the library's public API carries `!` after the type and scope, for example `feat(ngx-webauthn)!: remove the old preset names`, and a `BREAKING CHANGE:` footer that says what to change.

## Release

Only the maintainer releases. The release is a manual GitHub Actions workflow, `.github/workflows/release.yml`. No push, tag or merge starts it.

1. Start the Release workflow from the Actions tab, on `main`.
2. Read the dry run.
3. Start it again with `dry-run` off to publish.

The `dry-run` input is on by default, so the first run publishes nothing.

The workflow publishes `ngx-webauthn` to npm with [trusted publishing](https://docs.npmjs.com/trusted-publishers), so there is no `NPM_TOKEN` secret. The maintainer registers the repo and `release.yml` as a trusted publisher on npmjs.com once, before the first publish.

Nx release writes the new entry in `CHANGELOG.md` and the GitHub release from the commits since the last `ngx-webauthn@<version>` tag. Do not edit `CHANGELOG.md` by hand for an unreleased version.

## Licence

By contributing, you agree that your contributions are licensed under the [MIT licence](LICENSE).
