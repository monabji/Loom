import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { MetadataStore } from '../src/services/project/store';
import { ProjectService } from '../src/services/project/projects';
import { BuildService } from '../src/services/latex/builds';
import { TemplateService } from '../src/services/manuscript/templates';
import { unzipSync } from 'fflate';
import { SubmissionService } from '../src/services/manuscript/submission';

let directory: string;
let store: MetadataStore;
let projects: ProjectService;
let builds: BuildService;
let templates: TemplateService;
let submission: SubmissionService;

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'loom-access-live-'));
  store = new MetadataStore(join(directory, 'data'));
  projects = new ProjectService(store);
  builds = new BuildService(projects, join(directory, 'cache'));
  templates = new TemplateService(projects, builds);
  submission = new SubmissionService(projects, builds);
});
afterEach(async () => {
  builds.dispose();
  store.close();
  await rm(directory, { recursive: true, force: true });
});

describe.skipIf(process.env.LOOM_TEST_TEX !== '1')('live accessible PDF workflow', () => {
  it('builds the PDF/UA-2 template and validates it with veraPDF', async () => {
    const created = await templates.create('accessible-article', join(directory, 'accessible'));
    const id = created.project.id;
    builds.request(id, true);
    await builds.idle(id);
    const state = await builds.status(id);
    expect(state.current?.status, state.current?.log.slice(-2000)).toBe('succeeded');
    expect(state.current?.manifest?.engine).toBe('lualatex');
    const report = await submission.accessibility(id);
    const check = (id: string) => report.checks.find((entry) => entry.id === id);
    expect(check('engine')?.status).toBe('pass');
    expect(check('document-metadata')?.status).toBe('pass');
    expect(check('tagging')?.status).toBe('pass');
    expect(check('language')?.status).toBe('pass');
    expect(check('alt-text')?.status).toBe('pass');
    expect(report.veraPdf?.available).toBe(true);
    expect(report.veraPdf?.passed, report.veraPdf?.message).toBe(true);
  }, 120_000);

  it('builds a real article and exports an arXiv ZIP with a generated .bbl', async () => {
    const created = await templates.create('article', join(directory, 'article'));
    const id = created.project.id;
    builds.request(id, true);
    await builds.idle(id);
    const state = await builds.status(id);
    expect(state.current?.status, state.current?.log.slice(-2000)).toBe('succeeded');
    const { bytes } = await submission.archive(id);
    const files = unzipSync(bytes);
    expect(files['main.tex']).toBeTruthy();
    expect(files['main.bbl']).toBeTruthy();
    expect(files['references.bib']).toBeTruthy();
    expect(files['main.aux']).toBeUndefined();
  }, 120_000);
});
