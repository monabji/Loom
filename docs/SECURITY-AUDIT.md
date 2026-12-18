# Security audit plan

Status: **not yet audited**. This document defines the scope, threat model, test plan, release
evidence and disclosure process for an independent audit of Loom. It is also the checklist the
project should use for its own pre-audit review.

The current security policy and private reporting channel are in [SECURITY.md](../SECURITY.md).
The data-flow and trust model are in [TRUST.md](TRUST.md) and [DATA-FLOW.md](DATA-FLOW.md).

## Engagement scope

Audit the tagged source and the release artifacts for Linux x86_64:

- Electron main process, preload bridge, typed IPC contracts, `window.loom` surface and sandboxed
  renderer.
- Local utility process: project service, build service, agent service, research clients, Git
  service, SQLite metadata store and history store.
- File handling: project-relative path validation, symlink traversal, atomic saves, source and
  portable ZIP creation, sensitive-path filtering.
- History checkpoints: SHA-256 addressing, restore verification, pre-restore snapshots, retention.
- Agent integration: process launch, local MCP server authentication, OpenCode loopback server,
  Codex approval and sandbox policy, permission relay, before/after recovery.
- Research clients: arXiv XML parsing, Zotero local JSON, Crossref/OpenAlex JSON, response size
  and redirect handling.
- Update path: `electron-updater`, GitHub release metadata, `.updaterId`, SHA-512 verification,
  install confirmation.
- Build invocation: `latexmk` arguments, environment, shell-escape defaults, output bounds.
- Renderer content security policy, external-link handoff and Electron permission handlers.
- Release workflow, dependency graph, checksums and source availability.

Out of scope unless separately contracted:

- Vulnerabilities in TeX Live, `latexmk`, Git, OpenCode, Codex, Electron, Chromium or SQLite that
  Loom cannot fix. Report those upstream.
- The security of a user-configured model provider or Git remote.
- An agent writing files within permissions the user explicitly granted.
- Denial of service from a project the user chose to open, unless it crosses a process or
  privilege boundary.
- Windows and macOS builds, which are not validated in 0.2.1.

## Threat model summary

Full detail is in [TRUST.md](TRUST.md). The audit should test these boundaries:

| Asset                              | Adversary                                      | Boundary to test                                                     |
| ---------------------------------- | ---------------------------------------------- | -------------------------------------------------------------------- |
| Unpublished manuscript and figures | Other local users, stolen disk, malicious file | OS permissions, plaintext storage, path traversal, archive handling. |
| Editor and service integrity       | Malicious project or renderer content          | IPC validation, CSP, navigation, symlink and path checks.            |
| Agent permissions                  | Prompt injection, malicious repository         | Tool scope, sensitive-path deny rules, approval display, recovery.   |
| Credentials and tokens             | Local process, exported archive                | Harness-owned credentials, deny rules, archive exclusions.           |
| Update integrity                   | Network attacker, compromised release account  | TLS, SHA-512 metadata, signature absence, rollback behavior.         |
| User privacy                       | Network observer, provider, metadata service   | Fixed origins, updater UUID, query leakage, no analytics.            |

Loom does not defend against malware running as the same OS user, a compromised kernel, or a
compromised TeX distribution. Those are stated limits, not audit findings.

## Test plan

### 1. Architecture and data-flow review

- Map every IPC channel, sender check and schema, including error paths.
- Inventory every network call and confirm it against [DATA-FLOW.md](DATA-FLOW.md).
- Trace project data through saves, search index, history blobs, agent recovery and exports.
- Confirm the updater UUID, update preferences and crash log behavior.
- Review file permissions and the plaintext-at-rest claims.

### 2. Static review

- Electron security checklist: `contextIsolation`, `sandbox`, `nodeIntegration`, CSP,
  `setWindowOpenHandler`, `will-navigate`, permission handlers, preload surface.
- Command execution: argument arrays, no shell interpolation, executable resolution, environment
  scrubbing, `latexmk` flags and shell-escape behavior.
- Path handling: `..`, absolute paths, backslashes, NUL, Unicode normalization, symlinks,
  hardlinks, TOCTOU on save and restore.
- ZIP handling: path traversal, compression bombs, duplicate names, the 64 MiB compressed /
  128 MiB expanded / 2,000 file project import limits, and refusal of `.git` or Loom temp files.
- Parsers: arXiv XML entity/DOCTYPE rejection, Zotero JSON, Crossref/OpenAlex shapes, BibTeX,
  Yjs updates, PDF validation.
- Secret handling: sensitive-path policy, agent prompts, logs, crash records, exports.
- Dependency review: `npm audit --omit=dev`, lockfile integrity, unnecessary network-capable
  packages, Electron and `electron-updater` versions.

### 3. Dynamic testing

- Intercept traffic for idle startup, update check, update download, arXiv, Crossref, OpenAlex,
  Zotero, an agent turn, Git clone/fetch/push and external-link clicks.
- Run with no network and verify editing, local build, history restore and portable export.
- Feed malformed and oversized responses to every parser; verify timeouts, redirect refusal and
  size limits.
- Test malicious projects: symlinks out of the root, `\input` traversal, huge files, binary
  disguised as text, ZIP bombs, duplicate case-insensitive paths.
- Test update tampering: altered `latest-linux.yml`, wrong SHA-512, downgrade, prerelease,
  interrupted download, missing metadata.
- Test agent boundaries: read/write outside the paper, `grep`, credential paths, shell network,
  approval spoofing, interrupted turn recovery, prompt injection in a cited PDF.
- Kill the service during save, checkpoint and restore; verify no partial file is treated as
  authoritative.
- Test renderer navigation, `window.open`, drag-and-drop, pasted HTML and external URLs.

### 4. Privacy verification

- Capture a packet trace and DNS log for the scenarios above; confirm no analytics, crash upload,
  account call or remote configuration.
- Inspect `metadata.sqlite`, history blobs, agent recovery, IndexedDB, crash log and `.updaterId`;
  delete application data and verify the documented removal path.
- Verify the agent provider receives only the prompt/files the UI says it will.

### 5. Release and supply chain

- Rebuild from the tagged source; compare behavior and bundled assets.
- Verify the SHA-256 release file, the SHA-512 value in `latest-linux.yml`, and GPL source
  availability for the distributed build.
- Review the release workflow for tag/version checks, test gates and asset publication.
- Check SBOM and code-signing status via [RELEASE-INTEGRITY.md](RELEASE-INTEGRITY.md) and
  [SBOM.md](SBOM.md); distinguish missing assurance from a defect.

## Release evidence checklist

Use this for every release. “Current” reflects 0.2.1 on 6 December 2026.

| Evidence                                    | Required   | Current                                                            |
| ------------------------------------------- | ---------- | ------------------------------------------------------------------ |
| Source tag matches `package.json` version   | Yes        | Enforced by the release workflow.                                  |
| Full unit/integration suite passes          | Yes        | `npm run check` includes it.                                       |
| Electron end-to-end suite passes            | Yes        | Release workflow runs it before publishing.                        |
| `npm audit --omit=dev --audit-level=high`   | Yes        | Checklist item; confirm per release.                               |
| SHA-256 file published beside the AppImage  | Yes        | Yes.                                                               |
| SHA-512 in `latest-linux.yml`               | Yes        | Yes; verified by the updater.                                      |
| GPL source available for the build          | Yes        | Tagged repository; confirm the tag is public.                      |
| No analytics or crash-upload dependency     | Yes        | Source grep; no SDK.                                               |
| Network trace published                     | Yes        | Not yet.                                                           |
| SBOM (SPDX or CycloneDX)                    | Yes        | Generated by `scripts/sbom.mjs`; attached by the release workflow. |
| Code signing                                | Yes        | Not configured.                                                    |
| Independent security audit report           | Yes        | Not started.                                                       |
| Windows and macOS clean-hardware validation | If claimed | Not claimed; Linux only.                                           |

A release should not claim “audited”, “signed” or “reproducible” until the corresponding row is
true and the evidence is linked from the release notes.

## Disclosure process

### Reporters

1. Use the private **Report a vulnerability** button; never a public issue with exploit details or
   manuscript data.
2. Include the affected version and commit, Linux distribution and display server, a minimal
   synthetic reproduction, impact, mitigation, and whether OpenCode, Codex, Git, TeX or Electron
   are also affected.
3. Maintainers acknowledge, triage and agree a disclosure date. Proposed targets are three
   business days to acknowledge, ten business days for an initial assessment, and 90 days for a
   high or critical fix, with coordination if a release takes longer.
4. Maintainers prepare a fix and advisory, request a CVE through GitHub's CNA process when
   applicable, and credit the reporter unless they ask otherwise.

### Auditors

1. Agree scope, rules of engagement, test environment and data handling before access.
2. Use synthetic projects and a dedicated OS account; never test other users' data or
   infrastructure.
3. Report findings privately, with severity (CVSS 4.0 or 3.1), affected component, reproduction,
   evidence and a suggested fix.
4. Maintainers triage, fix and ask for a retest. Publish a summary and remediation status after
   the fix and coordinated disclosure.
5. No paid bug bounty is offered. Do not assume safe-harbor terms beyond the written engagement.

## Audit logistics and deliverables

- Access: source at the audit tag, built AppImage, test fixtures, CI logs and release workflow.
- Environment: a clean Linux x86_64 VM or dedicated account; no production credentials.
- Deliverable: written report with executive summary, methodology, findings, severity, evidence,
  fix guidance and retest results.
- Project deliverable: public summary, remediation commits, release notes and this document,
  updated with the audit date and report link.
- Retest: included for fixed high and critical findings.

## Focused desktop review (18 December 2026)

This source review covered window isolation, preload and IPC routing, project paths,
renderer recovery, tool supervision and update state. The main process checks the
sending window and main frame before dispatch. The preload exposes typed operations
and the main process validates requests again. Packaged builds now ignore the
development renderer URL when selecting both the page and the trusted IPC location.

- Renderer recovery allows two automatic replacements in a rolling minute. Repeated
  crashes and failed loads now leave a local diagnostic and show an error.
- Project operations reject redirected canonical roots and reserve Git metadata and
  Loom temporary paths. Folder imports check the resolved destination parent. ZIP
  imports check the open file's size before allocating the input buffer.
- On Linux the supervisor terminates the process group when its leader exits, so a
  descendant holding an inherited pipe cannot indefinitely delay completion.
- A failed update recheck clears stale download eligibility. Check-only builds accept
  stable numeric tags and restrict release links to the matching repository and tag.

All 82 tests passed in the focused Vitest suites for contracts, renderer policy,
projects, project library, sensitive files, owned tools and updates. See the [launch review](LAUNCH-REVIEW.md) for separate packaged Electron and test-key checks. Path checks
cannot prevent concurrent filesystem swaps or hard-link aliases. Process groups
cannot contain descendants that start separate sessions. Renderer recovery cannot
restore edits that never reached persistent storage.

## Historical self-audit evidence (6 December 2026)

These are maintainer-run checks, not an independent audit:

- `npm audit --omit=dev --audit-level=high` reports 0 vulnerabilities.
- `npm run check` passes format, typecheck, 445 tests and the production build.
- The full Electron suite passes 80 tests with 17 opt-in skips; live TeX
  validation passes 10 tests with 2 skips on a TeX Live 2026 installation.
- The SPDX SBOM lists 469 packages from the locked dependency graph.
- A local AppImage passes SHA-256 and detached Ed25519 verification with an
  ephemeral test key; the key is not a release identity.
- Source contains no private-key blocks or credential values; sensitive paths
  are denied by the shared policy in `src/domain/sensitive.ts`.
- Secret handling and egress are documented in [DATA-FLOW.md](DATA-FLOW.md) and
  [TRUST.md](TRUST.md).

Still required for a real audit: an independent reviewer, a signed report for a
specific tag, clean Windows/macOS validation, packet-capture evidence and a
third-party review of the service/preload boundary.

## What this document does not prove

An audit plan is not an audit. Loom has no external report and no independently verified release.
The release workflow generates an SPDX SBOM and can produce a detached Ed25519 signature when a
key is configured; neither substitutes for an external audit. There is no bit-for-bit
reproducible-build verification yet. Those are release gates, not marketing claims. See
[RELEASE-INTEGRITY.md](RELEASE-INTEGRITY.md) for the current process.
