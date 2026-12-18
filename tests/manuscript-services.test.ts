import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { PDFArray, PDFDict, PDFDocument, PDFName, StandardFonts, rgb } from 'pdf-lib';
import { MetadataStore } from '../src/services/project/store';
import { HistoryStore } from '../src/services/project/history';
import { ProjectService } from '../src/services/project/projects';
import { BuildService } from '../src/services/latex/builds';
import { TemplateService } from '../src/services/manuscript/templates';
import { QualityService, builtinFormat } from '../src/services/manuscript/quality';
import { ReviewService } from '../src/services/manuscript/review';
import { RevisionService } from '../src/services/manuscript/revision';
import { templateMetadata } from '../src/domain/templates';
import { ManuscriptService } from '../src/services/manuscript/service';
import { parseHunks } from '../src/renderer/manuscript/diff';
import {
  type ManuscriptComment,
  manuscriptCommandSchema,
  manuscriptValueSchema,
  revisionReportSchema,
} from '../src/contracts/manuscript';

function comment(overrides: Partial<ManuscriptComment> = {}): ManuscriptComment {
  return {
    id: 'comment-1',
    page: 1,
    x: 0.25,
    y: 0.3,
    path: null,
    line: null,
    quote: 'the central claim',
    body: 'Please qualify this claim or cite stronger evidence.',
    author: 'Reviewer',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    resolved: false,
    severity: 'issue',
    ...overrides,
  };
}

describe('TemplateService', () => {
  let directory: string, store: MetadataStore, projects: ProjectService, builds: BuildService;
  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'loom-manuscript-template-'));
    store = new MetadataStore(join(directory, 'data'));
    projects = new ProjectService(store);
    builds = new BuildService(projects, join(directory, 'cache'));
  });
  afterEach(async () => {
    builds.dispose();
    store.close();
    await rm(directory, { recursive: true, force: true });
  });

  it('lists the whole gallery and creates an article project from the template files', async () => {
    const templates = new TemplateService(projects, builds);
    const list = templates.list();
    const expected = templateMetadata();
    expect(list.map((template) => template.id)).toEqual(expected.map((template) => template.id));
    expect(list.length).toBeGreaterThan(0);
    expect(new Set(list.map((template) => template.id)).size).toBe(list.length);
    for (const template of list) {
      expect(template.fileCount).toBe(template.filePaths.length);
      expect(template.filePaths).toContain('main.tex');
    }

    const destination = join(directory, 'article-paper');
    const { project, warnings } = await templates.create('article', destination);
    expect(warnings).toEqual([]);
    expect(await readFile(join(destination, 'main.tex'), 'utf8')).toContain(
      '\\documentclass[11pt]{article}',
    );
    expect(await readFile(join(destination, 'sections/introduction.tex'), 'utf8')).toContain(
      '\\section{Introduction}',
    );
    expect(await readFile(join(destination, 'references.bib'), 'utf8')).toContain(
      '@article{example2026,',
    );

    expect(projects.snapshot().id).toBe(project.id);
    expect(project.files.map((file) => file.path)).toEqual(
      expect.arrayContaining(['main.tex', 'sections/introduction.tex', 'references.bib']),
    );
    const root = project.files.find((file) => file.id === project.rootId);
    expect(root?.path).toBe('main.tex');

    await expect(templates.create('article', destination)).rejects.toThrow(/already exists/i);
  });
});

describe('QualityService', () => {
  const mainSource = `\\documentclass{article}
\\begin{document}
\\section{Introduction}
We study a reproducible problem in this short paper. The analysis separates observed evidence from the claims that remain untested, and it records the exact procedure so another group can repeat it.

\\section{Method}
The method evaluates $x^2$ and cites \\cite{example2026}. We report the measurement error alongside every estimate and explain why the chosen sample bounds the conclusion.
\\bibliographystyle{plain}
\\bibliography{references}
\\end{document}
`;
  const bibSource = `@article{example2026,
  author = {Example, Ada},
  title = {A Reproducible Starter Reference},
  journal = {Journal of Reproducible Research},
  year = {2026}
}
`;
  let directory: string, store: MetadataStore, projects: ProjectService, builds: BuildService;
  let quality: QualityService, projectId: string, input: ReturnType<ProjectService['buildContext']>;
  let mainId: string;
  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'loom-manuscript-quality-'));
    const root = join(directory, 'paper');
    await mkdir(root);
    await writeFile(join(root, 'main.tex'), mainSource);
    await writeFile(join(root, 'references.bib'), bibSource);
    store = new MetadataStore(join(directory, 'data'));
    projects = new ProjectService(store);
    await projects.open(root);
    builds = new BuildService(projects, join(directory, 'cache'));
    quality = new QualityService(builds);
    projectId = projects.snapshot().id;
    input = projects.buildContext(projectId);
    mainId = input.files.find((file) => file.path === 'main.tex')!.id;
  });
  afterEach(async () => {
    builds.dispose();
    store.close();
    await rm(directory, { recursive: true, force: true });
  });

  it('formats indentation and trailing whitespace without reflowing prose', () => {
    const longProse =
      'This sentence is deliberately much longer than any conventional formatter line width so the built-in formatter must keep every word on the same line rather than reflowing the prose.';
    const source = `\\begin{document}
\\section{Introduction}
${longProse}   
  \\begin{itemize}
      \\item First point   
  \\end{itemize}
\\end{document}  
`;
    const formatted = builtinFormat(source);
    expect(formatted).toBe(`\\begin{document}

  \\section{Introduction}
  ${longProse}
  \\begin{itemize}
    \\item First point
  \\end{itemize}
\\end{document}
`);
    expect(formatted).not.toContain('  \n');
    expect(builtinFormat(formatted)).toBe(formatted);
  });

  it('summarizes words, sections and citations for an open project', () => {
    const overview = quality.overview(input);
    expect(overview.kind).toBe('overview');
    expect(overview.words).toBeGreaterThan(30);
    expect(overview.citations).toBe(1);
    expect(overview.mathExpressions).toBe(1);
    expect(overview.sections.map((section) => section.title)).toEqual(['Introduction', 'Method']);
    expect(overview.sections.every((section) => section.path === 'main.tex')).toBe(true);
    expect(overview.references.entries).toBe(1);
    expect(overview.texFiles).toBe(1);
  });

  it('finds spelling mistakes with the bundled dictionary and undefined references', async () => {
    const text = `\\documentclass{article}
\\begin{document}
We recieve the result from \\ref{sec:missing}.
\\end{document}
`;
    const issues = await quality.lint(input, mainId, text);
    const spelling = issues.find((issue) => issue.kind === 'spelling');
    expect(spelling).toBeDefined();
    expect(spelling!.rule).toBe('spelling');
    expect(spelling!.message).toContain('recieve');
    expect(spelling!.suggestion).toBe('receive');
    const undefinedReference = issues.find((issue) => issue.rule === 'undefined-reference');
    expect(undefinedReference).toBeDefined();
    expect(undefinedReference!.severity).toBe('error');
    expect(undefinedReference!.path).toBe('main.tex');
  });

  it('returns the math expression under a $...$ offset', async () => {
    const text = 'The value $E = mc^2$ is famous.\n';
    const value = await quality.hover(input, mainId, text, text.indexOf('mc'));
    expect(value).toEqual({
      kind: 'math',
      from: text.indexOf('$'),
      to: text.lastIndexOf('$') + 1,
      tex: 'E = mc^2',
      display: false,
    });
  });
});

describe('ReviewService', () => {
  let directory: string, store: MetadataStore, projects: ProjectService, review: ReviewService;
  let projectId: string;
  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'loom-manuscript-review-'));
    const root = join(directory, 'paper');
    await mkdir(root);
    await writeFile(join(root, 'main.tex'), '\\documentclass{article}\n');
    store = new MetadataStore(join(directory, 'data'));
    projects = new ProjectService(store);
    await projects.open(root);
    review = new ReviewService(projects, store);
    projectId = projects.snapshot().id;
  });
  afterEach(async () => {
    store.close();
    await rm(directory, { recursive: true, force: true });
  });

  it('saves, lists, updates and deletes review comments through the metadata store', () => {
    const later = comment({
      id: 'comment-2',
      createdAt: '2026-01-02T00:00:00.000Z',
      updatedAt: '2026-01-02T00:00:00.000Z',
      body: 'The second remark.',
      severity: 'note',
    });
    const earlier = comment();
    expect(review.save(projectId, later).map((entry) => entry.id)).toEqual(['comment-2']);
    expect(review.save(projectId, earlier).map((entry) => entry.id)).toEqual(
      expect.arrayContaining(['comment-1', 'comment-2']),
    );
    expect(review.list(projectId).map((entry) => entry.id)).toEqual(['comment-1', 'comment-2']);

    const updated = review.save(
      projectId,
      comment({ body: 'Updated guidance.', resolved: true, updatedAt: '2026-01-03T00:00:00.000Z' }),
    );
    expect(updated).toHaveLength(2);
    expect(updated.find((entry) => entry.id === 'comment-1')?.body).toBe('Updated guidance.');
    expect(updated.find((entry) => entry.id === 'comment-1')?.resolved).toBe(true);
    expect(review.delete(projectId, 'comment-2').map((entry) => entry.id)).toEqual(['comment-1']);
    expect(review.list(projectId)).toHaveLength(1);
    expect(() => review.list('another-project')).toThrow(/open project changed/i);
  });

  it('adds PDF text annotations and a review notes page to a one-page PDF', async () => {
    const source = await PDFDocument.create();
    const font = await source.embedFont(StandardFonts.Helvetica);
    const page = source.addPage([595, 842]);
    page.drawText('Synthetic manuscript', { x: 54, y: 760, size: 18, font, color: rgb(0, 0, 0) });
    const pdfPath = join(directory, 'synthetic.pdf');
    await writeFile(pdfPath, await source.save());

    const first = comment();
    const second = comment({
      id: 'comment-2',
      x: 0.7,
      y: 0.6,
      severity: 'suggestion',
      body: 'Consider moving this to the results section.',
    });
    const annotated = await review.annotatedPdf(projectId, pdfPath, [first, second]);
    expect(Buffer.from(annotated.subarray(0, 5)).toString('latin1')).toBe('%PDF-');

    const reloaded = await PDFDocument.load(annotated);
    expect(reloaded.getPageCount()).toBe(2);
    const [original, notes] = reloaded.getPages();
    expect(notes).toBeDefined();
    const annotations = original!.node.lookupMaybe(PDFName.of('Annots'), PDFArray);
    expect(annotations).toBeDefined();
    expect(annotations!.size()).toBe(2);
    for (let index = 0; index < annotations!.size(); index++) {
      const annotation = annotations!.lookup(index, PDFDict);
      expect(annotation.get(PDFName.of('Subtype'))).toBe(PDFName.of('Text'));
      expect(annotation.lookup(PDFName.of('Contents'))).toBeDefined();
    }
  });
});

describe('RevisionService', () => {
  let directory: string,
    root: string,
    store: MetadataStore,
    history: HistoryStore,
    projects: ProjectService,
    builds: BuildService,
    revision: RevisionService;
  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'loom-manuscript-revision-'));
    root = join(directory, 'paper');
    await mkdir(root);
    await writeFile(join(root, 'main.tex'), 'First draft.\nSecond line.\n');
    store = new MetadataStore(join(directory, 'data'));
    history = new HistoryStore(join(directory, 'history'));
    projects = new ProjectService(store, history);
    await projects.open(root);
    builds = new BuildService(projects, join(directory, 'cache'));
    revision = new RevisionService(projects, builds);
  });
  afterEach(async () => {
    await projects.checkpointHistory('manual', 'Test cleanup', true).catch(() => undefined);
    builds.dispose();
    history.close();
    store.close();
    await rm(directory, { recursive: true, force: true });
  });

  it('previews only complete hunks and exports changes beyond both UI limits', async () => {
    const projectId = projects.snapshot().id;
    const middle = 'unchanged\n'.repeat(16);
    const before = 'old header\n' + middle + 'old tail\n';
    const removed = 'removed text '.repeat(10_000) + 'removed end\n';
    await writeFile(join(root, 'main.tex'), before);
    await writeFile(join(root, 'removed.tex'), removed);
    await projects.command({ type: 'refresh' });
    const checkpoint =
      (await projects.checkpointHistory('manual', 'Before changes', true)) ??
      projects.historyList(projectId)[0]!;
    await projects.command({
      type: 'delete',
      fileId: projects.snapshot().files.find((file) => file.path === 'removed.tex')!.id,
    });
    const after = 'new header\n' + middle + 'α'.repeat(270_000) + 'modified end\n';
    const added = 'added text '.repeat(10_000) + 'added end\n';
    await writeFile(join(root, 'main.tex'), after);
    await writeFile(join(root, 'added.tex'), added);
    await projects.command({ type: 'refresh' });

    const service = new ManuscriptService(projects, builds, store);
    const request = { projectId, checkpointId: checkpoint.id };
    const report = revisionReportSchema.parse(
      await service.command({ type: 'revision', ...request }),
    );
    expect(report.moreFiles).toBe(false);
    expect(report.files).toHaveLength(3);
    expect(report.files.every((file) => file.truncated)).toBe(true);
    const modified = report.files.find((file) => file.path === 'main.tex')!;
    expect(parseHunks(modified.patch)).toHaveLength(1);
    expect(modified.patch).toContain('+new header');
    expect(modified.patch).not.toContain('old tail');
    expect(modified).toMatchObject({ additions: 2, deletions: 2 });
    const command = manuscriptCommandSchema.parse({ type: 'revision-export', ...request });
    const result = manuscriptValueSchema.parse(await service.command(command));
    if (result.kind !== 'revision-export') throw new Error('Expected a revision diff.');
    const exported = Buffer.from(result.bytes).toString('utf8');
    expect(exported).toContain('+' + after.split('\n').at(-2)! + '\n');
    expect(exported).toContain('+' + added);
    expect(exported).toContain('-' + removed);
    expect(parseHunks(exported)).toHaveLength(4);
  });

  it('exports every reviewed file even when the preview is full', async () => {
    const projectId = projects.snapshot().id;
    const checkpoint =
      (await projects.checkpointHistory('manual', 'Original', true)) ??
      projects.historyList(projectId)[0]!;
    await Promise.all(
      Array.from({ length: 201 }, (_, index) =>
        writeFile(join(root, `part-${index}.tex`), `Part ${index}\n`),
      ),
    );
    await projects.command({ type: 'refresh' });
    const report = revisionReportSchema.parse(await revision.report(projectId, checkpoint.id));
    expect(report.files).toHaveLength(200);
    expect(report.moreFiles).toBe(true);
    const exported = Buffer.from(await revision.exportDiff(projectId, checkpoint.id)).toString(
      'utf8',
    );
    expect(exported.match(/^## added:/gm)).toHaveLength(201);
    expect(exported).toContain('+Part 200\n');
  });

  it('rejects the export instead of hiding an unreadable checkpoint file', async () => {
    const projectId = projects.snapshot().id;
    const checkpoint =
      (await projects.checkpointHistory('manual', 'Original', true)) ??
      projects.historyList(projectId)[0]!;
    const { hash } = projects.historyFiles(projectId, checkpoint.id)[0]!;
    await writeFile(join(root, 'main.tex'), 'changed\n');
    await projects.command({ type: 'refresh' });
    await writeFile(join(directory, 'history', 'blobs', hash.slice(0, 2), hash), 'corrupt');
    await expect(revision.exportDiff(projectId, checkpoint.id)).rejects.toThrow(/damaged/);
  });

  it('reports a modified file against a checkpoint and applies corrected text', async () => {
    const projectId = projects.snapshot().id;
    const checkpoint =
      (await projects.checkpointHistory('manual', 'Before revision', true)) ??
      projects.historyList(projectId)[0];
    expect(checkpoint).toBeDefined();

    await writeFile(join(root, 'main.tex'), 'Revised draft.\nSecond line.\n');
    await projects.command({ type: 'refresh' });

    const report = await revision.report(projectId, checkpoint.id);
    expect(report.kind).toBe('revision');
    expect(report.checkpointId).toBe(checkpoint.id);
    const modified = report.files.find((file) => file.path === 'main.tex');
    expect(modified).toBeDefined();
    expect(modified!.status).toBe('modified');
    expect(modified!.additions).toBeGreaterThan(0);
    expect(modified!.deletions).toBeGreaterThan(0);
    expect(modified!.patch).toContain('-First draft.');
    expect(modified!.patch).toContain('+Revised draft.');

    const corrected = 'Revised draft, with the reviewer correction.\nSecond line.\n';
    const snapshot = await revision.apply(
      projectId,
      'main.tex',
      'Revised draft.\nSecond line.\n',
      corrected,
    );
    expect(await readFile(join(root, 'main.tex'), 'utf8')).toBe(corrected);
    expect(snapshot.id).toBe(projectId);

    await expect(
      revision.apply(projectId, 'main.tex', 'Revised draft.\nSecond line.\n', 'stale\n'),
    ).rejects.toThrow(/changed after the preview/i);
    expect(await readFile(join(root, 'main.tex'), 'utf8')).toBe(corrected);
  });
});
