import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { MetadataStore } from '../src/services/project/store';
import { HistoryStore } from '../src/services/project/history';
import { ProjectService } from '../src/services/project/projects';

let directory: string,
  root: string,
  store: MetadataStore,
  history: HistoryStore,
  service: ProjectService;
beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'loom-history-'));
  root = join(directory, 'paper');
  await mkdir(root);
  await writeFile(join(root, 'main.tex'), 'A\nB\nC\n');
  store = new MetadataStore(join(directory, 'data'));
  history = new HistoryStore(join(directory, 'history'));
  service = new ProjectService(store, history);
  await service.open(root);
});
afterEach(async () => {
  history.close();
  store.close();
  await rm(directory, { recursive: true, force: true });
});

describe('checkpoint history', () => {
  it('creates deduplicated checkpoints, diffs files, and restores content', async () => {
    const first =
      (await service.checkpointHistory('manual', 'Version one', true)) ??
      service.historyList(service.snapshot().id)[0];
    expect(first).not.toBeNull();
    expect(first.fileCount).toBeGreaterThan(0);
    expect(await service.checkpointHistory('manual', 'Duplicate', true)).toBeNull();

    await writeFile(join(root, 'main.tex'), 'A\nB\nC2\n');
    await service.command({ type: 'refresh' });
    const second = await service.checkpointHistory('manual', 'Version two', true);
    expect(second).not.toBeNull();

    const list = service.historyList(service.snapshot().id);
    expect(list.map((checkpoint) => checkpoint.label)).toEqual(
      expect.arrayContaining(['Opened project', 'Version two']),
    );
    const diff = await service.historyDiff(service.snapshot().id, first.id, 'main.tex');
    expect(diff.binary).toBe(false);
    expect(diff.text).toContain('-C');
    expect(diff.text).toContain('+C2');

    await service.restoreCheckpoint(service.snapshot().id, first.id);
    expect(await readFile(join(root, 'main.tex'), 'utf8')).toBe('A\nB\nC\n');
    expect(service.snapshot().files.find((file) => file.path === 'main.tex')?.saved).toBe(true);
    expect(service.historyList(service.snapshot().id)[0].kind).toBe('restore');
  });

  it('restores binary files and rejects a checkpoint from another project', async () => {
    const bytes = Buffer.from([0, 1, 2, 3, 255]);
    await writeFile(join(root, 'asset.bin'), bytes);
    await service.command({ type: 'refresh' });
    const checkpoint =
      (await service.checkpointHistory('manual', 'With asset', true)) ??
      service.historyList(service.snapshot().id)[0];
    expect(checkpoint).not.toBeNull();
    await writeFile(join(root, 'asset.bin'), Buffer.from([9, 9, 9]));
    await service.command({ type: 'refresh' });
    await service.restoreCheckpoint(service.snapshot().id, checkpoint.id);
    expect(await readFile(join(root, 'asset.bin'))).toEqual(bytes);
    expect(() => service.historyFiles('another-project', checkpoint.id)).toThrow();
  });

  it('restores a file that was deleted after the checkpoint', async () => {
    const checkpoint =
      (await service.checkpointHistory('manual', 'Before delete', true)) ??
      service.historyList(service.snapshot().id)[0];
    expect(checkpoint).not.toBeNull();
    const file = service.snapshot().files.find((entry) => entry.path === 'main.tex')!;
    await service.command({ type: 'delete', fileId: file.id });
    await service.restoreCheckpoint(service.snapshot().id, checkpoint.id);
    expect(await readFile(join(root, 'main.tex'), 'utf8')).toBe('A\nB\nC\n');
    expect(service.snapshot().files.find((entry) => entry.path === 'main.tex')?.deleted).toBe(
      false,
    );
  });
});
