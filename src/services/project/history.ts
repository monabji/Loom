import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { promises as fs } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import type { CheckpointKind, HistoryCheckpoint, HistoryFile } from '../../contracts/history';

type StoredEntry = { path: string; hash: string; binary: boolean; size: number };
const MAX_CHECKPOINTS = 100;
const MAX_BYTES = 512 * 1024 * 1024;
const HASH = /^[a-f0-9]{64}$/;

export class HistoryStore {
  readonly db: DatabaseSync;
  private readonly blobs: string;

  constructor(directory: string) {
    mkdirSync(join(directory, 'blobs'), { recursive: true, mode: 0o700 });
    this.blobs = join(directory, 'blobs');
    this.db = new DatabaseSync(join(directory, 'history.sqlite'));
    this.db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;');
    const version = (this.db.prepare('PRAGMA user_version').get() as { user_version: number })
      .user_version;
    if (version > 1) {
      this.db.close();
      throw new Error('This version history needs a newer Loom version.');
    }
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS checkpoints (
        id TEXT PRIMARY KEY,
        project TEXT NOT NULL,
        kind TEXT NOT NULL,
        label TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        digest TEXT NOT NULL,
        file_count INTEGER NOT NULL,
        bytes INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS checkpoints_project ON checkpoints(project, created_at DESC);
      CREATE TABLE IF NOT EXISTS checkpoint_files (
        checkpoint TEXT NOT NULL,
        path TEXT NOT NULL,
        hash TEXT NOT NULL,
        binary INTEGER NOT NULL,
        size INTEGER NOT NULL,
        PRIMARY KEY (checkpoint, path)
      );
      CREATE TABLE IF NOT EXISTS blobs (
        hash TEXT PRIMARY KEY,
        size INTEGER NOT NULL
      );
      PRAGMA user_version=1;
    `);
  }

  latest(projectId: string): HistoryCheckpoint | null {
    return (
      (this.db
        .prepare(
          'SELECT id,project AS projectId,kind,label,created_at AS createdAt,file_count AS fileCount,bytes,digest FROM checkpoints WHERE project=? ORDER BY created_at DESC,id DESC LIMIT 1',
        )
        .get(projectId) as HistoryCheckpoint | undefined) ?? null
    );
  }

  list(projectId: string): HistoryCheckpoint[] {
    return this.db
      .prepare(
        'SELECT id,project AS projectId,kind,label,created_at AS createdAt,file_count AS fileCount,bytes,digest FROM checkpoints WHERE project=? ORDER BY created_at DESC,id DESC LIMIT ?',
      )
      .all(projectId, MAX_CHECKPOINTS) as HistoryCheckpoint[];
  }

  get(projectId: string, checkpointId: string): HistoryCheckpoint | null {
    return (
      (this.db
        .prepare(
          'SELECT id,project AS projectId,kind,label,created_at AS createdAt,file_count AS fileCount,bytes,digest FROM checkpoints WHERE project=? AND id=?',
        )
        .get(projectId, checkpointId) as HistoryCheckpoint | undefined) ?? null
    );
  }

  files(checkpointId: string): HistoryFile[] {
    const rows = this.db
      .prepare(
        'SELECT path,hash,binary,size FROM checkpoint_files WHERE checkpoint=? ORDER BY path',
      )
      .all(checkpointId) as Array<{
      path: string;
      hash: string;
      binary: number;
      size: number;
    }>;
    return rows.map((row) => ({ ...row, binary: row.binary === 1 }));
  }

  blobSize(hash: string): number | null {
    if (!HASH.test(hash)) return null;
    const row = this.db.prepare('SELECT size FROM blobs WHERE hash=?').get(hash) as
      { size: number } | undefined;
    return row?.size ?? null;
  }

  async putBlob(hash: string, bytes: Uint8Array): Promise<number> {
    if (!HASH.test(hash)) throw new Error('History content hash is invalid.');
    const existing = this.blobSize(hash);
    if (existing !== null) return existing;
    const file = this.path(hash);
    await fs.mkdir(join(this.blobs, hash.slice(0, 2)), { recursive: true, mode: 0o700 });
    try {
      await fs.writeFile(file, bytes, { flag: 'wx', mode: 0o600 });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    }
    this.db.prepare('INSERT OR IGNORE INTO blobs (hash,size) VALUES (?,?)').run(hash, bytes.length);
    return bytes.length;
  }

  async readBlob(hash: string): Promise<Buffer> {
    if (!HASH.test(hash)) throw new Error('History content hash is invalid.');
    return fs.readFile(this.path(hash));
  }

  async create(
    projectId: string,
    kind: CheckpointKind,
    label: string,
    digest: string,
    entries: StoredEntry[],
  ): Promise<HistoryCheckpoint> {
    const checkpoint: HistoryCheckpoint = {
      id: randomUUID(),
      projectId,
      kind,
      label: label.slice(0, 200) || kind,
      createdAt: Date.now(),
      fileCount: entries.length,
      bytes: entries.reduce((total, entry) => total + entry.size, 0),
      digest,
    };
    this.db.exec('BEGIN');
    try {
      this.db
        .prepare(
          'INSERT INTO checkpoints (id,project,kind,label,created_at,digest,file_count,bytes) VALUES (?,?,?,?,?,?,?,?)',
        )
        .run(
          checkpoint.id,
          projectId,
          kind,
          checkpoint.label,
          checkpoint.createdAt,
          digest,
          checkpoint.fileCount,
          checkpoint.bytes,
        );
      const insert = this.db.prepare(
        'INSERT INTO checkpoint_files (checkpoint,path,hash,binary,size) VALUES (?,?,?,?,?)',
      );
      for (const entry of entries)
        insert.run(checkpoint.id, entry.path, entry.hash, entry.binary ? 1 : 0, entry.size);
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
    await this.prune(projectId);
    return checkpoint;
  }

  private async prune(projectId: string): Promise<void> {
    const rows = this.db
      .prepare('SELECT id,bytes FROM checkpoints WHERE project=? ORDER BY created_at DESC,id DESC')
      .all(projectId) as Array<{ id: string; bytes: number }>;
    const remove = new Set<string>();
    let bytes = 0;
    for (let index = 0; index < rows.length; index++) {
      bytes += rows[index].bytes;
      if (index >= MAX_CHECKPOINTS || bytes > MAX_BYTES) remove.add(rows[index].id);
    }
    if (!remove.size) return;
    this.db.exec('BEGIN');
    try {
      for (const id of remove) {
        this.db.prepare('DELETE FROM checkpoint_files WHERE checkpoint=?').run(id);
        this.db.prepare('DELETE FROM checkpoints WHERE id=?').run(id);
      }
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
    const orphans = this.db
      .prepare(
        'SELECT hash FROM blobs WHERE hash NOT IN (SELECT DISTINCT hash FROM checkpoint_files)',
      )
      .all() as Array<{ hash: string }>;
    if (!orphans.length) return;
    this.db.exec('BEGIN');
    try {
      const deleteBlob = this.db.prepare('DELETE FROM blobs WHERE hash=?');
      for (const orphan of orphans) deleteBlob.run(orphan.hash);
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
    for (const orphan of orphans)
      await fs.rm(this.path(orphan.hash), { force: true }).catch(() => undefined);
  }

  private path(hash: string): string {
    return join(this.blobs, hash.slice(0, 2), hash);
  }

  close(): void {
    this.db.close();
  }
}
