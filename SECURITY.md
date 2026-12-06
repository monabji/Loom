# Security

Do not post security vulnerabilities, credentials, private manuscripts or exploit details in a public issue.

## Report a vulnerability

Use the **Report a vulnerability** button on the [security advisories page](https://github.com/monabji/Loom/security/advisories/new). This opens a private advisory visible to the maintainers. If the button is unavailable, open an issue asking for a private contact without including sensitive details.

Include:

- The affected Loom version and commit.
- The Linux distribution and display server.
- A minimal synthetic reproduction.
- The impact and any known mitigation.
- Whether the issue also affects OpenCode, Codex, Git, TeX or Electron.

## Supported versions

The latest release and the `main` branch receive security fixes. Older releases may not. The project does not run a paid bug bounty.

## Disclosure

Maintainers will confirm the report, prepare a fix and coordinate a disclosure date with the reporter. Please leave time for a release before publishing details.

Release integrity, SBOMs and the current audit status are documented in [docs/RELEASE-INTEGRITY.md](docs/RELEASE-INTEGRITY.md), [docs/SBOM.md](docs/SBOM.md) and [docs/SECURITY-AUDIT.md](docs/SECURITY-AUDIT.md). Loom is not yet externally audited; do not claim otherwise in procurement documents.

## Scope

In scope:

- The Electron main process, preload bridge and local service.
- Project file handling, history storage and archive import or export.
- The update center and release metadata.
- The renderer content security policy and external links.

Out of scope:

- Vulnerabilities in OpenCode, Codex, TeX distributions or Git that Loom cannot fix. Report those to the upstream project.
- An agent writing files within the permissions a user granted.
- Denial of service from a project the user already chose to open, unless it crosses a process or privilege boundary.
