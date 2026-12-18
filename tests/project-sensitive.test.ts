import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { MetadataStore } from '../src/services/project/store';
import { HistoryStore } from '../src/services/project/history';
import { ProjectService } from '../src/services/project/projects';
import { projectStructure } from '../src/services/latex/language';

let directory: string;
let root: string;
let store: MetadataStore;
let history: HistoryStore;
let service: ProjectService;

const safe = ['.env.example', 'credentials.tex', 'id_rsa_draft.tex', 'main.tex', 'notes.tex'];
const privateFiles = [
  '.env',
  '.envrc',
  'prod.env',
  'config/prod.env',
  'foo.npmrc',
  'credentials.json',
  'my-service-account.json',
  'id_rsa',
  'cert.pem',
  'secrets/notes.tex',
];

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'loom-sensitive-'));
  root = join(directory, 'paper');
  await mkdir(join(root, 'secrets'), { recursive: true });
  await mkdir(join(root, 'config'), { recursive: true });
  await writeFile(join(root, 'main.tex'), '\\documentclass{article}\n');
  await writeFile(join(root, 'notes.tex'), 'ordinary notes\n');
  await writeFile(join(root, 'credentials.tex'), 'ordinary manuscript\n');
  await writeFile(join(root, 'id_rsa_draft.tex'), 'ordinary draft\n');
  await writeFile(join(root, '.env.example'), 'TOKEN=replace-me\n');
  for (const path of privateFiles)
    await writeFile(
      join(root, path),
      path.endsWith('.pem') || path.endsWith('.json')
        ? 'PRIVATE'
        : path.endsWith('.tex')
          ? '\\section{Secret section}\nSECRET\n'
          : 'SECRET\n',
    );
  store = new MetadataStore(join(directory, 'data'));
  history = new HistoryStore(join(directory, 'history'));
  service = new ProjectService(store, history);
  await service.open(root);
});

afterEach(async () => {
  // Opening a project queues an initial checkpoint without waiting for it.
  await service.checkpointHistory('manual', 'Test teardown', true);
  history.close();
  store.close();
  // History pruning can still be unlinking blobs while cleanup walks the tree;
  // fs.rm retries transient ENOTEMPTY/EBUSY races instead of failing the suite.
  await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

describe('sensitive paper paths', () => {
  it('keeps credentials out of agent recovery and version history', async () => {
    const projectId = service.snapshot().id;
    const files = await service.agentFiles(projectId);
    expect([...files.keys()].sort()).toEqual(safe);

    const checkpoint =
      (await service.checkpointHistory('manual', 'Safe checkpoint', true)) ??
      service.historyList(projectId)[0];
    expect(checkpoint).toBeDefined();
    expect(
      service
        .historyFiles(projectId, checkpoint!.id)
        .map((file) => file.path)
        .sort(),
    ).toEqual(safe);
  });

  it('does not expose sensitive .tex structure to agent project tools', async () => {
    const projectId = service.snapshot().id;
    const structure = projectStructure(service.buildContext(projectId));
    expect(structure.some((item) => item.path === 'secrets/notes.tex')).toBe(false);
    expect(structure.some((item) => item.path === 'credentials.tex')).toBe(false);
  });

  it('does not overwrite credentials when restoring an older checkpoint', async () => {
    const projectId = service.snapshot().id;
    const checkpoint =
      (await service.checkpointHistory('manual', 'Before restore', true)) ??
      service.historyList(projectId)[0];
    expect(checkpoint).toBeDefined();
    await writeFile(join(root, '.env'), 'CHANGED=1\n');
    await service.restoreCheckpoint(projectId, checkpoint!.id);
    expect(await readFile(join(root, '.env'), 'utf8')).toBe('CHANGED=1\n');
    expect(await readFile(join(root, 'id_rsa'), 'utf8')).toBe('SECRET\n');
  });
});
