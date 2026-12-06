# Positioning

Loom is a deadline-safe, privacy-safe LaTeX workspace for researchers who cannot afford a failed
build or an unpublished manuscript leaving the machine. The paper is an ordinary folder, builds
run locally, and agent edits are reviewable against checkpoints.

This is a product position, not a claim of market leadership. The evidence and competitor details
are in [research/latex-editor-market-2026.md](research/latex-editor-market-2026.md). The feature
contract is [FEATURE-PLAN.md](FEATURE-PLAN.md); the commercial boundary is
[COMMERCIAL.md](COMMERCIAL.md).

## The position

> Your paper is a folder you own. Your deadline is not metered. Your AI shows its work.

Three properties have to be true together:

1. **Deadline-safe.** Compilation uses the author's CPU through `latexmk`. There is no account
   queue, build count, per-document quota or server-side compile timeout. Builds have no wall-clock
   timeout; short helper tools have bounded process guards, documented in [TRUST.md](TRUST.md).
2. **Privacy-safe.** No account, analytics SDK, crash upload or remote configuration. Project
   data leaves only through a feature the author invokes, plus the daily update check. Every
   destination is listed in [DATA-FLOW.md](DATA-FLOW.md).
3. **Reviewable AI.** Loom connects OpenCode or Codex with the permissions and authentication
   configured in those programs. Agent turns keep before/after copies, changes are visible in the
   paper, and checkpoints and Git provide recovery. Loom does not claim that every agent edit is
   correct or compile-verified automatically.

The differentiation is the combination: local build, local files, permissioned agents, Git review,
SHA-256 checkpoints and a portable exit. Each piece exists elsewhere; the integrated trust loop is
the product.

## Why this position is open

- Hosted editors meter the exact moment researchers care about. Overleaf's Free tier has a
  10-second compile limit, one collaborator, two-minute offline editing, 24-hour history and five
  AI uses per day; paid plans ($98–$399/year) still cap compiles at 240 seconds and offline at ten
  minutes. The 2025 timeout change produced a visible challenger wave.
- AI chat is commoditized. Overleaf, TeXstudio, VS Code agents, LetX, Murfy, Octree, Bibby and
  TypeTeX all ship some AI. A generic sidebar is not a moat; a compile-aware, reviewable loop is.
- OpenAI Prism is free and cloud-only, and its announced shutdown on **1 January 2027** deletes
  workspace data. History, comments, permissions and live Zotero links do not export. OpenAI's own
  migration path is Codex on a local folder with a local TeX toolchain. That is a direct argument
  for Loom's model, not a feature comparison.

## Segments, in order

| Segment                             | Job to be done                                                                 | Why Loom fits                                                          | What is still missing                                            |
| ----------------------------------- | ------------------------------------------------------------------------------ | ---------------------------------------------------------------------- | ---------------------------------------------------------------- |
| PhD students and thesis writers     | Finish a long document before a hard deadline without compile limits.          | Local builds, checkpoints, offline work, no seat tax.                  | Cross-platform polish, template breadth, onboarding.             |
| Privacy-sensitive labs and industry | Keep unpublished IP on controlled machines; use agents without a vendor proxy. | Ordinary folders, no account, explicit egress, bring-your-own harness. | DPA, SSO/admin, audit log, supported deployment, external audit. |
| Small coauthoring teams             | Review changes asynchronously without buying seats or uploading the paper.     | Git review, comments, checkpoints, portable archives.                  | Real-time collaboration is absent; review UX is still early.     |
| Institutions                        | Procure a supportable, auditable workspace for many researchers.               | GPL core, local ownership, institutional edition path.                 | SSO/SAML, policy management, audit export, DPA, packaging.       |

Do not sell to institutions before the institutional controls exist. Do not promise real-time
collaboration before asynchronous review is excellent.

## Competitor comparison

Facts are from vendor pages and release notes read on 6 December 2026; see the research document
for sources and caveats. “Loom” means 0.2.1.

| Product                      | Model and price                                         | Strength for the buyer                                                       | Constraint Loom can address                                                 |
| ---------------------------- | ------------------------------------------------------- | ---------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| **Overleaf**                 | Hosted freemium; $98/$199/$399 per year                 | Real-time collaboration, templates, institutional habit.                     | 10 s/240 s compile limits, 2/10 min offline, collaborator caps, cloud-only. |
| **TeXstudio 4.9.10**         | GPLv2, free                                             | Deep LaTeX tooling, mature, local, Git panel since 2026.                     | Dated UX; weak review/agent workflow; large-project stability.              |
| **VS Code + LaTeX Workshop** | Free MIT extension; host editor free                    | Extensibility, Git, ~6M installs, power-user depth.                          | JSON/PATH setup tax, PDF-viewer seams, generic AI.                          |
| **Texifier (ex-Texpad)**     | $39.99 macOS; iOS sold separately                       | Polished native UI, live typesetting, mobile.                                | Apple-only; no Windows; Connect retired November 2026.                      |
| **Prism (OpenAI)**           | Free, cloud-only; shutdown 1 January 2027               | Strong model, zero setup, collaborative surface.                             | Data deletion, no export of history/comments/permissions/Zotero.            |
| **LetX / Murfy / Octree**    | Roughly $9.99–$20/month; some free tiers                | Compile-aware agents, comments, paper review.                                | Cloud dependency, quotas, young vendors, provider retention.                |
| **Loom 0.2.1**               | GPL-3.0-or-later core; paid support/institutional later | Local build, local files, reviewable agents, Git/checkpoints, portable exit. | Linux x86_64 only; no real-time collab; early UX; no audit yet.             |

The honest read: Overleaf wins distribution and collaboration; TeXstudio wins LaTeX depth and
maturity; VS Code wins ecosystem; Texifier wins Apple-native polish. Loom should not fight those
head-on. It should win the buyer who says “my deadline cannot depend on someone else's queue, and
my draft cannot sit on someone else's disk.”

### One-line contrasts

- **vs Overleaf:** “Same LaTeX, no timer, no forced upload.” Do not argue templates first;
  argue the failure mode at the deadline.
- **vs TeXstudio:** “TeXstudio's local depth with a reviewable agent and checkpoint loop.” Match
  the table stakes before claiming a win.
- **vs VS Code:** “No JSON archaeology, no PATH debugging, no PDF-viewer seam.” Setup is the
  competitor's tax.
- **vs Texifier:** “Open source and cross-platform by intent.” Be explicit that Loom is Linux-only
  today; do not imply validated Windows or macOS builds.
- **vs Prism:** “Still here, and your files were already yours.” Continuity beats a migration
  promise.
- **vs LetX/Murfy/Octree:** “Your files stay on your machine, and your agent has no Loom quota.”
  The provider may still charge or limit; say so.

## GPL core plus paid support and institutional edition

Loom's source is GPL-3.0-or-later. The core is not crippleware and is not time-limited.

**In the GPL core, forever:**

- Editing, local compilation, PDF preview and SyncTeX.
- Offline use.
- Git review, checkpoints and restore.
- arXiv, project bibliography and local Zotero search.
- Crossref/OpenAlex/DOI lookup.
- Agent connection to a harness the user installs and authenticates.
- Portable archive, build manifest and submission checks.
- No Loom paywall on compile time, offline editing, number of builds or AI requests.

**Paid offerings:**

- Support contracts with response targets and named contacts.
- Training, migration and reproducible-build setup.
- Institutional edition: SSO/SAML, admin policy, audit export, DPA, on-prem or self-hosted sync,
  packaging and deployment support.
- Sponsored development and custom integrations.

The institutional edition is a separate deployment offer, not a license key that unlocks the
editor. Core improvements stay in the GPL tree. The name and logo remain governed by
[TRADEMARK.md](../TRADEMARK.md).

## Pricing philosophy

- Charge for accountability and operations, not for permission to use your own computer.
- Keep a public price list for support; quote institutional deployments individually.
- Do not meter compiles, offline minutes, documents, collaborators or agent tokens.
- AI is bring-your-own: the user pays the provider directly, and Loom does not resell tokens or
  take a margin on prompts.
- No per-seat fee for the GPL core. Institutional pricing is per deployment or organization, with
  support scope written down.
- A free core is the distribution strategy. Paid support is how the project stays maintainable.

## Proof metrics

Targets are commitments to measure, not current results. Publish the method and the fixture with
each number.

| Claim             | Metric                                               | Target                     | Status on 6 December 2026                                                                    |
| ----------------- | ---------------------------------------------------- | -------------------------- | -------------------------------------------------------------------------------------------- |
| No telemetry      | Analytics/crash/remote-config SDKs in the release    | 0                          | Source has none; updater UUID disclosed; packet trace not yet published.                     |
| Deadline-safe     | Time to first compiled PDF on clean hardware         | < 10 minutes               | Not measured publicly.                                                                       |
| Build reliability | First-try build success on the template fixture      | > 95%                      | Not measured publicly.                                                                       |
| Large projects    | p50/p95 build time on a 300-page, 2,000-file fixture | Published quarterly        | Fixture not yet in CI.                                                                       |
| No build quota    | Builds metered by Loom or killed by a compile timer  | 0                          | True by design; helper-tool guards documented.                                               |
| History integrity | Restore success under crash-injection tests          | 100%                       | Restore tests exist; crash-injection suite pending.                                          |
| Reviewable AI     | Agent turns with before/after recovery               | 100%                       | Implemented; edit acceptance rate not measured.                                              |
| Portability       | Portable archive opens and compiles in stock TeX     | 100% of drills             | Format implemented; public drill pending.                                                    |
| Accessible output | PDF/UA-2 template passes veraPDF                     | Pass on the template       | Template and check implemented; no certification.                                            |
| UI accessibility  | WCAG 2.2 AA review                                   | No open A/AA defects       | Not audited; see [ACCESSIBILITY.md](ACCESSIBILITY.md).                                       |
| Release integrity | Signed release and published SBOM                    | Both                       | No signed release or published SBOM yet; SHA-256/512 checksums and a manual generator exist. |
| Security          | Independent audit                                    | Complete, report published | Not started; see [SECURITY-AUDIT.md](SECURITY-AUDIT.md).                                     |

## What not to claim

- “Best LaTeX editor.” Loom is not best at collaboration, platform coverage or template breadth.
- “Real-time collaboration.” It is Git-based asynchronous review today.
- “AI that fixes your paper.” The agent can be wrong; the review loop is the claim.
- “Windows and macOS support.” Linux x86_64 is the exercised platform.
- “No network.” Update checks and user-invoked lookups exist; see [DATA-FLOW.md](DATA-FLOW.md).
- “Audited” or “signed.” Neither is true yet.

The position is credible only while those limits are stated in the same breath as the strengths.
