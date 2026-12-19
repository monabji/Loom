import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtemp, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { MetadataStore } from '../src/services/project/store';
import { HistoryStore } from '../src/services/project/history';
import { ProjectService } from '../src/services/project/projects';

const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

let directory: string,
  root: string,
  historyDirectory: string,
  store: MetadataStore,
  history: HistoryStore,
  service: ProjectService;
const blobPath = (hash: string): string => join(historyDirectory, 'blobs', hash.slice(0, 2), hash);
beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'loom-history-'));
  root = join(directory, 'paper');
  await mkdir(root);
  await writeFile(join(root, 'main.tex'), 'A\nB\nC\n');
  store = new MetadataStore(join(directory, 'data'));
  historyDirectory = join(directory, 'history');
  history = new HistoryStore(historyDirectory);
  service = new ProjectService(store, history);
  await service.open(root);
  // Opening schedules the initial checkpoint in the background. Wait before touching blobs.
  await expect.poll(() => service.historyList(service.snapshot().id).length).toBe(1);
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

  it('restores a CRLF text file with its original line endings', async () => {
    await writeFile(join(root, 'crlf.tex'), 'one\r\ntwo\r\n');
    await service.command({ type: 'refresh' });
    const checkpoint =
      (await service.checkpointHistory('manual', 'CRLF source', true)) ??
      service.historyList(service.snapshot().id)[0];
    expect(checkpoint).not.toBeNull();
    await writeFile(join(root, 'crlf.tex'), 'changed\r\n');
    await service.command({ type: 'refresh' });
    await service.restoreCheckpoint(service.snapshot().id, checkpoint!.id);
    expect(await readFile(join(root, 'crlf.tex'), 'utf8')).toBe('one\r\ntwo\r\n');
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

  it('rejects truncated and corrupt blobs instead of restoring them', async () => {
    const checkpoint =
      (await service.checkpointHistory('manual', 'Blob integrity', true)) ??
      service.historyList(service.snapshot().id)[0];
    expect(checkpoint).not.toBeNull();
    const entry = history.files(checkpoint.id).find((file) => file.path === 'main.tex');
    expect(entry).toBeDefined();
    const hash = entry!.hash;
    const valid = await history.readBlob(hash);
    expect(valid.toString('utf8')).toBe('A\nB\nC\n');
    expect(await history.verifyBlob(hash)).toBe(valid.length);

    await writeFile(blobPath(hash), valid.subarray(0, valid.length - 1));
    await expect(history.readBlob(hash)).rejects.toThrow(/damaged/i);
    await expect(history.verifyBlob(hash)).rejects.toThrow(/damaged/i);

    await writeFile(blobPath(hash), Buffer.alloc(valid.length, 0x78));
    await expect(history.readBlob(hash)).rejects.toThrow(/damaged/i);
    await expect(history.verifyBlob(hash)).rejects.toThrow(/damaged/i);
  });

  it('repairs a stale size row and rejects a mismatched caller hash', async () => {
    const bytes = Buffer.from('stale size bytes\n');
    const hash = sha256(bytes);
    expect(await history.putBlob(hash, bytes)).toBe(bytes.length);
    history.db.prepare('UPDATE blobs SET size=? WHERE hash=?').run(bytes.length + 1, hash);
    expect(await history.hasBlob(hash)).toBe(false);
    expect(await history.putBlob(hash, bytes)).toBe(bytes.length);
    expect(history.blobSize(hash)).toBe(bytes.length);
    expect(await history.readBlob(hash)).toEqual(bytes);
    await expect(history.putBlob(sha256(Buffer.from('different')), bytes)).rejects.toThrow(
      /invalid/i,
    );
  });

  it('repairs a truncated final blob and records its size', async () => {
    const bytes = Buffer.from('repaired history bytes\n');
    const hash = sha256(bytes);
    await mkdir(join(historyDirectory, 'blobs', hash.slice(0, 2)), { recursive: true });
    await writeFile(blobPath(hash), bytes.subarray(0, 4));
    expect(history.blobSize(hash)).toBeNull();
    expect(await history.hasBlob(hash)).toBe(false);

    expect(await history.putBlob(hash, bytes)).toBe(bytes.length);
    expect(history.blobSize(hash)).toBe(bytes.length);
    expect(await history.hasBlob(hash)).toBe(true);
    expect(await readFile(blobPath(hash))).toEqual(bytes);
    expect(await history.verifyBlob(hash)).toBe(bytes.length);
  });

  it('deduplicates a valid existing blob without rewriting it', async () => {
    const bytes = Buffer.from('shared history bytes\n');
    const hash = sha256(bytes);
    expect(await history.putBlob(hash, bytes)).toBe(bytes.length);
    const before = await stat(blobPath(hash));
    expect(await history.putBlob(hash, Buffer.from(bytes))).toBe(bytes.length);
    const after = await stat(blobPath(hash));
    expect(after.mtimeMs).toBe(before.mtimeMs);
    expect(await readFile(blobPath(hash))).toEqual(bytes);
    expect(history.blobSize(hash)).toBe(bytes.length);
    expect(await history.hasBlob(hash)).toBe(true);
  });

  it('captures an unobserved external write in the before-restore checkpoint', async () => {
    const projectId = service.snapshot().id;
    const first =
      (await service.checkpointHistory('manual', 'Before external write', true)) ??
      service.historyList(projectId)[0];
    expect(first).toBeDefined();
    await writeFile(join(root, 'main.tex'), 'external newest\n');
    await service.restoreCheckpoint(projectId, first!.id);
    expect(await readFile(join(root, 'main.tex'), 'utf8')).toBe('A\nB\nC\n');

    const safety = service
      .historyList(projectId)
      .find((checkpoint) => checkpoint.kind === 'restore' && checkpoint.label === 'Before restore');
    expect(safety).toBeDefined();
    const entry = service
      .historyFiles(projectId, safety!.id)
      .find((file) => file.path === 'main.tex');
    expect(entry).toBeDefined();
    expect((await history.readBlob(entry!.hash)).toString('utf8')).toBe('external newest\n');

    await service.restoreCheckpoint(projectId, safety!.id);
    expect(await readFile(join(root, 'main.tex'), 'utf8')).toBe('external newest\n');
  });

  it('keeps the target checkpoint while creating a before-restore checkpoint', async () => {
    const projectId = 'retention-paper';
    for (let index = 0; index < 100; index++)
      await history.create(projectId, 'manual', `Manual ${index}`, String(index), []);
    const oldest = history.list(projectId).at(-1)!;
    expect(oldest).toBeDefined();
    const safety = await history.create(
      projectId,
      'restore',
      'Before restore',
      'before-restore',
      [],
      oldest.id,
    );
    expect(history.get(projectId, oldest.id)).not.toBeNull();
    expect(history.get(projectId, safety.id)).not.toBeNull();
  });

  it('captures a deleted file recovery before restoring over it', async () => {
    const projectId = service.snapshot().id;
    const first =
      (await service.checkpointHistory('manual', 'Before delete', true)) ??
      service.historyList(projectId)[0];
    expect(first).toBeDefined();
    await writeFile(join(root, 'main.tex'), 'A\nB\nC2\n');
    await service.command({ type: 'refresh' });
    const file = service.snapshot().files.find((entry) => entry.path === 'main.tex')!;
    await service.command({ type: 'delete', fileId: file.id });
    await service.restoreCheckpoint(projectId, first!.id);
    expect(await readFile(join(root, 'main.tex'), 'utf8')).toBe('A\nB\nC\n');

    const safety = service
      .historyList(projectId)
      .find((checkpoint) => checkpoint.kind === 'restore' && checkpoint.label === 'Before restore');
    expect(safety).toBeDefined();
    const entry = service
      .historyFiles(projectId, safety!.id)
      .find((candidate) => candidate.path === 'main.tex');
    expect(entry).toBeDefined();
    expect((await history.readBlob(entry!.hash)).toString('utf8')).toBe('A\nB\nC2\n');

    await service.restoreCheckpoint(projectId, safety!.id);
    expect(await readFile(join(root, 'main.tex'), 'utf8')).toBe('A\nB\nC2\n');
  });

  it('repairs a same-size corrupt blob in a before-restore checkpoint', async () => {
    await writeFile(join(root, 'other.tex'), 'other one\n');
    await service.command({ type: 'refresh' });
    const checkpoint =
      (await service.checkpointHistory('manual', 'Repairable safety copy', true)) ??
      service.historyList(service.snapshot().id)[0];
    expect(checkpoint).not.toBeNull();
    const entry = history.files(checkpoint!.id).find((file) => file.path === 'main.tex')!;
    const valid = await history.readBlob(entry.hash);
    await writeFile(blobPath(entry.hash), Buffer.alloc(valid.length, 0x78));
    await writeFile(join(root, 'other.tex'), 'other two\n');
    await service.command({ type: 'refresh' });

    const safety = await service.checkpointHistory(
      'restore',
      'Before restore',
      true,
      checkpoint!.id,
    );
    expect(safety).not.toBeNull();
    const repaired = history.files(safety!.id).find((file) => file.path === 'main.tex')!;
    expect(await history.readBlob(repaired.hash)).toEqual(valid);
  });

  it('verifies every blob before restoring any file', async () => {
    const projectId = service.snapshot().id;
    await writeFile(join(root, 'first.tex'), 'FIRST\n');
    await writeFile(join(root, 'second.tex'), 'SECOND\n');
    await service.command({ type: 'refresh' });
    const checkpoint =
      (await service.checkpointHistory('manual', 'Two files', true)) ??
      service.historyList(projectId)[0];
    expect(checkpoint).not.toBeNull();
    const second = history.files(checkpoint!.id).find((file) => file.path === 'second.tex');
    expect(second).toBeDefined();
    await writeFile(blobPath(second!.hash), Buffer.from('corrupt'));

    await writeFile(join(root, 'first.tex'), 'CURRENT FIRST\n');
    await writeFile(join(root, 'second.tex'), 'CURRENT SECOND\n');
    await expect(service.restoreCheckpoint(projectId, checkpoint!.id)).rejects.toThrow(/damaged/i);
    expect(await readFile(join(root, 'first.tex'), 'utf8')).toBe('CURRENT FIRST\n');
    expect(await readFile(join(root, 'second.tex'), 'utf8')).toBe('CURRENT SECOND\n');
  });
});
