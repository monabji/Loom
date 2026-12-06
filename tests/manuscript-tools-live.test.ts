import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { ProjectService } from '../src/services/project/projects';
import { MetadataStore } from '../src/services/project/store';
import { BuildService } from '../src/services/latex/builds';
import { QualityService } from '../src/services/manuscript/quality';

let directory: string;
let store: MetadataStore;
let projects: ProjectService;
let builds: BuildService;
let quality: QualityService;
let root: string;

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'loom-tools-live-'));
  root = join(directory, 'paper');
  await mkdir(join(root, 'sections'), { recursive: true });
  await writeFile(
    join(root, 'main.tex'),
    '\\documentclass{article}\n\\begin{document}\n\\section{Introduction}\nThis is a tset sentence.\n\\end{document}\n',
  );
  await writeFile(join(root, 'sections', 'body.tex'), 'Body text.\n');
  store = new MetadataStore(join(directory, 'data'));
  projects = new ProjectService(store);
  await projects.open(root);
  builds = new BuildService(projects, join(directory, 'cache'));
  quality = new QualityService(builds);
});
afterEach(async () => {
  builds.dispose();
  store.close();
  await rm(directory, { recursive: true, force: true });
});

describe.skipIf(process.env.LOOM_TEST_TEX !== '1')('live TeX tool adapters', () => {
  it('detects latexindent, chktex, latexdiff and kpsewhich', async () => {
    await builds.detect();
    for (const name of ['latexindent', 'chktex', 'latexdiff', 'kpsewhich'] as const)
      expect(builds.tool(name)?.available, `${name} availability`).toBe(true);
  }, 30_000);

  it('formats with real latexindent and reports chktex findings', async () => {
    const input = await projects.buildContext(projects.snapshot().id);
    const file = input.files.find((entry) => entry.path === 'main.tex')!;
    const formatted = await quality.format(input, file.id, file.text!, 'auto');
    expect(formatted.tool).toBe('latexindent');
    expect(formatted.text.length).toBeGreaterThan(0);
    const issues = await quality.lint(
      input,
      file.id,
      '\\documentclass{article}\n\\begin{document}\n\\section{Test}\nHe said "hello".\\label{missing-end}\n\\end{document}\n',
    );
    expect(issues.some((issue) => issue.rule === 'chktex')).toBe(true);
  }, 30_000);
});
