import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { unzipSync } from 'fflate';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { MetadataStore } from '../src/services/project/store';
import { ProjectService } from '../src/services/project/projects';
import { BuildService } from '../src/services/latex/builds';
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
    expect(check('inline-figures')?.status).toBe('pass');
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

  it('reports accessibility metadata, requested tagging and source alt text for a LuaLaTeX build', async () => {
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

  it.each([
    { withAlt: false, preflightStatus: 'warn', accessibilityStatus: 'fail' },
    { withAlt: true, preflightStatus: 'pass', accessibilityStatus: 'pass' },
  ])(
    'reports nested inline TikZ from a captured section when alt text is present: $withAlt',
    async ({ withAlt, preflightStatus, accessibilityStatus }) => {
      const h = await harness();
      const { id, root } = await h.open({ accessible: true });
      const nested = String.raw`\begin{tikzpicture}\node {\tikz{\draw (0,0)--(1,0);}};\end{tikzpicture}`;
      const openFigure = withAlt
        ? String.raw`\tagstructbegin{tag=Figure,alt={A {nested} diagram, with a horizontal edge}}\tagmcbegin{tag=Figure}`
        : String.raw`\tagstructbegin{tag=Figure,alt={A {nested} diagram, with a horizontal edge}}\tagmcbegin{tag=P}`;
      await writeFile(
        join(root, 'sections', 'intro.tex'),
        [
          introSource.trimEnd(),
          openFigure,
          nested,
          String.raw`\tagmcend\tagstructend`,
          String.raw`\tagmcbegin{artifact}${nested}\tagmcend`,
        ].join('\n'),
      );
      await h.projects.refresh();
      const state = await build(h, id, { engine: 'lualatex' });

      const preflight = await h.submission.report(id, state.successful!.id);
      expect(preflight.figures).toBe(1);
      expect(preflight.checks.find((entry) => entry.id === 'figures')?.status).toBe('pass');
      expect(preflight.checks.find((entry) => entry.id === 'inline-figures')).toMatchObject({
        status: preflightStatus,
        detail: expect.stringContaining(
          withAlt ? '1 inline TikZ diagram(s)' : '1 of 1 inline TikZ',
        ),
      });

      const accessibility = await h.submission.accessibility(id, state.successful!.id);
      expect(accessibility.checks.find((entry) => entry.id === 'alt-text')).toMatchObject({
        status: accessibilityStatus,
        detail: expect.stringContaining('in the source'),
      });
      expect(accessibility.figures).toHaveLength(2);
      expect(accessibility.figures).toContainEqual({
        path: 'sections/intro.tex',
        line: 4,
        alt: withAlt ? 'A {nested} diagram, with a horizontal edge' : null,
      });
    },
    30_000,
  );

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

it('counts citations in included chapters and requires the correct bibliography output', async () => {
  const h = await harness();
  const { id, root } = await h.open();
  await writeFile(
    join(root, 'main.tex'),
    String.raw`\documentclass{article}
 % \cite{comment}
 \begin{document}\input{sections/intro}\end{document}`,
  );
  await writeFile(join(root, 'sections/intro.tex'), String.raw`Study \cite{example2026}.`);
  await writeFile(join(root, 'other.bbl'), 'unrelated');
  await h.projects.refresh();
  const report = await h.submission.report(id);
  expect(report.citations).toBe(1);
  expect(report.bblAvailable).toBe(false);
  expect(report.checks.find((check) => check.id === 'bibliography')?.status).toBe('warn');
  await expect(h.submission.archive(id, 'superseded')).rejects.toThrow('Refresh checks');
});
