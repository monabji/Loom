import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { unzipSync } from 'fflate';
import { createTwoFilesPatch } from 'diff';
import { parseHunks, revertHunks } from '../src/renderer/manuscript/diff';
import { ProjectService } from '../src/services/project/projects';
import { MetadataStore } from '../src/services/project/store';
import { HistoryStore } from '../src/services/project/history';
import { BuildService } from '../src/services/latex/builds';
import { ManuscriptService } from '../src/services/manuscript/service';
import { manuscriptValueSchema } from '../src/contracts/manuscript';

let directory: string;
let store: MetadataStore;
let history: HistoryStore;
let projects: ProjectService;
let builds: BuildService;
let service: ManuscriptService;
let root: string;

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'loom-workflow-'));
  root = join(directory, 'paper');
  await mkdir(root);
  await writeFile(
    join(root, 'main.tex'),
    '\\documentclass{article}\n\\begin{document}\nHello world. \\cite{example}\n\\end{document}\n',
  );
  await writeFile(
    join(root, 'references.bib'),
    '@article{example, author={Ada Example}, title={A Study}, journal={Journal}, year={2026}, doi={10.1000/example}}\n',
  );
  store = new MetadataStore(join(directory, 'data'));
  history = new HistoryStore(join(directory, 'history'));
  projects = new ProjectService(store, history);
  await projects.open(root);
  builds = new BuildService(projects, join(directory, 'cache'));
  service = new ManuscriptService(projects, builds, store);
});
afterEach(async () => {
  // Opening a project schedules its initial checkpoint asynchronously. Drain the
  // history queue before closing SQLite or removing the temporary directory.
  await projects.checkpointHistory('manual', 'Test teardown', true).catch(() => undefined);
  builds.dispose();
  store.close();
  history.close();
  await rm(directory, { recursive: true, force: true });
});

describe('manuscript workflow', () => {
  it('parses and reverts only the selected diff hunks', () => {
    const patch = [
      '--- a/paper.tex',
      '+++ b/paper.tex',
      '@@ -1,3 +1,3 @@',
      ' First line.',
      '-Old second line.',
      '+New second line.',
      ' Third line.',
      '@@ -10,2 +10,2 @@',
      ' Later context.',
      '-Old ending.',
      '+New ending.',
    ].join('\n');
    const hunks = parseHunks(patch);
    expect(hunks).toHaveLength(2);
    const current = [
      'First line.',
      'New second line.',
      'Third line.',
      ...Array.from({ length: 6 }, () => 'filler'),
      'Later context.',
      'New ending.',
    ].join('\n');
    const reverted = revertHunks(current, patch, [0]);
    expect(reverted.changed).toBe(1);
    expect(reverted.text).toContain('Old second line.');
    expect(reverted.text).toContain('New ending.');
    expect(() => revertHunks('changed\ntext', patch, [0])).toThrow(
      /changed after the diff was prepared/i,
    );
  });

  it('keeps an unselected EOF change and handles an empty version', () => {
    const middle = 'context\n'.repeat(12);
    const patch = createTwoFilesPatch(
      'a',
      'b',
      'old\n' + middle + 'last\n',
      'new\n' + middle + 'last',
    );
    expect(revertHunks('new\n' + middle + 'last', patch, [0]).text).toBe('old\n' + middle + 'last');
    expect(revertHunks('', createTwoFilesPatch('a', 'b', 'last', ''), [0]).text).toBe('last');
    expect(revertHunks('last\n', createTwoFilesPatch('a', 'b', '', 'last\n'), [0]).text).toBe('');
  });

  it.each([
    ['first\r\nlast\r\n', 'first\r\nlast', 'first\nlast'],
    ['first\r\nlast', 'first\r\nlast\r\n', 'first\nlast\n'],
  ])(
    'restores the selected final-newline change from a checkpoint (%#)',
    async (saved, edited, expectedText) => {
      const projectId = projects.snapshot().id;
      await writeFile(join(root, 'main.tex'), saved);
      await projects.refresh();
      const checkpoint = await projects.checkpointHistory('manual', 'Before EOF change', true);
      expect(checkpoint).not.toBeNull();
      await writeFile(join(root, 'main.tex'), edited);
      await projects.refresh();

      const report = await service.command({
        type: 'revision',
        projectId,
        checkpointId: checkpoint!.id,
      });
      const current = await service.command({ type: 'revision-text', projectId, path: 'main.tex' });
      if (report.kind !== 'revision' || current.kind !== 'revision-text')
        throw new Error('Missing revision.');
      expect(current.text).toBe(expectedText);
      const patch = report.files.find((file) => file.path === 'main.tex')!.patch;
      const restored = revertHunks(current.text, patch, [0]);
      expect(restored.changed).toBe(1);
      expect(restored.text).toBe(saved.replace(/\r\n/g, '\n'));
      expect(() => revertHunks(restored.text, patch, [0])).toThrow(/changed after the diff/);
      const result = await service.command({
        type: 'apply-review',
        projectId,
        path: 'main.tex',
        expectedText: current.text,
        nextText: restored.text,
      });
      expect(result.kind).toBe('applied');
      expect(await readFile(join(root, 'main.tex'), 'utf8')).toBe(saved);

      // Whole-checkpoint restore uses the blob and should preserve the same EOF.
      await writeFile(join(root, 'main.tex'), edited);
      await projects.refresh();
      await projects.run(() => projects.restoreCheckpoint(projectId, checkpoint!.id));
      expect(await readFile(join(root, 'main.tex'), 'utf8')).toBe(saved);
    },
  );

  it('returns an assistant brief when a venue switch has missing structure', async () => {
    const id = projects.snapshot().id;
    await writeFile(
      join(root, 'main.tex'),
      '\\section{Introduction}\nDraft text without a preamble.\n',
    );
    await projects.refresh();
    const blocked = await service.command({
      type: 'venue-preview',
      projectId: id,
      templateId: 'ieee-conference',
    });
    expect(blocked.kind).toBe('venue-blocked');
    if (blocked.kind !== 'venue-blocked') return;
    expect(blocked.path).toBe('main.tex');
    expect(blocked.blockers.map((blocker) => blocker.id)).toEqual(['documentclass', 'document']);
    expect(blocked.brief).toContain('Complete the venue switch to IEEE conference (IEEE)');
    expect(blocked.brief).toContain('\\documentclass[conference]{IEEEtran}');
    expect(blocked.brief).toContain('% TODO:');
    expect(manuscriptValueSchema.parse(blocked).kind).toBe('venue-blocked');
  });

  it('diagnoses a fresh single-file draft before a build root is selected without editing it', async () => {
    const fresh = join(directory, 'new-paper');
    await mkdir(fresh);
    const draft = '\\section{Introduction}\nDraft text without a preamble.\n';
    const path = 'main.tex';
    await writeFile(join(fresh, path), draft);
    const opened = await projects.open(fresh);
    expect(opened.rootId).toBeNull();
    const projectId = opened.id;
    const templateId = 'ieee-conference';
    const command = { type: 'venue-preview' as const, projectId, templateId };
    const blocked = await service.command(command);
    expect(blocked.kind).toBe('venue-blocked');
    if (blocked.kind !== 'venue-blocked') return;
    expect(blocked.path).toBe(path);
    expect(blocked.blockers.map((blocker) => blocker.id)).toEqual([
      'source',
      'documentclass',
      'document',
    ]);
    expect(blocked.brief).toContain('Main file: main.tex');
    expect(blocked.brief).toContain('Do not invent authors');
    expect(manuscriptValueSchema.parse(blocked).kind).toBe('venue-blocked');
    expect(projects.snapshot().rootId).toBeNull();
    await expect(
      service.command({
        type: 'apply-review',
        projectId,
        path,
        venue: true,
        expectedText: draft,
        nextText: 'Unsafe change',
      }),
    ).rejects.toThrow();
    expect(projects.buildContext(projectId).files.find((file) => file.path === path)?.text).toBe(
      draft,
    );

    await writeFile(join(fresh, 'other.tex'), '\\section{Another candidate}');
    await projects.refresh();
    expect(await service.command(command)).toMatchObject({
      kind: 'venue-blocked',
      path: null,
      blockers: [{ id: 'source' }],
    });

    const file = projects.snapshot().files.find((entry) => entry.path === path)!;
    await projects.command({ type: 'root', fileId: file.id });
    expect(await service.command(command)).toMatchObject({
      kind: 'venue-blocked',
      path,
      blockers: [{ id: 'documentclass' }, { id: 'document' }],
    });
  });

  it('previews, applies and checks the selected build root without touching main.tex', async () => {
    const projectId = projects.snapshot().id;
    const source =
      '\\documentclass[\n12pt\n]{article}\\title{Keep me}\\author{Ada}\n\\begin{document}Chosen.\\end{document}';
    await writeFile(join(root, 'chosen.tex'), source);
    await projects.refresh();
    const chosen = projects.snapshot().files.find((file) => file.path === 'chosen.tex')!;
    await projects.command({ type: 'root', fileId: chosen.id });
    const templateId = 'ieee-conference';
    const preview = await service.command({ type: 'venue-preview', projectId, templateId });
    expect(preview.kind).toBe('venue');
    if (preview.kind !== 'venue') return;
    expect(preview.path).toBe('chosen.tex');
    expect(preview.expected).toBe(source);
    expect(preview.next).toContain(
      '\\documentclass[conference]{IEEEtran}\\title{Keep me}\\author{Ada}',
    );
    await service.command({
      type: 'apply-review',
      projectId,
      path: preview.path,
      venue: true,
      expectedText: preview.expected,
      nextText: preview.next,
    });
    await projects.refresh();
    const files = projects.buildContext(projectId).files;
    expect(files.find((f) => f.path === 'chosen.tex')?.text).toBe(preview.next);
    expect(files.find((f) => f.path === 'main.tex')?.text).toContain(
      '\\documentclass{article}\n\\begin{document}\nHello world.',
    );
    const check = await service.command({ type: 'template-check', projectId, templateId });
    expect(check.kind).toBe('template-check');
    if (check.kind === 'template-check')
      expect(check.checks.find((c) => c.id === 'document-class')?.status).toBe('pass');
  });

  it('follows the effective magic root only when magic comments are enabled', async () => {
    const projectId = projects.snapshot().id;
    await writeFile(join(root, 'chapter.tex'), '% !TEX root = main.tex\n\\section{No class}');
    await projects.refresh();
    const chapter = projects.snapshot().files.find((file) => file.path === 'chapter.tex')!;
    await projects.command({ type: 'root', fileId: chapter.id });
    const command = { type: 'venue-preview' as const, projectId, templateId: 'article' };
    const preview = await service.command(command);
    expect(preview).toMatchObject({ kind: 'venue', path: 'main.tex' });
    if (preview.kind !== 'venue') return;
    await builds.settings(projectId, { ...builds.statusSync(projectId).settings, magic: false });
    await expect(
      service.command({
        type: 'apply-review',
        projectId,
        venue: true,
        path: preview.path,
        expectedText: preview.expected,
        nextText: preview.next,
      }),
    ).rejects.toThrow('build root changed');
    expect(
      projects.buildContext(projectId).files.find((file) => file.path === 'main.tex')?.text,
    ).toBe(preview.expected);
    expect(await service.command(command)).toMatchObject({
      kind: 'venue-blocked',
      path: 'chapter.tex',
    });
  });

  it('previews a venue switch and checks template compliance', async () => {
    const id = projects.snapshot().id;
    const preview = await service.command({
      type: 'venue-preview',
      projectId: id,
      templateId: 'ieee-conference',
    });
    expect(preview.kind).toBe('venue');
    if (preview.kind !== 'venue') return;
    expect(preview.next).toContain('IEEEtran');
    expect(preview.next).toContain('Hello world.');
    const check = await service.command({
      type: 'template-check',
      projectId: id,
      templateId: 'article',
    });
    expect(check.kind).toBe('template-check');
    if (check.kind !== 'template-check') return;
    expect(check.checks.some((entry) => entry.id === 'title-author')).toBe(true);
  });

  it('returns current revision text and applies a safe hunk result', async () => {
    const id = projects.snapshot().id;
    const text = await service.command({
      type: 'revision-text',
      projectId: id,
      path: 'main.tex',
    });
    expect(text.kind).toBe('revision-text');
    if (text.kind !== 'revision-text') return;
    expect(text.text).toContain('Hello world.');
    await service.command({
      type: 'apply-review',
      projectId: id,
      path: 'main.tex',
      expectedText: text.text,
      nextText: text.text.replace('Hello world.', 'Hello revised world.'),
    });
    await projects.refresh();
    const refreshed = await projects.buildContext(id);
    expect(refreshed.files.find((file) => file.path === 'main.tex')?.text).toContain(
      'Hello revised world.',
    );
    await expect(
      service.command({
        type: 'apply-review',
        projectId: id,
        path: 'main.tex',
        expectedText: text.text,
        nextText: 'stale',
      }),
    ).rejects.toThrow(/changed after the preview/i);
  });

  it('looks up Crossref metadata with a deterministic fake fetcher', async () => {
    const id = projects.snapshot().id;
    let requested = '';
    const fetcher = (async (url: string) => {
      requested = url;
      return {
        ok: true,
        json: async () => ({
          message: {
            items: [
              {
                DOI: '10.1000/example.2026',
                title: ['A Lookup Result'],
                author: [{ given: 'Ada', family: 'Example' }],
                issued: { 'date-parts': [[2026]] },
                'container-title': ['Journal of Tests'],
                type: 'journal-article',
              },
            ],
          },
        }),
      } as Response;
    }) as typeof fetch;
    const lookupService = new ManuscriptService(projects, builds, store, fetcher);
    const result = await lookupService.command({
      type: 'lookup',
      projectId: id,
      provider: 'crossref',
      query: 'A Lookup Result',
    });
    expect(result.kind).toBe('lookup');
    if (result.kind !== 'lookup') return;
    expect(requested).toContain('api.crossref.org');
    expect(result.records[0]?.title).toBe('A Lookup Result');
    expect(result.records[0]?.bibtex).toContain('@article');
    expect(result.destination).toBe('api.crossref.org');
  });

  it('looks up local Better BibTeX items', async () => {
    const id = projects.snapshot().id;
    const fetcher = (async (url: string, init?: RequestInit) => {
      expect(url).toBe('http://127.0.0.1:23119/better-bibtex/json-rpc');
      expect(JSON.parse(String(init?.body)).method).toBe('item.search');
      return {
        ok: true,
        json: async () => ({
          result: [
            {
              citekey: 'ada2026Example',
              title: 'A Better BibTeX Item',
              creators: [{ firstName: 'Ada', lastName: 'Example' }],
              date: '2026',
              DOI: '10.1000/bbt',
              itemType: 'journalArticle',
              publicationTitle: 'Journal of Local Libraries',
            },
          ],
        }),
      } as Response;
    }) as typeof fetch;
    const bbtService = new ManuscriptService(projects, builds, store, fetcher);
    const result = await bbtService.command({
      type: 'lookup',
      projectId: id,
      provider: 'betterbibtex',
      query: 'Better BibTeX Item',
    });
    expect(result.kind).toBe('lookup');
    if (result.kind !== 'lookup') return;
    expect(result.records[0]?.key).toBe('ada2026Example');
    expect(result.records[0]?.bibtex).toContain('@article{ada2026Example');
    expect(result.destination).toContain('127.0.0.1');
  });

  it('exports a portable archive with checkpoints, review comments and manifest', async () => {
    const id = projects.snapshot().id;
    await projects.checkpointHistory('manual', 'Before portable', true);
    const now = new Date().toISOString();
    await service.command({
      type: 'review-save',
      projectId: id,
      comment: {
        id: 'portable-comment',
        page: null,
        x: null,
        y: null,
        path: 'main.tex',
        line: 2,
        quote: '',
        body: 'Check this sentence.',
        author: 'Reviewer',
        createdAt: now,
        updatedAt: now,
        resolved: false,
        severity: 'note',
      },
    });
    const result = await service.command({ type: 'portable', projectId: id });
    expect(result.kind).toBe('portable-archive');
    if (result.kind !== 'portable-archive') return;
    const files = unzipSync(result.bytes);
    expect(files['paper/main.tex']).toBeTruthy();
    expect(files['.loom/review.json']).toBeTruthy();
    expect(files['.loom/checkpoints.json']).toBeTruthy();
    expect(files['.loom/manifest.json']).toBeTruthy();
    expect(files['EXIT.md']).toBeTruthy();
    expect(result.checkpoints).toBeGreaterThan(0);
    const review = JSON.parse(Buffer.from(files['.loom/review.json']!).toString('utf8'));
    expect(review.comments[0].body).toBe('Check this sentence.');
  });
});
