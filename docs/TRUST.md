# Trust and data flow

Applies to Loom 1.0.0 (December 2026). The release includes Linux x86_64 and Windows x64 builds; native Windows validation is pending. This document states what Loom stores, what leaves the
machine, and what the guarantees do not cover. It is descriptive, not a certification. The audit
plan is in [SECURITY-AUDIT.md](SECURITY-AUDIT.md); the per-destination table is in
[DATA-FLOW.md](DATA-FLOW.md).

## Short version

- No account, analytics SDK, crash upload or remote configuration. A paper is an ordinary folder
  of `.tex`, `.bib`, image and build files; Loom does not move it into a proprietary store.
- Loom does not upload project data on its own. Network requests happen when you use a network
  feature, and for the daily update check.
- The update checker creates a random installation UUID and sends it to GitHub as an HTTP header.
  It is pseudonymous, not linked to an account, and can be deleted.
- Nothing is encrypted at rest. Disk encryption and OS account separation are your controls.

## What stays on this computer

Application data lives in Electron's `userData` directory. On the tested Linux build this is
normally `~/.config/loom`. Use **About → Open diagnostics folder** (also **Settings → Updates →
Open diagnostics folder**) to open the exact directory.

| Location                         | Contents                                                                                                     | Encrypted |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------ | --------- |
| Project folder                   | Every `.tex`, `.bib`, figure, class and asset file the author keeps there.                                   | No        |
| `metadata.sqlite`                | Project registry; serialized Yjs documents; full-text search index; preferences; conversations; build state. | No        |
| `history/` and `agent-recovery/` | Checkpoint records; exact blob bytes by SHA-256; before/after agent-turn copies.                             | No        |
| `sample-papers/`                 | Editable built-in samples. Back these up before deleting application data.                                   | No        |
| Chromium profile                 | IndexedDB recovery journals (`loom:<project>:<file>`), local storage, caches, cookies.                       | No        |
| `loom-crash.log`; update state   | Bounded crash records; daily-check flag, last check time, skipped version and a random updater UUID.         | No        |

### metadata.sqlite is not only metadata

`metadata.sqlite` contains a full-text index (`file_index`), serialized Yjs state and agent
conversation excerpts (up to 200 messages and roughly 300,000 characters). Treat it as a second
copy of manuscript text; deleting it loses recovery state, not the files on disk. The renderer
keeps one Yjs document per tab; IndexedDB is a local recovery journal, cleared when a conflict
resolution is authoritative.

### History and agent recovery

Every checkpoint records path, SHA-256, size and binary flag for each live file. Text comes from
Yjs; binary files are read only when a blob is missing. Restore verifies every blob, writes a
pre-restore checkpoint and aborts if a target file changes. Retention keeps 100 checkpoints /
512 MB; unreferenced blobs are deleted.

Agent turns snapshot the project before and after the turn under `agent-recovery/<turn-id>/`.
These copies support review and revert. Sensitive paths are excluded; the directory is mode
`0700` and recovery files are mode `0600`.

### Crash log and update state

Main-process and service failures append to `loom-crash.log`, bounded to about 2 MiB with one
rotated copy. Entries can contain stack traces, paths and error text; Loom never uploads them.
`update-preferences.json` stores only `autoCheck`, `lastCheckedAt` and `skippedVersion` (mode
`0600`).

In a packaged AppImage, `electron-updater` writes `.updaterId`, a random UUID, and sends it as the
`x-user-staging-id` header when it checks GitHub Releases. Loom does not use staged rollouts, so
the value has no functional effect today, but it is a stable per-installation pseudonym. The
value is disclosed in [DATA-FLOW.md](DATA-FLOW.md) and in the in-app Privacy panel. Delete
`.updaterId` to rotate it.

## Network egress

The complete destination table is in [DATA-FLOW.md](DATA-FLOW.md); the summary follows:

- **GitHub Releases** receives an update check: the Electron updater's release feed and channel
  file, or an `api.github.com` request in builds that cannot self-update. It sees the updater
  UUID, standard HTTP headers and the repository path.
- **arXiv** receives search words or an arXiv identifier; **Crossref** or **OpenAlex** receives a
  title or DOI when you press Look up. **Zotero** or **Better BibTeX** receives the query on `localhost:23119` (loopback).
- **Your OpenCode or Codex provider** receives the prompt, attached/selected files, images,
  diagnostic context and conversation excerpts when you send a request. Loom does not proxy,
  meter or store credentials.
- **Your Git remote** receives repository data when you fetch, pull, push or clone. **Your
  browser** opens external links only after a click.

“No telemetry” means no analytics events, usage counters, crash upload, device fingerprint,
advertising ID or remote configuration. It does not mean “no network”: servers still see your IP
address, request time and query, and a network observer can see connection metadata even though
TLS protects content.

## Trust boundaries

- The renderer is sandboxed with context isolation, `nodeIntegration: false` and a content
  security policy that blocks remote scripts and external connections. The preload exposes a
  narrow `window.loom` surface; main and the local service validate every command.
- Project paths are project-relative and reject `..`, backslashes, NUL and symlink traversal.
  Sensitive paths (`.env`, keys, `.ssh`, `.git`, agent configuration and similar) are excluded
  from agent tools, recovery snapshots and exports. This filename policy can miss unusual names.
- Saves use a same-directory temporary file, fsync and atomic rename. OpenCode and Codex are
  external processes outside Loom's sandbox; the agent runs with its own permissions and provider
  connection, so Loom cannot guarantee what it reads or sends after you grant access.

## Checksums and release integrity

- History blobs are addressed by SHA-256 and verified on read and before restore.
- Each release publishes `Loom-<version>.AppImage.sha256`; the in-app updater verifies the
  SHA-512 value in `latest-linux.yml` before install.
- The current 1.0.0 release artifacts are not platform-code-signed. They publish SHA-256
  checksums and, when a release key is configured, a detached Ed25519 signature and public key.
  The Windows workflow can Authenticode-sign an installer when signing secrets are configured;
  the current Windows installer is unsigned. Checksums detect corruption and unsophisticated
  tampering, not authorship: a compromised GitHub release account could replace an artifact,
  checksum and signature together unless the public key is verified out of band. The optional
  Ed25519 signature covers the AppImage only, not Authenticode. See [INSTALL.md](INSTALL.md) for
  Windows reputation and antivirus guidance.
- The source for each build is the tagged GPL-3.0-or-later tree. An SPDX SBOM is generated, but
  there is no bit-for-bit reproducible-build guarantee yet and no external audit.

## Compile limits

Compilation runs locally through `latexmk` on the author's CPU. There is no account, queue, build
count, per-document quota or server-side compile timeout, and Loom does not charge for builds.
Builds have **no wall-clock timeout**; the user can cancel and the process supervisor owns the
child tree. Short-lived helper tools (version checks, SyncTeX, lint, formatting and metadata
operations) use a bounded timeout so a broken tool cannot hang the app. The bound is process
hygiene, not a metered plan limit.

## What is not encrypted

- Project files, including figures and bibliographies.
- `metadata.sqlite`, its WAL/SHM files and the full-text index.
- `history/history.sqlite` and every blob under `history/blobs/`.
- `agent-recovery/`, IndexedDB, local storage, Chromium caches and cookies.
- `loom-crash.log`, `update-preferences.json` and `.updaterId`.

Directories Loom creates are normally mode `0700`, and some files are `0600`, but SQLite files,
project files and `.updaterId` can be `0644` depending on creation path and umask. The `0700`
directory is the main same-machine control. Use full-disk encryption, an encrypted backup target
and a separate OS account for stronger isolation.

## Threat model

| Threat                               | Control                                                                                        | Residual risk                                                                |
| ------------------------------------ | ---------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Malware in the same OS account       | None beyond OS process boundaries.                                                             | It can read all Loom data and inject IPC or files.                           |
| Another local user                   | `0700` application directories; some `0600` files.                                             | `0644` files may be readable if directory modes change.                      |
| Stolen disk or backup                | None from Loom.                                                                                | Plaintext manuscript and history unless the volume is encrypted.             |
| Malicious project                    | Path validation, symlink checks, `openin_any`/`openout_any`, no shell escape by default.       | TeX is a large attack surface; opening untrusted projects is risky.          |
| Malicious dependency or build script | Locked dependency graph, `npm audit`, CI, generated SBOM.                                      | No external audit and no bit-for-bit reproducibility guarantee.              |
| Network observer                     | TLS to fixed origins; no plaintext project upload.                                             | IP addresses, timing and query sizes are visible.                            |
| Compromised update channel           | SHA-512 from release metadata; HTTPS.                                                          | Metadata and artifact share an origin; no platform signature.                |
| Agent provider or prompt injection   | User-configured harness, permission prompts, sensitive-path filtering, before/after snapshots. | The provider sees what you send; the agent can still be manipulated by text. |

## How to verify the no-telemetry claim

Run these against the tagged source, not a blog post:

```sh
# Every explicit network call and external-link handoff in application code.
rg -n --hidden -g '!node_modules' -g '!out' -g '!release' \
  'fetch\(|https?://|new WebSocket|XMLHttpRequest|net\.request|shell\.openExternal' src

# Analytics, crash-reporting and feature-flag SDKs.
rg -ni 'sentry|posthog|mixpanel|amplitude|segment|datadog|google-analytics|plausible|telemetry' \
  src package.json
```

Expected hits are the update checker, arXiv, Crossref/OpenAlex, Zotero/Better BibTeX, documentation links and
user-clicked record URLs. There should be no analytics initialisation. `.updaterId` is created by
the updater dependency, not by application analytics.

Then inspect the running process:

```sh
# While Loom is idle, with automatic update checks disabled.
ss -tupn | rg -i 'loom|electron'

# Trace outbound syscalls for one action.
strace -f -e trace=connect,sendto,recvfrom -o /tmp/loom-net.log ./Loom-<version>.AppImage
```

For a release audit, capture a trace for idle startup, a manual update check, arXiv search,
Crossref lookup, Zotero search, an agent turn and a Git push. Compare destinations with
[DATA-FLOW.md](DATA-FLOW.md); publish the trace and source tag with the release.

## Residual risks and honest limits

- There is no encryption at rest, no platform code signing on published releases and no automatic SBOM; the updater UUID is a
  real pseudonymous identifier, though not an account.
- Agent behavior depends on OpenCode or Codex and the provider you configure. Loom cannot
  guarantee what an agent reads or sends after you grant it access.
- Linux x86_64 is the only exercised platform; Windows and macOS are unvalidated, and the
  filename-based sensitive-path policy can miss unusual secret names.

Report a vulnerability through [SECURITY.md](../SECURITY.md), not a public issue.
