# The LaTeX editor market in 2026 — and how Loom becomes the best

**Research date:** 6 December 2026  
**Subject:** Loom 0.2.1 — local-first, GPL-3.0 LaTeX research workspace (Linux x86_64)  
**Question 1:** What features do the available LaTeX editors have?  
**Question 2:** How can Loom become the best LaTeX editor on the market?

**Method.** Primary sources were preferred: official product pages, pricing pages, documentation, GitHub repositories, changelogs and release notes. Secondary sources (Reddit, TeX Stack Exchange, Hacker News) were used only for user sentiment and are labelled. All pricing and plan limits were read from vendor pages on 6 December 2026. The three underlying research briefs (hosted editors, desktop editors, AI-native tools and pain points) covered 100+ sources; key sources are listed at the end.

---

## Executive summary

1. **The market is bigger than "Overleaf vs a desktop editor."** It has five distinct layers: hosted collaboration platforms (Overleaf, Typst, LetX, inscrive, Murfy, Octree), dedicated desktop editors (TeXstudio, Texmaker, TeXworks, TeXShop, WinEdt, Texifier, LyX), editor-toolchains (VS Code + LaTeX Workshop, VimTeX, AUCTeX, TeXiFy, Sublime), AI-native cloud workspaces (Prism, LetX/Lexi, Bibby, TypeTeX, EasyLaTeX, SciSpace) and local-first open-source peers (TeXlyre, LocalLeaf, TexIt, Lattice, LMMs-Lab Writer).
2. **The common core is commoditized.** Syntax highlighting, command/reference completion, multi-file projects, outline, local or cloud build, PDF preview, SyncTeX and an error panel are now baseline. Differentiation has moved to compile reliability, collaboration/review, agent quality, references, version control, submission readiness and trust.
3. **Overleaf owns distribution, not generosity.** It claims 30M users, 200M documents and 8,900+ organizations, but Free is capped at a **10-second compile, one collaborator, two minutes offline, 24-hour history and five AI uses/day without the Assistant**. Paid plans ($98–$399/year) still cap compiles at 240 seconds and offline editing at 10 minutes. AI was bundled into all plans on 2 July 2026 with daily quotas ([plans](https://www.overleaf.com/user/subscription/plans), [AI](https://www.overleaf.com/about/ai-features)).
4. **The 2025 free-tier squeeze created a challenger wave.** Overleaf's August 2025 compile-timeout cutback produced sustained backlash and directly seeded LetX, inscrive, TeXlyre, GlyphTeX and Bibby. Their shared wedge is compile volume, price, privacy or offline use.
5. **Hosted AI is fragile.** OpenAI Prism launched on 27 January 2026 as a free AI-native LaTeX workspace and **shuts down on 1 January 2027**, deleting all data; history, comments, permissions and live Zotero links do not export. OpenAI's own migration path is Codex on a **local folder** with a local TeX toolchain ([migration guide](https://help.openai.com/en/articles/20001615-prism-to-codex-migration-guide)). This is the strongest tailwind Loom has.
6. **AI is table stakes, not a moat.** Overleaf, TeXstudio, TeXmacs, VS Code agents, LetX, Murfy, Octree, Bibby and TypeTeX all ship AI. The winning pattern is a **compile-aware agent**: read the project and real build log, edit source, rebuild, show a diff, allow undo. Chat sidebars are being commoditized.
7. **Desktop incumbents are free and closing gaps.** TeXstudio 4.9.10 (November 2026) added a Git panel (July 2026) and P2P collaboration via teamtype (November 2025). VS Code + LaTeX Workshop has ~6M installs. The gap Loom can own is not "features TeXstudio lacks" but **polish, trust and integration**.
8. **Collaboration is the hardest gap and the wrong first fight.** Overleaf's real-time editor is its lock-in. Hosted collaboration is expensive (Typst removed free teams; Texifier Connect was retired in November 2026). Loom's realistic path is Git-based asynchronous review first, optional P2P/self-hosted CRDT later.
9. **The unoccupied position is "deadline-safe, privacy-safe, reviewable AI."** No incumbent combines local builds with no compile timer, no account, permissioned agents, compile-verified edits, Git review and SHA-256 checkpoints in one install. Loom already has most of the pieces; they are not yet packaged as a story.
10. **"Best" cannot mean best at everything.** To become _the_ best LaTeX editor, Loom must first be unmistakably the best for a defined segment — individual researchers and small privacy-sensitive teams with deadline-critical work — then expand to labs and institutions. The parity list and roadmap below are ordered accordingly.

---

## 1. The market map

| Layer                       | Products                                                                                                      | What they own                                                           | Structural weakness                                                               |
| --------------------------- | ------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| **Hosted collaboration**    | Overleaf, Typst.app, LetX, inscrive.io, Murfy, Octree, Papeeria, CoCalc, Cloud LaTeX                          | Zero setup, real-time editing, templates, institutional procurement     | Compile quotas, uploads, offline ceilings, vendor mortality, subscription fatigue |
| **Dedicated desktop**       | TeXstudio, Texmaker, TeXworks, TeXShop, WinEdt, Texifier (ex-Texpad), Kile, LyX, GNU TeXmacs                  | Local speed, full TeX Live, keyboard-driven workflows, one-time pricing | Dated UX, single-maintainer risk, weak collaboration, platform gaps               |
| **Editor-toolchain**        | VS Code + LaTeX Workshop (+ LTeX+, LaTeX Utilities), VimTeX, AUCTeX/RefTeX, TeXiFy-IDEA, Sublime + LaTeXTools | Extensibility, Git, AI via host, power-user depth                       | Assembly/setup tax, PDF-viewer seams, inconsistent LaTeX polish                   |
| **AI-native cloud**         | Prism (closing), LetX/Lexi, Bibby, TypeTeX, EasyLaTeX, SciSpace, Murfy, Octree                                | Agentic editing, compile-error repair, citation tooling, paper review   | Young vendors, cloud dependency, AI quotas, trust and continuity risk             |
| **Local-first open source** | **Loom**, TeXlyre, LocalLeaf, TexIt, Lattice, LMMs-Lab Writer, Ai-LaTeX                                       | Ownership, offline, no account, plain files                             | Immaturity, platform coverage, collaboration, polish                              |

**Key structural fact:** the market is not converging on one product. It is splitting between _hosted convenience_ and _local ownership_, with AI layered on both. Loom should not try to be a worse Overleaf; it should be the best expression of the local-ownership side.

---

## 2. What every serious LaTeX editor now has

These are table stakes. Missing any one makes Loom feel unfinished in week one.

- Syntax highlighting and code folding
- Command, environment, label, citation and file completion
- Multi-file project handling and root detection
- Document outline / structure view
- Local or cloud build with `latexmk`-class orchestration
- Integrated PDF preview
- Forward and inverse SyncTeX
- Build log parsing with error/warning list
- Find and replace across the project
- Snippets / math symbol palette
- Spell checking
- Project templates or wizards
- Dark mode and configurable themes
- Some form of version history or Git integration

**What Loom already has:** CodeMirror editing, tabs, quick open, command palette, outline, multi-file projects, local `latexmk`, SyncTeX, PDF.js preview, build diagnostics, autosave, Git review/staging/commit, SHA-256 checkpoints, arXiv/BibTeX/Zotero reference search, OpenCode/Codex agents with permissions, AppImage updates.

**What Loom is missing from the baseline:** word count, spell/grammar checking, hover equation/reference previews, formatting (`latexindent`-class), linting (`chktex`/`lacheck`-class), build recipes beyond the default, template gallery, PDF comments/annotations, and prose-level track changes. These are not differentiators; they are the entry fee for being compared seriously.

---

## 3. The seven battlegrounds that actually decide the winner

### 3.1 Compile reliability and speed

- Overleaf free: 10 seconds; paid: 240 seconds. A university thesis template stopped compiling on Free after the 2025 change; the complaint thread drew 115 upvotes and 56 comments ([Reddit](https://www.reddit.com/r/LaTeX/comments/1ndn0r3/overleafs_new_compilation_timeout_is_a_joke/)).
- TeXstudio, VS Code, Texifier and Loom build locally, with no plan-imposed ceiling.
- Texifier's bundled **TexpadTeX** live typesetter is the technical high-water mark for perceived speed; Typst compiles in milliseconds.
- **Winner's edge:** local build with excellent diagnostics, draft/cached builds, engine/bibliography recipes, and honest performance on 300+ pages.

### 3.2 Collaboration and review

- Overleaf: real-time editing, comments, track changes (paid), reviewer roles, full history (paid). This is the moat.
- TeXstudio: P2P collaboration via teamtype (macOS/Linux); no polished comment/track-changes workflow.
- VS Code: Live Share or Overleaf Workshop; no native LaTeX review workflow.
- inscrive and LetX now offer **comments on source and PDF, suggested changes and reviewer roles for free** — reviewing prose is becoming table stakes.
- TeXlyre: P2P Yjs/WebRTC collaboration plus tracked changes, fully local-first.
- **Winner's edge:** comments and suggested changes attached to source _and_ PDF, with a review artifact that survives export. Loom's Git review is code-level; it needs a prose-level review layer.

### 3.3 AI and agent quality

- Overleaf AI: chat, language edits, rewrite, Error Assist, citation reviewer, equation/table generators — broad but not an autonomous multi-file agent; metered at 5/10/fair-use uses per day.
- LetX/Lexi: reads all files and the real `latexmk` log, edits source, compiles, shows diffs; MCP server for Claude/ChatGPT.
- TeXstudio: opt-out LLM chat with document tool-use.
- VS Code/Cursor/Claude Code/Codex/OpenCode: powerful general agents, not LaTeX-aware out of the box.
- **Winner's edge:** a LaTeX-aware agent harness with compile verification, diffs, permissions, checkpoints and an audit trail. Loom already has the harness; it needs the UX and the MCP surface.

### 3.4 References

- Overleaf: Zotero/Mendeley/ReadCube sync and advanced reference search are **paid-only**.
- VS Code: citation completion; Zotero via LaTeX Utilities/Better BibTeX.
- Loom: arXiv search, project BibTeX search, local Zotero search — already competitive.
- Pain is enormous: 828k views on BibTeX accents, 506k on natbib author-year errors, 341k on DOI links (TeX Stack Exchange).
- **Winner's edge:** citation intelligence — DOI/Crossref/OpenAlex lookup, duplicate/missing-field lint, retraction checks, Better BibTeX sync, one-click insert citation + BibTeX.

### 3.5 Version control and recovery

- Overleaf: Git/GitHub/Dropbox sync paid; full history paid; 24 hours free.
- TeXstudio: Git panel since July 2026.
- VS Code: native Git, but no paper-specific review.
- TeXlyre: local Git branching/merge in the browser.
- Loom: Git review/staging/commit plus content-addressed checkpoints with SHA-256 verification and pre-restore safety copies.
- **Winner's edge:** a checkpoint → diff → approve loop that normal researchers can understand. This is closer to Loom's core than to anyone else's.

### 3.6 Submission readiness

- Overleaf: 1,000+ templates, publisher submission integrations, arXiv submission.
- LetX: marked-PDF revisions, accessible-PDF pipeline, reference checks.
- Typst: conversion from LaTeX/Word/Markdown; Git sync; Zotero.
- arXiv still requires LaTeX source bundles with `.bib`/`.bbl`, figures and compatible macros; IEEE still distributes LaTeX templates ([arXiv](https://info.arxiv.org/help/submit_tex.html), [IEEE](https://journals.ieeeauthorcenter.ieee.org/create-your-ieee-journal-article/authoring-tools-and-templates)).
- Accessibility is becoming a procurement requirement: EAA (June 2025) and ADA Title II (April 2026) push tagged PDF/UA-2; LaTeX needs TeX Live 2025+, LuaLaTeX and `\DocumentMetadata`.
- **Winner's edge:** one-click submission pack — venue template, arXiv ZIP, reference lint, `latexdiff` revision PDF, accessible-PDF check.

### 3.7 Trust

- Hosted products require trust in the vendor and the cloud. Prism's shutdown with total data deletion is the cautionary tale; Overleaf's uptime is high (99.80% Sep–Dec 2026) but deadline outages still hurt.
- Local-first products require trust in the software: no silent egress, clear permissions, verified checkpoints, reproducible builds, signed releases.
- **Winner's edge:** provable local ownership and a visible audit trail. This is Loom's home turf.

---

## 4. Product-by-product: what matters for Loom

### Hosted / collaborative

| Product                              | Model                                          | Features worth noting                                                                                                                               | Weakness Loom can attack                                                                        |
| ------------------------------------ | ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| **Overleaf**                         | Freemium; $98/$199/$399 per year               | Best-in-class real-time collaboration; visual + code editor; templates; track changes, history, Git/Zotero paid; AI bundled July 2026 with quotas   | 10s/240s compiles, 1/10/unlimited collaborators, 2/10-minute offline, AI daily caps, cloud-only |
| **Typst.app**                        | Free; Pro $7.99/mo; Teams €19.99/seat; on-prem | Millisecond compiles; free unlimited collaborators; Git sync, Zotero, comments on Pro; true on-prem                                                 | Typst format, not LaTeX; publisher/arXiv pipeline still LaTeX-first; free teams removed         |
| **LetX**                             | Free; Pro $18/mo; Academic $9; Team $15/seat   | Unlimited free collaborators; Lexi compile-aware agent; MCP server; marked-PDF revisions; accessible-PDF pipeline; no track changes                 | Cloud-only, young vendor, single-region hosting, no offline                                     |
| **inscrive.io**                      | Free; Pro €7/mo; Organizations                 | Unlimited collaborators/reviewers free; comments on source and PDF; one-click suggested changes; Git with any provider; Zotero/Mendeley; EU hosting | Young product; restore history UI incomplete; cloud-only                                        |
| **TeXlyre**                          | AGPL-3.0, free, NLnet-funded                   | Local-first browser editor; P2P collaboration; tracked changes; WASM TeX Live 2026; local Git; MCP agents; ~1k stars                                | Browser storage fragility; WASM subset; File System API limits; not native                      |
| **Prism (OpenAI)**                   | Free, closing 1 Jan 2027                       | GPT-5.2, unlimited collaborators, whiteboard→LaTeX, voice editing                                                                                   | Shutdown, total data deletion, no export of history/comments/permissions                        |
| **Murfy / Octree / Bibby / TypeTeX** | $9.99–$20/mo                                   | AI compile repair, comments, track changes, citations, paper review, Typst hybrid                                                                   | Cloud-only, young, inconsistent public claims                                                   |

### Desktop / offline

| Product                                   | Price                              | Notable strengths                                                                                      | Weakness                                                        |
| ----------------------------------------- | ---------------------------------- | ------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------- |
| **TeXstudio 4.9.10**                      | Free GPLv2                         | 1,000+ symbols, assistants, reference/grammar checking, Git panel, teamtype P2P, LLM chat; very active | Dated UI; large-project crashes/memory leaks recur              |
| **VS Code + LaTeX Workshop**              | Free (MIT extension; ~6M installs) | Recipes, SyncTeX, hover equation previews, ChkTeX, latexindent, word count; huge ecosystem             | Setup/PATH/JSON tax; PDF viewer/SyncTeX seams; generic AI       |
| **Texifier (ex-Texpad)**                  | $39.99 macOS; iOS separate         | Live typesetting, polished native UI, mobile                                                           | macOS/iOS only; Windows "coming soon"; Connect retired Nov 2026 |
| **Texmaker 6.x**                          | Free GPLv2                         | Simple, stable, wizards, SyncTeX                                                                       | Maintenance mode; online LanguageTool; no Git panel/AI          |
| **TeXworks / TeXShop**                    | Free                               | Minimal, native, SyncTeX                                                                               | Spell-only; no grammar/Git/collaboration                        |
| **WinEdt 11**                             | $50/$80/$150 one-off               | Deep macro customisation, PDFium viewer, 20+ dictionaries                                              | Windows-only, paid, migration pain                              |
| **LyX 2.5.3**                             | Free GPL                           | WYSIWYM, excellent math, revision tracking                                                             | Own format, not source-first                                    |
| **GNU TeXmacs 2.1.5**                     | Free GPLv3                         | Structured editor + native typesetter, CAS plugins                                                     | Own format, experimental collaboration/AI                       |
| **VimTeX / AUCTeX / TeXiFy / LaTeXTools** | Free / host cost                   | Deep power-user workflows, Git, engines                                                                | Setup and accessibility tax; niche                              |

### Adjacent formats

- **Typst:** 57.8k GitHub stars; millisecond compiles; free collaboration; strong for preprints, notes, slides and author-controlled formats. Still blocked from most journal pipelines by template and arXiv conventions.
- **Quarto / MyST / Curvenote:** one source → PDF/Word/HTML/LaTeX; strong reproducibility story; not a LaTeX IDE.
- **Word / Google Docs:** own the review step. 240k views on exporting Overleaf to `.docx`; 78-comment thread on convincing a supervisor to read LaTeX. The winning tool bridges review rather than pretending Word does not exist.

---

## 5. What users actually complain about

| Pain                       | Evidence                                                              | Loom answer                                                        |
| -------------------------- | --------------------------------------------------------------------- | ------------------------------------------------------------------ |
| Compile timeout / paywall  | 10s free / 240s paid; 115-upvote thread; thesis template broke        | Local build, no plan timer; draft/cached builds; clear diagnostics |
| Collaboration pricing/caps | Free 1 collaborator; paid 10; unlimited on Pro                        | Git-based async review first; optional self-hosted/P2P later       |
| Offline / lost work        | 2 min free / 10 min paid, then editor locks                           | Fully offline; checkpoints; crash recovery                         |
| Outages at deadlines       | 99.80% uptime but deadline-tail risk                                  | No server in the loop                                              |
| Git friction               | "It says it works with Git. It absolutely does not do it well."       | Native Git review and checkpoint UX                                |
| AI limits / distrust       | 5–10 uses/day; "I have yet to see a good LaTeX AI"                    | Bring-your-own agent, no quota, compile-verified diffs             |
| Compile errors / logs      | "Error messages are essentially useless"                              | Log-to-source mapping; "fix with agent"; explanations              |
| SyncTeX / setup            | 135k views on what SyncTeX is; 36k on setup                           | Zero-config SyncTeX; onboarding wizard                             |
| Bibliography               | 828k / 506k / 341k views on BibTeX pain                               | Reference lint, DOI lookup, Zotero sync                            |
| Word / track changes       | 240k views on `.docx`; supervisor threads                             | Annotated PDF export/import; docx bridge; review mode              |
| Large projects             | 150-page thesis threads; TeXstudio leaks; Overleaf 2,000 files/7 MB   | Publish 300-page benchmarks; virtualize UI; memory work            |
| Accessibility              | EAA/ADA deadlines; tagged PDF complexity                              | Accessible build preset; veraPDF check; alt-text prompts           |
| Mobile                     | 49-comment offline/smartphone thread; Texifier is the rare native app | Read/review companion later, not a full mobile editor              |

**The "golden cage" insight:** users praise Overleaf's collaboration while resenting its limits. The switching trigger is usually a hard deadline failure or a limit change that breaks existing work — not a missing feature. Loom's marketing should therefore lead with **reliability under deadline**, not an AI feature list.

---

## 6. Loom today: an honest scorecard

| Capability                   | Overleaf      | TeXstudio  | VS Code + LW | Texifier | Loom 0.2.1    | Loom target                  |
| ---------------------------- | ------------- | ---------- | ------------ | -------- | ------------- | ---------------------------- |
| Local build, no plan timeout | ○             | ●          | ●            | ●        | ●             | Keep and headline            |
| Real-time collaboration      | ●             | ◐ teamtype | ◐ Live Share | ○        | ○             | Optional P2P/self-host later |
| Comments / track changes     | ● paid        | ○          | ○            | ○        | ○             | **Must add**                 |
| Offline                      | ◐ 2–10 min    | ●          | ●            | ●        | ●             | Keep                         |
| Agentic AI with permissions  | ◐ chat        | ◐ chat     | ◐ generic    | ○        | ●             | **Flagship**                 |
| Compile-verified agent edits | ○             | ○          | ◐            | ○        | ◐             | **Make explicit**            |
| Git review                   | ◐ paid bridge | ◐ panel    | ● host       | ○        | ●             | **Flagship**                 |
| Checkpoints / restore        | ◐ history     | ○          | ○            | ○        | ●             | **Flagship**                 |
| Templates                    | ● 1,000+      | ●          | ◐            | ◐        | ○             | **Must add**                 |
| Reference search / Zotero    | ● paid        | ●          | ◐            | ◐        | ●             | Extend with DOI/lint         |
| Offline grammar / spell      | ◐ Writefull   | ◐ LT       | ◐ LTeX+      | ● spell  | ○             | **Must add**                 |
| Word count / hover previews  | ◐             | ●          | ●            | ◐        | ○             | **Must add**                 |
| Submission pack / arXiv      | ●             | ○          | ○            | ○        | ◐ search only | **Differentiator**           |
| Accessible PDF               | ○             | ○          | ○            | ○        | ○             | **Differentiator**           |
| Cross-platform               | ●             | ●          | ●            | ◐        | ○ Linux       | **Must fix**                 |
| Price                        | Freemium      | Free       | Free         | $40      | Free/GPL      | Keep                         |

**Read:** Loom's editor is competitive, but not yet differentiated in the first ten minutes. Its unique assets are the _combination_ of local builds, Git/checkpoints, reference search and permissioned agents. None of those is visible enough in the product story today.

---

## 7. The strategy: how Loom becomes THE best

### 7.1 The thesis

> **Loom is the deadline-safe LaTeX workspace where AI shows its work. Your paper stays a folder you own — no account, no compile timer, no seat tax.**

"Best" should mean: **the best tool for researchers who cannot afford a failed build, cannot upload unpublished work, and want AI they can review.** That is a large, underserved segment. Winning it creates the credibility and revenue to expand into teams and institutions. Trying to beat Overleaf at real-time collaboration on day one would spend Loom's scarce resources on the one axis where incumbents are strongest.

### 7.2 The moat: five things only Loom can claim together

1. **No compile timer, no queue, no quota.** Local `latexmk` on the user's CPU. Overleaf cannot match this without giving up its business model.
2. **No forced upload.** The project is an ordinary folder; agents are user-configured; egress is explicit. Prism's shutdown makes this a buying criterion.
3. **AI that shows its work.** Pre-turn file access plan → diff → compile result → checkpoint → one-click undo. No incumbent ships this full loop.
4. **Verifiable history.** Git review plus content-addressed SHA-256 checkpoints with pre-restore safety copies. This is stronger than Overleaf history and friendlier than raw Git.
5. **Submission-ready output.** arXiv bundle, reference lint, accessible PDF, revision diff. This is where generic AI writers are weak and Overleaf is only partly strong.

### 7.3 Target segments, in order

1. **PhD students and thesis writers** with large documents and hard deadlines. They feel compile limits most; they are price-sensitive; they influence labs.
2. **Privacy-sensitive labs and industry researchers** who cannot upload unpublished IP. They will pay for support and on-prem guarantees.
3. **Small coauthoring teams** burned by collaborator caps or outages. They need review, not necessarily simultaneous typing.

Institutions come later, after SSO/admin/audit/DPA exist. Do not pretend to serve them before then.

### 7.4 Positioning against each competitor

- **vs Overleaf:** "Same LaTeX, no timer, no upload." Do not argue about templates or collaboration first; argue about deadlines and ownership.
- **vs TeXstudio:** "TeXstudio's LaTeX depth with a modern reviewable-agent workflow." Match its build/completion/grammar table stakes, then win on UX, Git/checkpoints and AI.
- **vs VS Code:** "No JSON, no PATH archaeology, no PDF-viewer seams." Ship recipes and TeX detection as UI, not configuration.
- **vs Texifier:** "Cross-platform and open." Texifier is polished but Apple-only and paid.
- **vs LetX/Murfy/Octree:** "Your files never leave the machine, and your agent has no quota." Their compile-aware agents validate the category; Loom wins on ownership and auditability.
- **vs Typst:** "Keep the journal pipeline; add a Typst export later." Do not bet the product on a format war.
- **vs Prism:** "Still here; your files are already yours." Continuity is the message.

---

## 8. The roadmap

### Phase 0 — parity and trust (0–90 days)

**Goal:** a new user can install, compile and trust Loom within ten minutes.

1. **Cross-platform validation.** Windows and macOS on clean hardware; publish support status and known issues. This is non-negotiable for "best."
2. **First-run wizard.** Detect TeX Live/MiKTeX/TinyTeX and TexLab; offer a user-local TinyTeX install; create or open a sample paper; compile in under five minutes.
3. **Build system parity.** Named recipes/tool chains, magic comments (`% !TEX root/program`), pdfLaTeX/XeLaTeX/LuaLaTeX, BibTeX/Biber, draft mode, precompiled preamble, Makefile/arara escape hatch, build-directory handling.
4. **Editor parity quick wins.** Offline spell + grammar (LanguageTool-class, no Java/server setup), word count (selection/section/document), hover equation preview (KaTeX), reference/citation hover, `latexindent` formatting, ChkTeX/lacheck linting, duplicate-label and undefined-ref diagnostics.
5. **Agent trust UX.** Pre-turn file access preview, per-turn scope, diff review, compile-verified edits, checkpoint-before-agent, one-click undo, egress indicator.
6. **Review mode v1.** A prose-level track-changes view over Git diffs: accept/reject per hunk, with the checkpoint as the safety net.
7. **PDF comments v1.** Annotate the PDF and anchor comments to source via SyncTeX; export an annotated review PDF.
8. **Template gallery v1.** IEEE/ACM/Elsevier/Springer/Nature plus common university thesis classes; one-click project creation with a compliance checklist.
9. **Submission pack v1.** arXiv ZIP that includes `.bbl` and figures and cleans aux files; reference lint; accessible PDF preset; veraPDF check.
10. **Performance baseline.** A 300-page / 2,000-file fixture; startup, save, build and PDF-memory benchmarks in CI; publish the numbers.

### Phase 1 — workflow depth (3–6 months)

1. **Comments and suggested changes** on source and PDF, with reviewer roles and export that survives ZIP/PDF.
2. **Word/review bridge.** Annotated PDF export/import; `.docx` export via Pandoc; best-effort import of Word comments/tracked changes as review items.
3. **Citation intelligence.** Zotero/Better BibTeX sync; Crossref/OpenAlex/Semantic Scholar lookup; DOI validation; duplicate/missing-field lint; retraction check.
4. **MCP server.** Expose project read/edit, build, logs, reference search and PDF annotations to any assistant. This mirrors LetX's paid MCP offering but keeps compilation local and free.
5. **Accessibility.** WCAG AA UI pass; tagged-PDF templates; alt-text prompts; structure lint; screen-reader/keyboard paths.
6. **Performance at scale.** Virtualize file tree/outline; lazy-load PDF pages; cap and summarize agent context; fix long-session memory growth.
7. **Agent breadth.** Claude Code, Cursor/Grok Build, generic MCP agents; local-model option; per-action permission policy.

### Phase 2 — team and institution (6–12 months)

1. **Collaboration v1.** Git-based asynchronous review with comments; optional self-hosted CRDT relay for real-time; roles and reviewer mode. No vendor-hosted default.
2. **Institutional edition.** SSO/SAML, admin policy, audit log, DPA, on-prem sync, support/SLA. Keep the GPL core.
3. **Mobile/read-review companion.** Read PDFs, comment, approve/reject edits. Not a full editor.
4. **Ecosystem.** Plugin API, template registry, reproducible toolchain manifests.
5. **Proof.** Independent performance benchmarks, external security audit, signed releases, SBOM.

---

## 9. What not to build

- **Another generic chat sidebar.** Chat is a commodity; the compile-aware, reviewable loop is the product.
- **An "AI writes your paper" generator.** It invites AI-slop backlash, integrity risk and journal problems.
- **A full cloud IDE before cross-platform and onboarding.** That would surrender Loom's only structural advantage.
- **Feature paywalls on compile time, offline editing or AI quotas.** Those are the exact grievances driving users away from Overleaf.
- **A proprietary project format.** Portability is the trust story.
- **A publisher, journal platform or social network.** Stay the workspace; integrate with the ecosystem.
- **A full mobile editor.** A review companion is the better 80/20.

---

## 10. How to prove it

| Metric                                | Target                            | Why                                |
| ------------------------------------- | --------------------------------- | ---------------------------------- |
| Time to first compiled PDF (new user) | < 10 minutes                      | Onboarding is the adoption barrier |
| First-try build success on templates  | > 95%                             | Compile errors are the top pain    |
| p95 build on 300-page fixture         | Publish and improve quarterly     | Large-project credibility          |
| Agent edit acceptance rate            | > 60% with diff review            | Measures useful AI, not noise      |
| Checkpoint restore success            | 100% in crash tests               | Trust                              |
| Crash-free sessions                   | > 99.5%                           | Reliability                        |
| Review comment round-trip             | < 1 day                           | Coauthor workflow                  |
| Accessible PDF checks                 | PDF/UA-2 on templates; WCAG AA UI | Procurement requirement            |

---

## 11. Risks and honest caveats

1. **Collaboration is expensive and hard.** The nearest local-first competitor (TeXlyre) needed public funding to build it. Loom should not promise real-time editing until async review is excellent.
2. **Cross-platform polish can consume a year.** Windows TeX path handling, macOS signing/notarization and Linux Wayland each have sharp edges. Budget for it; do not announce support before clean-hardware validation.
3. **AI provider churn.** OpenCode/Codex are moving targets; Loom's protocol negotiation helps, but provider upgrades need tests. The MCP layer reduces lock-in.
4. **Incumbents are not static.** TeXstudio added Git and collaboration in 2025–26. Parity is a moving target; the moat must be the trust/review loop, not a feature count.
5. **GPL is a trust asset and a monetization constraint.** A hosted service or proprietary enterprise add-on needs legal care. Support, training, and an institutional edition are cleaner paths than feature paywalls.
6. **User evidence skews technical.** Reddit and HN over-index on local-first, cost-sensitive users. Validate demand with thesis writers and labs before assuming the whole market shares those preferences.
7. **"Best" is a claim, not a checklist.** Without independent benchmarks, a security audit and real user stories, the positioning will read as marketing. Publish evidence.

---

## Key sources

All accessed 6 December 2026 unless noted. Vendor pages are primary; Reddit/TeX SE/HN are sentiment.

1. Overleaf plans and pricing — https://www.overleaf.com/user/subscription/plans
2. Overleaf plan limits — https://docs.overleaf.com/getting-started/free-and-premium-plans/plan-limits
3. Overleaf premium features — https://docs.overleaf.com/getting-started/free-and-premium-plans/premium-features
4. Overleaf AI features — https://www.overleaf.com/about/ai-features
5. Overleaf AI bundled into plans (2 July 2026) — https://www.overleaf.com/blog/overleaf-ai-now-a-part-of-overleaf-plans
6. Overleaf features overview — https://www.overleaf.com/about/features-overview
7. Overleaf status — https://status.overleaf.com/
8. OpenAI Prism announcement — https://openai.com/index/introducing-prism/
9. OpenAI Prism → Codex migration (shutdown 1 Jan 2027) — https://help.openai.com/en/articles/20001615-prism-to-codex-migration-guide
10. Typst pricing — https://typst.app/pricing/
11. Typst Teams launch — https://typst.app/blog/2026/typst-teams/
12. LetX pricing — https://letx.app/pricing/
13. LetX Lexi — https://letx.app/lexi/
14. LetX MCP — https://letx.app/mcp/
15. inscrive pricing — https://inscrive.io/pricing
16. TeXlyre repository — https://github.com/TeXlyre/texlyre
17. TeXlyre NLnet project — https://nlnet.nl/project/Texlyre/
18. TeXstudio — https://www.texstudio.org/
19. TeXstudio changelog — https://texstudio-org.github.io/CHANGELOG.html
20. LaTeX Workshop — https://github.com/James-Yu/LaTeX-Workshop
21. LTeX+ — https://marketplace.visualstudio.com/items?itemName=ltex-plus.vscode-ltex-plus
22. LaTeX Utilities — https://github.com/tecosaur/LaTeX-Utilities
23. Texifier — https://texifier.com/
24. Texifier pricing — https://texifier.com/osx/buy
25. Texifier Connect retirement — https://texifier.com/connect
26. Texmaker — https://www.xm1math.net/texmaker/
27. TeXworks releases — https://github.com/TeXworks/texworks/releases
28. TeXShop — https://texshop.app/
29. WinEdt pricing — https://winedt.com/registration.html
30. LyX — https://www.lyx.org/
31. GNU TeXmacs changelog — https://texmacs.org/tmweb/about/changes.en.html
32. VimTeX — https://vimtex.org/
33. AUCTeX — https://elpa.gnu.org/packages/auctex.html
34. TeXiFy-IDEA — https://github.com/hannah-sten/TeXiFy-IDEA
35. Curvenote / MyST — https://curvenote.com/integrations/myst
36. Quarto — https://quarto.org/about/
37. Typst compiler repository — https://github.com/typst/typst
38. arXiv TeX submissions — https://info.arxiv.org/help/submit_tex.html
39. IEEE authoring tools and templates — https://journals.ieeeauthorcenter.ieee.org/create-your-ieee-journal-article/authoring-tools-and-templates
40. Overleaf accessible PDFs — https://www.overleaf.com/blog/accessible-pdfs-with-latex
41. LaTeX tagging project — https://tagging-project.latex-project.org/documentation/usage-instructions
42. Overleaf compile-timeout backlash (115 upvotes) — https://www.reddit.com/r/LaTeX/comments/1ndn0r3/overleafs_new_compilation_timeout_is_a_joke/
43. "I have yet to see a good LaTeX AI" — https://www.reddit.com/r/LaTeX/comments/1o514ew/whats_stopping_overleaf_from_adding_ai_helpers/nj6fkvb/
44. Overleaf → .docx (240k views) — https://tex.stackexchange.com/questions/540793/is-there-any-way-to-export-overleaf-document-in-to-a-doc-or-docx-file
45. BibTeX accents (828k views) — https://tex.stackexchange.com/questions/57743/how-to-write-%C3%A4-and-other-umlauts-and-accented-letters-in-bibliography
46. Supervisor Word review (78 comments) — https://www.reddit.com/r/LaTeX/comments/ghlgdy/how_do_i_convince_my_supervisor_to_look_at_my/
47. LaTeX Workshop marketplace (6M installs) — https://marketplace.visualstudio.com/items?itemName=James-Yu.latex-workshop
48. Loom repository — https://github.com/monabji/Loom
