import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cp, mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { MetadataStore } from '../src/services/project/store';
import { ProjectService } from '../src/services/project/projects';
import { BuildService } from '../src/services/latex/builds';

let dir: string, projects: ProjectService, store: MetadataStore, builds: BuildService;

describe.skipIf(process.env.LOOM_TEST_TEX !== '1')(
  'live combined multi-file bibliography sample',
  () => {
    beforeEach(async () => {
      dir = await mkdtemp(join(tmpdir(), 'loom-tutorial-live-'));
      store = new MetadataStore(join(dir, 'data'));
      projects = new ProjectService(store);
      builds = new BuildService(projects, join(dir, 'builds'));
    });
    afterEach(async () => {
      builds.dispose();
      await builds.idle(projects.snapshot().id);
      store.close();
      await rm(dir, { recursive: true, force: true });
    });

    for (const mode of ['portable configuration', 'auto-detected bibliography'] as const)
      it(`builds the tutorial PDF and bibliography with ${mode}`, async () => {
        const root = join(dir, 'tutorial');
        await cp(resolve('examples/phase-3/multi-file-bibliography'), root, { recursive: true });
        if (mode === 'auto-detected bibliography') await rm(join(root, 'loom.build.json'));
        await projects.open(root);
        const id = projects.snapshot().id;
        await builds.status(id);
        builds.request(id, false);
        await builds.idle(id);
        const state = await builds.status(id);
        expect(state.current?.status, state.current?.log).toBe('succeeded');
        const artifact = builds.artifact(id, state.successful!.id);
        const bbl = await readFile(join(artifact.directory, 'output/main.bbl'), 'utf8');
        expect(bbl).toContain('loom2026');
        expect(bbl).toContain('workflow2026');
        expect((await stat(join(artifact.directory, 'output/main.pdf'))).size).toBeGreaterThan(
          1000,
        );
      }, 60000);
  },
);
