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

| Command                              | What it does                                             |
| ------------------------------------ | -------------------------------------------------------- |
| `npx nx format:check --all`          | Check formatting, as CI does                             |
| `npx nx run-many -t lint build`      | Lint and build every project, as CI does                 |
| `npx nx run-many -t test --coverage` | Test every project; the library has a coverage threshold |
| `npx nx test ngx-webauthn`           | Run the library's Jest tests                             |
| `npx nx lint ngx-webauthn`           | Lint the library                                         |
| `npx nx build ngx-webauthn`          | Build the library into `dist/libs/ngx-webauthn`          |
| `npx nx serve demo`                  | Serve the demo app                                       |
| `npx nx serve webauthn-backend`      | Run the demo backend                                     |
| `npx nx e2e demo-e2e`                | Run the browser journey                                  |
| `npx nx format:write --all`          | Format the files                                         |

CI runs the first three commands, in that order, on every pull request. A pull request needs them green. Use the Nx format command, not `npx prettier --check .`: Prettier also reads untracked and ignored files, which CI never sees.

The browser journey runs in its own CI job. It starts the demo on port 4200 and the backend on port 3001, so both ports must be free; install the browser once with `npx playwright install chromium`.

### Commit messages

Commits follow [Conventional Commits](https://www.conventionalcommits.org/). The type and scope decide where the change appears in the changelog.

- Types: `feat`, `fix`, `docs`, `refactor`, `test`, `chore`, `ci` and `style`.
- Scopes: `ngx-webauthn`, `demo`, `backend` and `release`. The `release` scope covers changes to the release tooling and the release commit Nx writes. Any other change to the workspace has no scope.
- A commit that breaks the library's public API carries `!` after the type and scope, for example `feat(ngx-webauthn)!: remove the old preset names`, and a `BREAKING CHANGE:` footer that says what to change.

## Release

Only the maintainer releases. The release is a manual GitHub Actions workflow, `.github/workflows/release.yml`. No push, tag or merge starts it.

1. Start the Release workflow from the Actions tab, on `main`. On any other branch, the workflow skips its only job, so nothing runs.
2. Read the dry run. It runs the CI checks (`nx format:check --all`, `nx run-many -t lint build`, `nx run-many -t test --coverage`), then shows the version, the changelog entry, the tag and the GitHub release that Nx would create. It changes and publishes nothing.
3. Start it again with `dry-run` off to publish.

The `dry-run` input is on by default, so the first run publishes nothing.

The dry run does not preview the npm publish of the new version. A dry run writes no version bump, so it builds the version already in `libs/ngx-webauthn/package.json` and dry-runs the publish of that version. If npm already has that version, Nx reports that it skipped the package.

To dry-run the release steps locally, run `npm run release:dry-run`. It does not run the CI checks.

Never run `nx release` or one of its subcommands locally without `--dry-run`. For example, without `--dry-run`, `nx release changelog <version>` commits, tags, pushes and creates the GitHub release.

A real run does these steps, in order:

1. Runs the same CI checks and stops if one fails.
2. Runs `nx release --projects=ngx-webauthn --skip-publish`. This derives the version from the conventional commits since the last `ngx-webauthn@<version>` tag, updates `libs/ngx-webauthn/package.json`, writes `CHANGELOG.md`, commits, tags, pushes to `main` and creates the GitHub release.
3. Builds the library at the new version with `nx run ngx-webauthn:build`.
4. Publishes `dist/libs/ngx-webauthn` to npm with `nx release publish --projects=ngx-webauthn`.

If step 3 or 4 fails, the release commit, the tag and the GitHub release from step 2 already exist.

The version bump comes from the commit messages (see above), so a breaking change must carry `!` or a `BREAKING CHANGE:` footer to produce a major release.

The workflow publishes `ngx-webauthn` to npm with [trusted publishing](https://docs.npmjs.com/trusted-publishers), so there is no `NPM_TOKEN` secret. The maintainer registers the repo and `release.yml` as a trusted publisher on npmjs.com once, before the first publish. The workflow pushes the release commit to `main` with the workflow token, so `main` must allow that push.

Nx release writes the new entry in `CHANGELOG.md` and the GitHub release from the commits since the last `ngx-webauthn@<version>` tag. Do not edit `CHANGELOG.md` by hand for an unreleased version.

## Licence

By contributing, you agree that your contributions are licensed under the [MIT licence](LICENSE).
