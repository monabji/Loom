import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { unzipSync } from 'fflate';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { MetadataStore } from '../src/services/project/store';
import { ProjectService } from '../src/services/project/projects';
import { BuildService } from '../src/services/latex/builds';
import { ManuscriptService } from '../src/services/manuscript/service';
import { manuscriptCommandSchema, submissionReportSchema } from '../src/contracts/manuscript';
import { SubmissionService } from '../src/services/manuscript/submission';
import type { BuildSettings } from '../src/contracts/latex';

const plainSource = String.raw`\documentclass{article}
\usepackage{graphicx}
\begin{document}
\section{Introduction}
We study a reproducible result \cite{example2026}.
\input{sections/intro}
\includegraphics[width=0.5\textwidth]{figures/plot.pdf}
\bibliographystyle{plain}
\bibliography{references}
\end{document}
`;

const accessibleSource = String.raw`\DocumentMetadata{pdfstandard=ua-2, tagging=on, lang=en-US, testphase={phase-III,math}}
\documentclass{article}
\usepackage{graphicx}
\begin{document}
\title{An Accessible Paper}
\maketitle
\section{Introduction}
We study a reproducible result \cite{example2026}.
\input{sections/intro}
\includegraphics[alt={A synthetic line plot of the measured result}]{figures/plot.pdf}
\bibliographystyle{plain}
\bibliography{references}
\end{document}
`;

const introSource = String.raw`\subsection{Background}
The introduction file is included from the main document.
`;

const bibSource = `@article{example2026,
  author = {Example, Ada},
  title = {A Reproducible Starter Reference},
  journal = {Journal of Reproducible Research},
  year = {2026},
  doi = {10.1000/example.2026}
}
`;

const baseSettings: BuildSettings = {
  engine: 'pdflatex',
  bibliography: 'auto',
  recipe: 'latexmk',
  autoBuild: false,
  delayMs: 1000,
  magic: false,
};

let directory: string;
const originalPath = process.env.PATH;
const originalTexPath = process.env.LOOM_TEX_PATH;
const active: Array<{ builds: BuildService; store: MetadataStore }> = [];

async function fakeTools(root: string) {
  const bin = join(root, 'bin');
  await mkdir(bin);
  const script = `#!${process.execPath}
const fs = require('fs');
const path = require('path');
const args = process.argv.slice(2);
const name = path.basename(process.argv[1]);
if (name === 'verapdf') {
  if (args.includes('--version') || args.includes('-v')) { console.log('veraPDF 1.28.1'); process.exit(0); }
  console.log('PASS synthetic PDF/UA-2 validation');
  process.exit(0);
}
if (args.includes('--version') || args.includes('-v') || args.includes('help')) {
  console.log('Synthetic tool 1.0 (TeX Live 2025)');
  process.exit(0);
}
const outArg = args.find((arg) => arg.startsWith('-outdir='));
if (!outArg) process.exit(0);
const out = outArg.slice('-outdir='.length);
const BS = String.fromCharCode(92);
const NL = String.fromCharCode(10);
fs.mkdirSync(out, { recursive: true });
fs.copyFileSync(path.join('figures', 'plot.pdf'), path.join(out, 'main.pdf'));
fs.writeFileSync(path.join(out, 'main.bbl'), BS + 'begin{thebibliography}{1}' + NL + BS + 'bibitem{example2026} Example, Ada. A Reproducible Starter Reference. 2026.' + NL + BS + 'end{thebibliography}' + NL);
fs.writeFileSync(path.join(out, 'main.aux'), 'synthetic aux' + NL);
fs.writeFileSync(path.join(out, 'main.log'), 'synthetic log' + NL);
console.log('synthetic successful run');
`;
  for (const tool of [
    'latexmk',
    'pdflatex',
    'xelatex',
    'lualatex',
    'bibtex',
    'biber',
    'synctex',
    'kpsewhich',
    'verapdf',
  ])
    await writeFile(join(bin, tool), script, { mode: 0o755 });
}

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'loom-submission-'));
  await fakeTools(directory);
  process.env.PATH = join(directory, 'bin') + ':' + (originalPath ?? '');
  delete process.env.LOOM_TEX_PATH;
  active.length = 0;
});

afterEach(async () => {
  for (const service of active.splice(0)) {
    service.builds.dispose();
    service.store.close();
  }
  process.env.PATH = originalPath;
  if (originalTexPath === undefined) delete process.env.LOOM_TEX_PATH;
  else process.env.LOOM_TEX_PATH = originalTexPath;
  await rm(directory, { recursive: true, force: true });
});

type Harness = {
  store: MetadataStore;
  projects: ProjectService;
  builds: BuildService;
  submission: SubmissionService;
  open(options?: { accessible?: boolean }): Promise<{ id: string; root: string }>;
};

async function harness(): Promise<Harness> {
  const store = new MetadataStore(join(directory, 'data'));
  const projects = new ProjectService(store);
  const builds = new BuildService(projects, join(directory, 'cache'));
  const submission = new SubmissionService(projects, builds);
  active.push({ builds, store });
  let count = 0;
  return {
    store,
    projects,
    builds,
    submission,
    async open(options = {}) {
      const root = join(directory, `paper-${count++}`);
      await mkdir(join(root, 'sections'), { recursive: true });
      await mkdir(join(root, 'figures'), { recursive: true });
      await mkdir(join(root, '.git'), { recursive: true });
      await writeFile(join(root, '.git', 'HEAD'), 'ref: refs/heads/main\n');
      await writeFile(join(root, 'main.tex'), options.accessible ? accessibleSource : plainSource);
      await writeFile(join(root, 'sections', 'intro.tex'), introSource);
      await writeFile(join(root, 'references.bib'), bibSource);
      const pdf = await PDFDocument.create();
      const font = await pdf.embedFont(StandardFonts.Helvetica);
      pdf.addPage([200, 200]).drawText('synthetic figure', { x: 20, y: 100, size: 12, font });
      await writeFile(join(root, 'figures', 'plot.pdf'), await pdf.save());
      // Generated/private files are present when the build snapshot is captured.
      await writeFile(join(root, 'main.aux'), 'synthetic aux\n');
      await writeFile(join(root, 'main.log'), 'synthetic log\n');
      await writeFile(join(root, '.env'), 'SECRET=do-not-export\n');
      await writeFile(join(root, 'id_rsa'), 'private-key-material\n');
      await projects.open(root);
      return { id: projects.snapshot().id, root };
    },
  };
}

async function build(
  h: Harness,
  id: string,
  overrides: Partial<BuildSettings> = {},
): Promise<ReturnType<BuildService['statusSync']>> {
  await h.builds.settings(id, { ...baseSettings, ...overrides });
  h.builds.request(id, false);
  await h.builds.idle(id);
  const state = await h.builds.status(id);
  expect(state.current?.status).toBe('succeeded');
  return state;
}

describe('SubmissionService', () => {
  it('reports a build-backed snapshot with bibliography and figure checks', async () => {
    const h = await harness();
    const { id } = await h.open();
    await build(h, id);

    const report = await h.submission.report(id);
    const check = (checkId: string) => report.checks.find((entry) => entry.id === checkId);
    expect(check('build-snapshot')?.status).toBe('pass');
    expect(check('main-document')?.status).toBe('pass');
    expect(check('bibliography')?.status).toBe('pass');
    expect(check('figures')?.status).toBe('pass');
    expect(report.sourceBytes).toBeGreaterThan(0);
    expect(report.bblAvailable).toBe(true);
    expect(report.figures).toBe(1);
    expect(report.included).toEqual(
      expect.arrayContaining([
        'main.tex',
        'sections/intro.tex',
        'references.bib',
        'main.bbl',
        'figures/plot.pdf',
      ]),
    );
    const excluded = report.excluded.map((entry) => entry.path);
    expect(excluded).toEqual(expect.arrayContaining(['main.aux', 'main.log', 'loom.build.json']));
    expect(report.included.some((path) => path.startsWith('.git/'))).toBe(false);
    expect(report.included).not.toContain('.env');
    expect(report.included).not.toContain('id_rsa');
    expect(report.excluded.map((entry) => entry.path)).toEqual(
      expect.arrayContaining(['.env', 'id_rsa']),
    );
  }, 30_000);

  it('archives the source as a valid ZIP without PDF, generated or private files', async () => {
    const h = await harness();
    const { id } = await h.open();
    await build(h, id);

    const { bytes, report } = await h.submission.archive(id);
    expect(report.kind).toBe('submission');
    const entries = unzipSync(bytes);
    const names = Object.keys(entries);
    expect(names).toEqual(
      expect.arrayContaining([
        'main.tex',
        'sections/intro.tex',
        'references.bib',
        'main.bbl',
        'figures/plot.pdf',
      ]),
    );
    expect(Buffer.from(entries['main.bbl']!).toString('utf8')).toContain(
      '\\begin{thebibliography}',
    );
    for (const unwanted of ['main.pdf', 'main.aux', 'main.log', '.git/HEAD', 'loom.build.json'])
      expect(names).not.toContain(unwanted);
    expect(names.some((name) => name.startsWith('.git/'))).toBe(false);
    expect(names).not.toContain('.env');
    expect(names).not.toContain('id_rsa');
  }, 30_000);

  it('records and persists a manifest with engine, revision, tools and hashes', async () => {
    const h = await harness();
    const { id } = await h.open();
    const state = await build(h, id);

    const manifest = state.successful!.manifest;
    expect(manifest).toBeDefined();
    expect(manifest!.engine).toBe('pdflatex');
    expect(manifest!.sourceRevision).toBe(h.projects.snapshot().sourceRevision);
    const main = manifest!.files.find((file) => file.path === 'main.tex');
    expect(main).toBeDefined();
    expect(main!.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(main!.bytes).toBeGreaterThan(0);
    expect(manifest!.files.some((file) => file.path === 'figures/plot.pdf')).toBe(true);
    expect(manifest!.tools.map((tool) => tool.name)).toEqual(
      expect.arrayContaining(['latexmk', 'pdflatex', 'bibtex', 'kpsewhich', 'veraPDF']),
    );
    expect(manifest!.distribution).toBe('TeX Live 2025');

    const reopened = new BuildService(h.projects, join(directory, 'cache'));
    try {
      const persisted = await reopened.status(id);
      expect(persisted.successful?.manifest).toEqual(manifest);
    } finally {
      reopened.dispose();
    }
    expect(await h.submission.manifest(id)).toEqual(manifest);
  }, 30_000);

  it('counts citations in included section files for the bibliography check', async () => {
    const h = await harness();
    const { id, root } = await h.open();
    await writeFile(
      join(root, 'main.tex'),
      '\\documentclass{article}\\begin{document}\\input{sections/intro}\\bibliography{references}\\end{document}\n',
    );
    await writeFile(join(root, 'sections/intro.tex'), 'Text \\cite{example2026}.\n');
    await h.projects.refresh();
    await build(h, id);
    const report = await h.submission.report(id);
    expect(report.citations).toBe(1);
    expect(report.checks.find((entry) => entry.id === 'bibliography')?.status).toBe('pass');
  }, 30_000);

  it('requires the main bibliography for reachable citations, ignoring comments and orphan files', async () => {
    const h = await harness();
    const { id, root } = await h.open();
    await writeFile(
      join(root, 'main.tex'),
      '\\documentclass{article}\\input{sections/intro}% \\cite{comment}',
    );
    await writeFile(join(root, 'orphan.tex'), '\\cite{unrelated}');
    await writeFile(join(root, 'other.bbl'), 'unrelated bibliography');
    expect((await h.submission.report(id)).citations).toBe(0);
    await writeFile(join(root, 'sections/intro.tex'), '\\include{sections/result}');
    await writeFile(join(root, 'sections/result.tex'), '\\Citep[see]{example2026}');
    const state = await build(h, id);
    const artifact = h.builds.artifact(id, state.successful!.id);
    await rm(join(artifact.directory, 'output', 'main.bbl'));
    const report = await h.submission.report(id);
    expect(report.citations).toBe(1);
    expect(report.bblAvailable).toBe(false);
    expect(report.checks.find((c) => c.id === 'bibliography')?.status).toBe('fail');
  }, 30_000);

  it('checks nested citations from an effective magic root before the first build', async () => {
    const h = await harness();
    const { id, root } = await h.open();
    await writeFile(join(root, 'main.tex'), '% !TEX root = paper.tex\n');
    await writeFile(join(root, 'paper.tex'), '\\documentclass{article}\\input{sections/intro}');
    await writeFile(join(root, 'sections/intro.tex'), '\\include{sections/results}');
    await writeFile(join(root, 'sections/results.tex'), '\\cite{example2026}');
    await h.builds.settings(id, { ...baseSettings, magic: true });
    const report = await h.submission.report(id);
    expect(report.root).toBe('paper.tex');
    expect(report.citations).toBe(1);
    expect(report.checks.find((c) => c.id === 'main-document')?.status).toBe('pass');
    expect(report.checks.find((c) => c.id === 'bibliography')?.status).toBe('warn');
    await writeFile(join(root, 'main.tex'), '% !TEX root = missing.tex\n');
    const fallback = await h.submission.report(id);
    expect(fallback.root).toBe('main.tex');
    expect(fallback.checks.find((c) => c.id === 'main-document')?.status).toBe('fail');
  });

  it('blocks a stale compiled ZIP after a disk edit before the watcher refreshes', async () => {
    const h = await harness();
    const { id, root } = await h.open();
    const state = await build(h, id);
    const buildId = state.successful!.id;
    const service = new ManuscriptService(h.projects, h.builds, h.store);
    const report = submissionReportSchema.parse(
      await service.command({ type: 'submission', projectId: id, buildId }),
    );
    const command = manuscriptCommandSchema.parse({
      type: 'submission-export',
      projectId: id,
      buildId,
      archiveId: report.archiveId,
    });
    const exported = await service.command(command);
    expect(exported.kind).toBe('submission-archive');
    if (exported.kind !== 'submission-archive') return;
    expect(exported.report).toEqual(report);
    expect(Buffer.from(unzipSync(exported.bytes)['sections/intro.tex']!).toString()).toBe(
      introSource,
    );
    await writeFile(join(root, 'sections/intro.tex'), 'Updated chapter');
    await expect(service.command(command)).rejects.toThrow(/Compile again/);
    expect(
      (await h.submission.report(id)).checks.find((c) => c.id === 'build-snapshot')?.status,
    ).toBe('fail');
    await expect(h.submission.archive(id, 'obsolete')).rejects.toThrow(/selected build/);
  }, 30_000);

  it('refuses to substitute a different draft after preflight, including no-build exports', async () => {
    const h = await harness();
    const { id, root } = await h.open();
    const report = await h.submission.report(id);
    await writeFile(join(root, 'main.tex'), plainSource + '% new version\n');
    await expect(h.submission.archive(id, undefined, report.archiveId)).rejects.toThrow(
      /Refresh the submission preflight/,
    );
    const refreshed = await h.submission.report(id);
    const exported = await h.submission.archive(id, undefined, refreshed.archiveId);
    expect(Buffer.from(unzipSync(exported.bytes)['main.tex']!).toString()).toContain(
      '% new version',
    );
  });

  it('checks accessibility metadata, tagging and alt text for a LuaLaTeX build', async () => {
    const h = await harness();
    const { id } = await h.open({ accessible: true });
    await build(h, id, { engine: 'lualatex' });

    const report = await h.submission.accessibility(id);
    expect(report.engine).toBe('lualatex');
    const check = (checkId: string) => report.checks.find((entry) => entry.id === checkId);
    expect(check('engine')?.status).toBe('pass');
    expect(check('document-metadata')?.status).toBe('pass');
    expect(check('tagging')?.status).toBe('pass');
    expect(check('alt-text')?.status).toBe('pass');
    expect(report.figures).toEqual([
      expect.objectContaining({
        path: 'main.tex',
        alt: 'A synthetic line plot of the measured result',
      }),
    ]);
    expect(report.veraPdf).toEqual(expect.objectContaining({ available: true, passed: true }));
    expect(report.pages).toBe(1);
  }, 30_000);

  it('exports a fallback manifest without a build and rejects a missing main document', async () => {
    const h = await harness();
    const { id } = await h.open();
    await h.builds.settings(id, baseSettings);

    const manifest = await h.submission.manifest(id);
    expect(manifest.engine).toBe('pdflatex');
    expect(manifest.sourceRevision).toBe(h.projects.snapshot().sourceRevision);
    expect(manifest.files.find((file) => file.path === 'main.tex')?.sha256).toMatch(
      /^[0-9a-f]{64}$/,
    );
    expect(manifest.tools.length).toBeGreaterThan(0);

    const ambiguous = join(directory, 'ambiguous');
    await mkdir(ambiguous);
    await writeFile(
      join(ambiguous, 'a.tex'),
      '\\documentclass{article}\n\\begin{document}A\\end{document}\n',
    );
    await writeFile(
      join(ambiguous, 'b.tex'),
      '\\documentclass{article}\n\\begin{document}B\\end{document}\n',
    );
    await h.projects.open(ambiguous);
    expect(h.projects.snapshot().rootId).toBeNull();
    await expect(h.submission.manifest(h.projects.snapshot().id)).rejects.toThrow(
      'Choose the main document before recording a build manifest.',
    );
  }, 30_000);
});
