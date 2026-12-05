# Contributing to Loom

Loom is an early-stage project, and contributions of every size are useful. Bug reports, documentation fixes, tests, accessibility work, translations and code are welcome.

For a substantial feature or a behavior change, open an issue first so the approach can be discussed. Small fixes can go straight to a pull request.

## Find something to work on

- Browse issues labelled [`good first issue`](https://github.com/monabji/Loom/labels/good%20first%20issue) for a scoped task.
- Browse [`help wanted`](https://github.com/monabji/Loom/labels/help%20wanted) for larger work where a maintainer would welcome help.
- Read [ROADMAP.md](ROADMAP.md) for the areas that need work.
- Ask in [GitHub Discussions](https://github.com/monabji/Loom/discussions) before starting a large change.

Comment on an issue when you start so work does not overlap. If you cannot finish, say so and leave the issue open for someone else.

## Set up a development copy

1. Fork the repository and clone your fork.
2. Install Node.js `^22.13.0`, `^24.0.0` or `>=26.0.0`, with npm 11 or newer. Node.js 26.7.0 and npm 11.19.0 match CI.
3. Run `npm ci`, then `npm run dev`.
4. Create a project, open a folder or try one of the synthetic examples under `examples/`.

PDF builds need a local TeX installation with `latexmk`. On Linux x86_64 you can install a user-local toolchain with `npm run setup:latex`. OpenCode and Codex are optional and need their own installation and authentication. See [README.md](README.md#build-from-source).

## Make a change

- Branch from `staging`, not `main`. Use a short name such as `fix/pdf-scroll` or `feat/history-search`.
- Keep the change focused. Separate unrelated fixes into separate pull requests.
- Follow the existing TypeScript, SolidJS, Electron and formatting conventions.
- Keep native operations behind the validated contracts in `src/contracts`. Preserve ordinary source files, unsaved work and recovery data.
- Use synthetic fixtures. Do not include personal manuscripts, credentials, private agent transcripts or confidential logs in issues, tests or screenshots.
- Add or update tests when behavior changes. For UI work, check keyboard access and a narrow desktop window.

## Check your work

Run the standard checks before opening a pull request.

```sh
npm run check
```

This runs formatting, TypeScript checks, unit tests and a production build. CI runs the same command on Linux and also runs a production dependency audit and a packaging job.

For desktop behavior, run the Electron suite in a graphical Linux session.

```sh
npm run build
npm run test:e2e
```

Use the underlying runner for a focused check.

```sh
npx vitest run tests/builds.test.ts
npx playwright test tests/e2e/latex.spec.ts
```

Real local TeX checks can be enabled with `LOOM_TEST_TEX=1`. Live provider tests need their own opt-in variable and your authorized account. Do not enable live tests in shared CI or use another person's credentials.

If a check cannot run on your machine, say which one and why in the pull request.

## Open a pull request

Open contribution pull requests against `staging`. GitHub defaults new pull requests to `main`; change the base branch to `staging` in the pull request form. A workflow also retargets community pull requests that open against `main`, but setting the base yourself avoids a notification cycle.

`staging` collects and checks contributions. `main` is the stable branch used for releases. Maintainers merge `staging` into `main` when preparing a release. A normal contribution does not need to touch `main`.

Describe the problem, the change and how you tested it. Include before and after screenshots for visible UI changes. Link an issue when one exists. The pull request template lists the checks reviewers will look for.

### Review

A maintainer will review the change, ask questions or request edits. Keep the discussion on the pull request. Push follow-up commits to the same branch; do not force-push over someone else's review unless the branch is yours and the change needs a clean rewrite.

Required status checks must pass before merge. The repository currently requires no formal approval count, so a maintainer can merge a focused contribution after CI passes and review comments are resolved.

### What gets merged

Loom prefers changes that:

- Preserve user files and recovery data.
- Keep the renderer, main process and service process boundaries intact.
- Add a test for a regression.
- Keep startup and save paths fast.
- Work with the keyboard and at narrow window sizes.

Large refactors need a prior issue. A pull request that changes unrelated areas is likely to be split or returned for a smaller scope.

## Release flow

Maintainers merge `staging` into `main`, bump the version, push a tag such as `v0.2.1` and let the [Release workflow](.github/workflows/release.yml) build and publish the AppImage. See [docs/RELEASE.md](docs/RELEASE.md).

## Conduct and security

Follow the [Code of Conduct](CODE_OF_CONDUCT.md). Report vulnerabilities through [SECURITY.md](SECURITY.md), not a public issue.

By contributing, you confirm that you have the right to submit the work under the repository's [GNU General Public License v3.0 or later](LICENSE) (GPL-3.0-or-later). Contributions are distributed under the GPL, so please only submit work you created or work you have permission to license under the GPL. The Loom name and logo are governed separately by the [trademark policy](TRADEMARK.md); contributions do not grant rights in them.
