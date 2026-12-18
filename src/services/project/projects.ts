import {
  defaultBuildSettings,
  portableBuildSchema,
  type BuildSettings,
} from '../../contracts/latex';
import { homedir } from 'node:os';
import { constants, promises as fs, watch, type BigIntStats, type FSWatcher } from 'node:fs';
import { basename, dirname, extname, join, relative, resolve, sep } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import * as Y from 'yjs';
import { unzipSync } from 'fflate';
import { relativePath, type ProjectCommand, type ProjectSnapshot } from '../../contracts/project';
import { MetadataStore } from './store';
import { reconcile, textChanges } from './reconcile';
import { imageMime } from '../../domain/images';
import { externalReferenceExtension } from '../../domain/attachments';
import { imageBytesMatch, validateImage } from '../agents/images';
import { isSensitivePath } from '../../domain/sensitive';
import { atomicReplace, renameWithRetry } from '../../fs-atomic';
import { createTwoFilesPatch } from 'diff';
import type {
  CheckpointKind,
  HistoryCheckpoint,
  HistoryDiff,
  HistoryFile,
} from '../../contracts/history';
import { HistoryStore } from './history';
import {
  detectLineEnding,
  encodeNewlines,
  hasLoneCarriageReturn,
  migrateCrlfText,
  normalizeNewlines,
  type LineEnding,
} from '../../domain/newlines';
export { detectLineEnding, encodeNewlines, normalizeNewlines, type LineEnding };
function reservedSegment(name: string): boolean {
  const lower = name.toLowerCase();
  return lower === '.git' || lower.startsWith('.loom-save-') || lower.startsWith('.loom-history-');
}

async function assertCanonicalRoot(root: string): Promise<void> {
  if ((await fs.realpath(root)) !== root)
    throw new Error('The project folder changed location. Open it again to reconnect.');
}

type DiskFile = { text: string | null; inode: string; revision: string; eol?: LineEnding };
type CachedDiskFile = { signature: string; file: DiskFile };
type IndexInput = { id: string; path: string; binary: boolean; state: number[] };
type RecordFile = {
  id: string;
  path: string;
  baseline: string | null;
  state: number[];
  binary: boolean;
  deleted: boolean;
  inode: string;
  conflict: boolean;
  disk: string | null;
  diskKind?: 'text' | 'binary' | 'missing';
  diskRevision?: string | null;
  eol?: LineEnding;
  /** Hash of the local Yjs text, invalidated by the document's update event. */
  contentRevision?: string;
  /** Baseline hash keyed by value so snapshots do not re-hash unchanged files. */
  baselineRevision?: { value: string | null; revision: string };
  overrideHash?: string;
  recovery?: number[];
};
type Project = {
  id: string;
  name: string;
  rootId: string | null;
  files: RecordFile[];
  preferences: string | null;
  buildSettings?: BuildSettings;
  buildConfigError?: string;
  buildConfigRevision?: string;
};
const hash = (text: string | Uint8Array) => createHash('sha256').update(text).digest('hex');
const MAX_FILE = 8 * 1024 * 1024;
const DIFF_BUDGET = { timeout: 20, maxEditLength: 1000 };
export class ProjectService {
  onHumanWrite?: (path: string) => void;
  /** Coalesced notification that the open project changed outside this process. */
  onProjectChanged?: () => void;
  private root = '';
  private loadedId = '';
  private folders: string[] = [];
  private project: Project | null = null;
  private documents = new Map<string, Y.Doc>();
  private queue: Promise<unknown> = Promise.resolve();
  private scanCache = new Map<string, CachedDiskFile>();
  private indexed: { inputs: IndexInput[]; revision: number } | null = null;
  private watcher: FSWatcher | undefined;
  private watchDebounce: ReturnType<typeof setTimeout> | undefined;
  private historyQueue: Promise<unknown> = Promise.resolve();
  private historyTimer: ReturnType<typeof setTimeout> | undefined;
  private historyDirty = false;
  private historyLastAt = 0;
  private historyLastDigest = '';
  private historyProtect: string | undefined;
  constructor(
    readonly store: MetadataStore,
    private readonly history?: HistoryStore,
  ) {}

  private watchProject(): void {
    this.unwatchProject();
    try {
      this.watcher = watch(
        this.root,
        { recursive: true, persistent: false },
        (_event, filename) => {
          const name = filename?.toString() ?? '';
          const segments = name.split(/[\\/]/);
          if (segments.some(reservedSegment)) return;
          clearTimeout(this.watchDebounce);
          this.watchDebounce = setTimeout(() => {
            this.watchDebounce = undefined;
            this.onProjectChanged?.();
          }, 120);
        },
      );
      this.watcher.on('error', () => this.unwatchProject());
    } catch {
      // Watching is an enhancement; the renderer retains its slow fallback poll.
      this.watcher = undefined;
    }
  }

  private unwatchProject(): void {
    clearTimeout(this.watchDebounce);
    this.watchDebounce = undefined;
    try {
      this.watcher?.close();
    } catch {
      /* Already closed. */
    }
    this.watcher = undefined;
  }
  run<T>(action: () => Promise<T>): Promise<T> {
    const next = this.queue.then(action);
    this.queue = next.catch(() => {});
    return next;
  }
  private persist(): void {
    if (this.project) this.store.save(this.root, JSON.stringify(this.project));
  }
  private doc(file: RecordFile): Y.Doc {
    let doc = this.documents.get(file.id);
    if (!doc) {
      doc = new Y.Doc();
      if (file.state.length) Y.applyUpdate(doc, Uint8Array.from(file.state));
      const live = doc.getText('source');
      const persisted = live.toString();
      const oldBaseline = file.baseline;
      const oldDisk = file.disk;
      // Projects persisted before line-ending canonicalization stored CRLF in
      // Yjs. Delete only the CR characters of CRLF pairs: the renderer may run
      // the same migration on a copy sharing these Yjs item IDs, and identical
      // deletions converge instead of duplicating the document.
      if (migrateCrlfText(live)) {
        file.state = Array.from(Y.encodeStateAsUpdate(doc));
        file.contentRevision = hash(live.toString());
      }
      // Older mixed states can carry CRLF in the persisted baseline/disk while
      // the Yjs state is already LF. Normalize those independently so equality
      // checks do not report a false conflict. Mixed/lone-CR metadata is left
      // verbatim so a partial migration never invents a conflict.
      let normalizedMetadata = false;
      if (
        !hasLoneCarriageReturn(persisted) &&
        file.baseline !== null &&
        !hasLoneCarriageReturn(file.baseline) &&
        file.baseline.includes('\r')
      ) {
        file.baseline = normalizeNewlines(file.baseline);
        normalizedMetadata = true;
      }
      if (
        !hasLoneCarriageReturn(persisted) &&
        file.disk !== null &&
        !hasLoneCarriageReturn(file.disk) &&
        file.disk.includes('\r')
      ) {
        file.disk = normalizeNewlines(file.disk);
        normalizedMetadata = true;
      }
      if (normalizedMetadata) {
        delete file.baselineRevision;
        // The baseline/disk normalization may be the only canonicalization this
        // old state needed; refresh the content hash cache from the live text.
        file.contentRevision = hash(live.toString());
      }
      // Keep the original disk encoding when any persisted source reveals it.
      if (!hasLoneCarriageReturn(persisted) && persisted.includes('\r\n'))
        file.eol = detectLineEnding(persisted);
      else if (oldBaseline && !hasLoneCarriageReturn(oldBaseline) && oldBaseline.includes('\r\n'))
        file.eol = detectLineEnding(oldBaseline);
      else if (oldDisk && !hasLoneCarriageReturn(oldDisk) && oldDisk.includes('\r\n'))
        file.eol = detectLineEnding(oldDisk);
      // Every local, agent and filesystem mutation flows through Yjs. Keep the
      // content hash cache honest without comparing whole documents on refresh.
      doc.on('update', () => {
        delete file.contentRevision;
      });
      this.documents.set(file.id, doc);
    }
    return doc;
  }
  private text(file: RecordFile): string {
    return this.doc(file).getText('source').toString();
  }
  private localRevision(file: RecordFile): string {
    return (file.contentRevision ??= hash(this.text(file)));
  }
  private baselineRevision(file: RecordFile): string {
    if (file.baselineRevision?.value !== file.baseline)
      file.baselineRevision = { value: file.baseline, revision: hash(file.baseline ?? '') };
    return file.baselineRevision.revision;
  }
  /** Keep the search index current for the one document that just changed. */
  private updateIndex(file: RecordFile): void {
    if (!this.project) return;
    if (file.deleted || file.binary) this.store.removeIndexFiles(this.root, [file.id]);
    else
      this.store.indexFiles(this.root, [
        { id: file.id, path: file.path, content: this.text(file) },
      ]);
    if (this.indexed) {
      const input = this.indexed.inputs.find((entry) => entry.id === file.id);
      if (input) input.state = file.state;
      this.indexed.revision = this.store.changeCount();
    }
  }
  private setText(file: RecordFile, text: string, explicit = false): boolean {
    text = normalizeNewlines(text);
    const doc = this.doc(file);
    const live = doc.getText('source');
    const old = live.toString();
    if (old === text) {
      file.state = Array.from(Y.encodeStateAsUpdate(doc));
      file.contentRevision = hash(text);
      return true;
    }
    let changes: ReturnType<typeof textChanges>;
    try {
      // Empty documents need no diff. A deliberate resolution or a clean incoming
      // replacement may patch its changed span when a detailed diff is too costly.
      changes = old === '' ? [{ from: 0, to: 0, text }] : textChanges(old, text, DIFF_BUDGET);
    } catch {
      if (!explicit) return false;
      let start = 0,
        endOld = old.length,
        endNew = text.length;
      while (start < endOld && start < endNew && old[start] === text[start]) start++;
      while (endOld > start && endNew > start && old[endOld - 1] === text[endNew - 1]) {
        endOld--;
        endNew--;
      }
      changes = [{ from: start, to: endOld, text: text.slice(start, endNew) }];
    }
    changes.sort((a, b) => b.from - a.from);
    doc.transact(() => {
      for (const change of changes) {
        live.delete(change.from, change.to - change.from);
        live.insert(change.from, change.text);
      }
    }, 'filesystem');
    file.state = Array.from(Y.encodeStateAsUpdate(doc));
    file.contentRevision = hash(text);
    return true;
  }
  private async safe(path: string): Promise<string> {
    relativePath.parse(path);
    if (path.split('/').some(reservedSegment))
      throw new Error('Cannot edit repository metadata or temporary files.');
    await assertCanonicalRoot(this.root);
    const target = resolve(this.root, path);
    if (!target.startsWith(this.root + sep)) throw new Error('Path is outside this project.');
    let current = this.root;
    for (const segment of path.split('/')) {
      current = join(current, segment);
      try {
        if ((await fs.lstat(current)).isSymbolicLink())
          throw new Error('Symbolic links are not editable project paths.');
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
      }
    }
    return target;
  }
  private async scan(observe: boolean): Promise<Map<string, DiskFile>> {
    // Nanosecond metadata is only an observer invalidation hint. Operation refreshes
    // still read/hash content, and saves retain their independent disk comparisons.
    const statFile = (path: string) => fs.lstat(path, { bigint: true });
    const signature = (stat: Awaited<ReturnType<typeof statFile>>) =>
      `${stat.dev}:${stat.ino}:${stat.size}:${stat.mtimeNs}:${stat.ctimeNs}:${stat.mode}`;
    const files: Array<{ path: string; key: string }> = [];
    const folders: string[] = [];
    const walk = async (dir: string) => {
      for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
        if (reservedSegment(entry.name)) continue;
        const path = join(dir, entry.name);
        if (entry.isSymbolicLink()) continue;
        if (entry.isDirectory()) {
          const key = relative(this.root, path).split(sep).join('/');
          if (relativePath.safeParse(key).success) folders.push(key);
          await walk(path);
        } else if (entry.isFile()) {
          if (files.length >= 2000)
            throw new Error('This pilot supports up to 2,000 project files.');
          files.push({ path, key: relative(this.root, path).split(sep).join('/') });
        }
      }
    };
    try {
      await assertCanonicalRoot(this.root);
      await walk(this.root);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT')
        throw new Error(
          'A project folder or file is unavailable. Reconnect its drive or restore its folder. Saved recovery data has been retained.',
        );
      throw error;
    }
    // Stable order keeps project IDs and the library deterministic across scans.
    files.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
    const results = new Array<{ file: DiskFile; signature?: string } | undefined>(files.length);
    let total = 0;
    let next = 0;
    let failure: unknown;
    // Filesystem work is latency-bound. A bounded pool keeps large papers fast
    // without opening thousands of descriptors at once.
    const inspect = async (job: { path: string; key: string }, index: number) => {
      const stat = await statFile(job.path);
      if (!stat.isFile()) return;
      const stamp = signature(stat);
      // Enforce limits on every scan, including cache hits.
      if (stat.size <= BigInt(MAX_FILE)) {
        total += Number(stat.size);
        if (total > 32 * 1024 * 1024)
          throw new Error('This pilot supports up to 32 MiB of indexed project content.');
      }
      const cached = observe ? this.scanCache.get(job.key) : undefined;
      if (cached?.signature === stamp) {
        results[index] = { file: cached.file, signature: stamp };
        return;
      }
      let text: string | null = null;
      let eol: LineEnding = '\n';
      let revision = `stat:${stat.size}:${Number(stat.mtimeNs) / 1e6}:${Number(stat.ctimeNs) / 1e6}`;
      let stable = true;
      if (stat.size <= BigInt(MAX_FILE)) {
        const bytes = await fs.readFile(await this.safe(job.key));
        revision = hash(bytes);
        try {
          const decoded = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
          if (!decoded.includes('\0')) {
            eol = detectLineEnding(decoded);
            text = normalizeNewlines(decoded);
          }
        } catch {
          /* Binary assets stay on disk. */
        }
        // Never cache a read spanning a replacement or an in-place write.
        stable = signature(await statFile(job.path)) === stamp;
      }
      results[index] = {
        file: { text, revision, inode: `${stat.dev}:${stat.ino}`, eol },
        signature: stable ? stamp : undefined,
      };
    };
    const worker = async () => {
      while (!failure) {
        const index = next++;
        if (index >= files.length) return;
        try {
          await inspect(files[index], index);
        } catch (error) {
          failure = error;
          throw error;
        }
      }
    };
    try {
      await Promise.all(Array.from({ length: Math.min(32, files.length) }, () => worker()));
    } catch (error) {
      const e = failure ?? error;
      if ((e as NodeJS.ErrnoException).code === 'ENOENT')
        throw new Error(
          'A project folder or file is unavailable. Reconnect its drive or restore its folder. Saved recovery data has been retained.',
        );
      throw e;
    }
    // Publish only complete scans; removals evict cached paths, and failures retry.
    const found = new Map<string, DiskFile>();
    const cache = new Map<string, CachedDiskFile>();
    for (let i = 0; i < results.length; i++) {
      const result = results[i];
      if (!result) continue;
      found.set(files[i].key, result.file);
      if (result.signature)
        cache.set(files[i].key, { signature: result.signature, file: result.file });
    }
    this.folders = folders.sort();
    this.scanCache = cache;
    return found;
  }
  /** Read and hash one project file without walking the rest of the tree. */
  private async scanOne(file: RecordFile, observe: boolean): Promise<Map<string, DiskFile>> {
    const result = new Map<string, DiskFile>();
    let stat: BigIntStats;
    try {
      stat = await fs.lstat(await this.safe(file.path), { bigint: true });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return result;
      throw error;
    }
    if (!stat.isFile()) return result;
    const stamp = `${stat.dev}:${stat.ino}:${stat.size}:${stat.mtimeNs}:${stat.ctimeNs}:${stat.mode}`;
    const cached = observe ? this.scanCache.get(file.path) : undefined;
    if (cached?.signature === stamp) {
      result.set(file.path, cached.file);
      return result;
    }
    let text: string | null = null;
    let eol: LineEnding = '\n';
    let revision = `stat:${stat.size}:${Number(stat.mtimeNs) / 1e6}:${Number(stat.ctimeNs) / 1e6}`;
    let stable = true;
    if (stat.size <= BigInt(MAX_FILE)) {
      const bytes = await fs.readFile(await this.safe(file.path));
      revision = hash(bytes);
      try {
        const decoded = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
        if (!decoded.includes('\0')) {
          eol = detectLineEnding(decoded);
          text = normalizeNewlines(decoded);
        }
      } catch {
        /* Binary assets stay on disk. */
      }
      const after = await fs.lstat(await this.safe(file.path), { bigint: true });
      stable =
        `${after.dev}:${after.ino}:${after.size}:${after.mtimeNs}:${after.ctimeNs}:${after.mode}` ===
        stamp;
    }
    const found = { text, revision, inode: `${stat.dev}:${stat.ino}`, eol };
    result.set(file.path, found);
    if (stable) this.scanCache.set(file.path, { signature: stamp, file: found });
    return result;
  }
  async open(path: string): Promise<ProjectSnapshot> {
    const root = await fs.realpath(path);
    if (!(await fs.stat(root)).isDirectory()) throw new Error('Choose a project folder.');
    this.persist();
    const previous = {
      root: this.root,
      project: this.project,
      documents: this.documents,
      loadedId: this.loadedId,
      folders: this.folders,
      scanCache: this.scanCache,
      indexed: this.indexed,
    };
    this.documents = new Map();
    this.scanCache = new Map();
    this.indexed = null;
    this.root = root;
    this.loadedId = '';
    try {
      const stored = this.store.load(root);
      if (stored) {
        const parsed = JSON.parse(stored) as Partial<Project> | null;
        if (
          !parsed ||
          typeof parsed.id !== 'string' ||
          typeof parsed.name !== 'string' ||
          !Array.isArray(parsed.files) ||
          !parsed.files.every(
            (file) =>
              file &&
              typeof file.id === 'string' &&
              typeof file.path === 'string' &&
              Array.isArray(file.state),
          )
        )
          throw new Error(
            'This project’s metadata is unreadable. Keep the application data for recovery and open the paper folder again in a compatible Loom version.',
          );
        this.project = parsed as Project;
      } else
        this.project = {
          id: randomUUID(),
          name: basename(root),
          rootId: null,
          files: [],
          preferences: null,
        };
      delete this.project!.buildConfigRevision;
      await this.refresh();
      this.persist();
      this.store.set('lastProject', root);
      this.store.rememberProject(root, this.project!.id, this.project!.name);
      this.watchProject();
      this.resetHistory();
      for (const doc of previous.documents.values()) doc.destroy();
      const opened = this.snapshot();
      void this.checkpointHistory('initial', 'Opened project', true).catch(() => {});
      return opened;
    } catch (error) {
      for (const doc of this.documents.values()) doc.destroy();
      this.root = previous.root;
      this.project = previous.project;
      this.documents = previous.documents;
      this.loadedId = previous.loadedId;
      this.folders = previous.folders;
      this.scanCache = previous.scanCache;
      this.indexed = previous.indexed;
      throw error;
    }
  }

  async library() {
    return Promise.all(
      this.store.recentProjects().map(async (entry) => {
        let available = false;
        try {
          await assertCanonicalRoot(entry.path);
          available = (await fs.stat(entry.path)).isDirectory();
        } catch {
          /* Keep missing projects visible. */
        }
        return {
          ...entry,
          available,
          excerpt: available ? this.store.paperExcerpt(entry.path) : undefined,
        };
      }),
    );
  }
  private async projectFolder(projectId: string) {
    const entries = this.store.recentProjects();
    const entry = entries.find((e) => e.id === projectId);
    if (!entry) throw new Error('This project is no longer in the library.');
    const root = entry.path;
    await assertCanonicalRoot(root);
    if (
      !(await fs.stat(root)).isDirectory() ||
      dirname(root) === root ||
      root === homedir() ||
      process.cwd() === root ||
      process.cwd().startsWith(root + sep) ||
      this.store.directory === root ||
      this.store.directory.startsWith(root + sep)
    )
      throw new Error('This folder cannot be moved from Loom.');
    if (entries.some((e) => e.path.startsWith(root + sep)))
      throw new Error('This folder contains another Loom project. Move the nested project first.');
    if (this.project?.id === projectId) {
      if (this.snapshot().files.some((f) => !f.deleted && (f.conflict || !f.saved)))
        throw new Error('Save pending changes and resolve conflicts before moving this project.');
      await this.historyQueue;
    }
    return root;
  }
  private async renameLibraryProject(projectId: string, requestedName: string) {
    const root = await this.projectFolder(projectId);
    const name = requestedName.trim();
    if (
      !name ||
      name.length > 120 ||
      name === '.' ||
      name === '..' ||
      /[\\/:*?"<>|\0-\x1f]/.test(name) ||
      reservedSegment(name)
    )
      throw new Error('Use a project name without path separators or reserved characters.');
    const destination = join(dirname(root), name);
    if (destination === root) return this.project?.id === projectId ? this.snapshot() : null;
    if (this.store.load(destination))
      throw new Error('Another project already uses that folder name.');
    try {
      await fs.lstat(destination);
      throw new Error('A file or folder with that name already exists.');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    const open = this.project?.id === projectId;
    const project: Project = open ? this.project! : JSON.parse(this.store.load(root) ?? 'null');
    if (project?.id !== projectId)
      throw new Error('Project identity changed. Refresh the library.');
    const value = JSON.stringify({ ...project, name });
    if (open) this.unwatchProject();
    try {
      await fs.rename(root, destination);
      try {
        this.store.moveProject(root, destination, projectId, name, value);
      } catch (error) {
        await fs.rename(destination, root);
        throw error;
      }
      if (open) {
        this.root = destination;
        project.name = name;
      }
    } finally {
      if (open) this.watchProject();
    }
    return open ? this.snapshot() : null;
  }
  async deleteProject(
    projectId: string,
    expectedPath: string,
    trash: (path: string) => Promise<void>,
  ) {
    const root = await this.projectFolder(projectId);
    if (root !== expectedPath) throw new Error('Project location changed. Refresh the library.');
    const open = this.project?.id === projectId;
    if (open) this.unwatchProject();
    try {
      await trash(root);
    } catch (error) {
      if (open) this.watchProject();
      throw error;
    }
    if (open) {
      for (const document of this.documents.values()) document.destroy();
      this.documents.clear();
      this.project = null;
      this.root = '';
      this.loadedId = '';
      this.scanCache.clear();
      this.indexed = null;
    }
    if (open) this.resetHistory();
    this.store.forgetProject(root, projectId);
    return null;
  }
  async reopen(projectId: string) {
    const entry = this.store.recentProjects().find((entry) => entry.id === projectId);
    if (!entry)
      throw new Error('This project is not in the local library. Open its folder to add it.');
    try {
      await assertCanonicalRoot(entry.path);
      return await this.open(entry.path);
    } catch {
      throw new Error(
        'This project folder is unavailable or could not be loaded. Reconnect its drive or restore its folder at the original location. Saved recovery data has been retained.',
      );
    }
  }
  async current(allowMissing = false): Promise<ProjectSnapshot | null> {
    if (!this.project) {
      const last = this.store.get('lastProject');
      if (last) {
        if (allowMissing) {
          try {
            if (!(await fs.stat(last)).isDirectory()) return null;
          } catch (error) {
            if (['ENOENT', 'ENOTDIR'].includes((error as NodeJS.ErrnoException).code ?? ''))
              return null;
            throw error;
          }
        }
        try {
          await assertCanonicalRoot(last);
          return await this.open(last);
        } catch {
          throw new Error('The last project is unavailable. Open its folder to reconnect.');
        }
      }
    }
    return this.project ? this.snapshot() : null;
  }
  nativeLocation() {
    return this.project ? { projectId: this.project.id, path: this.root } : null;
  }
  /** Cheap identity check for commands that do not need document text. */
  assertProject(projectId: string): void {
    if (!this.project || this.project.id !== projectId)
      throw new Error('The open project changed.');
  }
  async openMainFolder(projectId: string): Promise<ProjectSnapshot> {
    await this.refresh();
    const context = this.buildContext(projectId);
    const root = context.snapshot.files.find(
      (file) => file.id === context.snapshot.rootId && !file.deleted,
    );
    if (!root || !root.path.includes('/'))
      throw new Error('Choose a main document in a paper folder first.');
    if (context.snapshot.files.some((file) => !file.deleted && (file.conflict || !file.saved)))
      throw new Error(
        'Save your changes and review conflicting files before opening the paper folder.',
      );
    const path = await this.safe(root.path);
    if (!(await fs.stat(path)).isFile())
      throw new Error('The main document is no longer available.');
    await this.open(dirname(path));
    const chosen = this.project?.files.find(
      (file) => !file.deleted && file.path === basename(path),
    );
    // Preserve the explicit selection unless this folder has its own portable configuration.
    if (
      chosen &&
      !this.project?.files.some((file) => !file.deleted && file.path === 'loom.build.json')
    ) {
      await this.command({ type: 'root', fileId: chosen.id });
    }
    return this.snapshot();
  }
  async openSample(source: string, destination: string): Promise<ProjectSnapshot> {
    // Both locations are fixed by main; the renderer supplies only an allowlisted sample name.
    await fs.mkdir(dirname(destination), { recursive: true });
    try {
      const stat = await fs.lstat(destination);
      if (stat.isSymbolicLink() || !stat.isDirectory())
        throw new Error('The sample folder is unavailable. Choose another project folder.');
      return this.open(destination); // Preserve a researcher's earlier sample edits.
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    return this.importFolder(source, destination);
  }
  async createFile(path: string, projectId: string): Promise<ProjectSnapshot | null> {
    await this.current();
    if (this.project?.id !== projectId)
      throw new Error('The open project changed. Choose the file location again.');
    const target = resolve(path);
    if (!target.startsWith(this.root + sep))
      throw new Error('Choose a location inside the open project folder.');
    return this.command({ type: 'create', path: relative(this.root, target).split(sep).join('/') });
  }
  private async saveImage(projectId: string, path: string, bytes: Buffer, nativeImport = false) {
    if (this.project?.id !== projectId)
      throw new Error('The open paper changed. Choose the image again.');
    const mime = imageMime(path);
    if (!mime || bytes.length > 10 * 1024 * 1024 || !imageBytesMatch(mime, bytes))
      throw new Error('Choose a PNG, JPEG, GIF or WebP image of at most 10 MiB.');
    return this.publishImportedFile(path, bytes, nativeImport);
  }
  /** Write a new project file atomically; imported files never overwrite paper files. */
  private async publishImportedFile(path: string, bytes: Buffer, nativeImport: boolean) {
    const target = await this.safe(path);
    if (
      dirname(target) !== this.root &&
      (!nativeImport || !this.folders.includes(path.slice(0, path.lastIndexOf('/'))))
    )
      throw new Error('Imported files must be saved in the paper folder.');
    const temporary = join(dirname(target), `.loom-save-${randomUUID()}`);
    let file: Awaited<ReturnType<typeof fs.open>> | undefined;
    try {
      file = await fs.open(temporary, 'wx');
      await file.writeFile(bytes);
      await file.sync();
      await file.close();
      file = undefined;
      await fs.link(temporary, target);
      const directory = await fs.open(dirname(target), 'r');
      try {
        await directory.sync();
      } finally {
        await directory.close();
      }
    } finally {
      await file?.close();
      await fs.rm(temporary, { force: true });
    }
    await this.refresh();
    return this.snapshot();
  }
  async importExternalImage(projectId: string, source: string, path: string) {
    await this.current();
    if (this.project?.id !== projectId)
      throw new Error('The open paper changed. Choose the image again.');
    const mime = imageMime(source);
    if (!mime || imageMime(path) !== mime) throw new Error('Choose a supported image file.');
    const file = await fs.open(source, constants.O_RDONLY | constants.O_NONBLOCK);
    try {
      const before = await file.stat();
      if (!before.isFile() || before.size > 10 * 1024 * 1024)
        throw new Error('Choose an image of at most 10 MiB.');
      const buffer = Buffer.alloc(before.size + 1);
      let offset = 0;
      while (offset < buffer.length) {
        const read = await file.read(buffer, offset, buffer.length - offset, offset);
        if (!read.bytesRead) break;
        offset += read.bytesRead;
      }
      const after = await file.stat();
      if (
        offset !== before.size ||
        after.size !== before.size ||
        after.mtimeMs !== before.mtimeMs ||
        after.ctimeMs !== before.ctimeMs
      )
        throw new Error('The selected image changed while it was being copied. Choose it again.');
      return await this.saveImage(projectId, path, buffer.subarray(0, offset), true);
    } finally {
      await file.close();
    }
  }
  async importExternalFile(projectId: string, source: string, path: string) {
    await this.current();
    if (this.project?.id !== projectId)
      throw new Error('The open paper changed. Choose the file again.');
    const extension = externalReferenceExtension(source);
    if (!extension || extname(path).slice(1).toLowerCase() !== extension)
      throw new Error(
        'Choose a PDF, document, data or text reference file. LaTeX sources must already be inside this paper folder.',
      );
    const file = await fs.open(source, constants.O_RDONLY | constants.O_NONBLOCK);
    try {
      const before = await file.stat();
      if (!before.isFile() || before.size > 32 * 1024 * 1024)
        throw new Error('Choose a reference file of at most 32 MiB.');
      const buffer = Buffer.alloc(before.size + 1);
      let offset = 0;
      while (offset < buffer.length) {
        const read = await file.read(buffer, offset, buffer.length - offset, offset);
        if (!read.bytesRead) break;
        offset += read.bytesRead;
      }
      const after = await file.stat();
      if (
        offset !== before.size ||
        after.size !== before.size ||
        after.mtimeMs !== before.mtimeMs ||
        after.ctimeMs !== before.ctimeMs
      )
        throw new Error('The selected file changed while it was being copied. Choose it again.');
      return await this.publishImportedFile(path, buffer.subarray(0, offset), true);
    } finally {
      await file.close();
    }
  }
  async create(path: string): Promise<ProjectSnapshot> {
    await fs.mkdir(path, { recursive: false });
    await fs.writeFile(
      join(path, 'main.tex'),
      '\\documentclass{article}\n\\begin{document}\n\\section{Introduction}\n\n\\end{document}\n',
      { flag: 'wx' },
    );
    return this.open(path);
  }
  async importFolder(source: string, destination: string): Promise<ProjectSnapshot> {
    const src = await fs.realpath(source);
    const target = join(await fs.realpath(dirname(destination)), basename(destination));
    if (target.startsWith(src + sep) || target === src)
      throw new Error('Choose a destination outside the source folder.');
    await fs.mkdir(destination, { recursive: false });
    for (const entry of await fs.readdir(src))
      await fs.cp(join(src, entry), join(destination, entry), {
        recursive: true,
        errorOnExist: true,
        force: false,
        filter: async (path) =>
          !(await fs.lstat(path)).isSymbolicLink() && !reservedSegment(basename(path)),
      });
    return this.open(destination);
  }
  async importZip(source: string, destination: string): Promise<ProjectSnapshot> {
    const archive = await fs.open(source, constants.O_RDONLY | constants.O_NONBLOCK);
    let bytes: Buffer;
    try {
      const stat = await archive.stat();
      if (!stat.isFile() || stat.size > 64 * 1024 * 1024)
        throw new Error('Choose a regular ZIP file within the 64 MiB import limit.');
      bytes = Buffer.alloc(stat.size);
      let offset = 0;
      while (offset < bytes.length) {
        const { bytesRead } = await archive.read(bytes, offset, bytes.length - offset, offset);
        if (!bytesRead) throw new Error('ZIP changed during import.');
        offset += bytesRead;
      }
    } finally {
      await archive.close();
    }
    let total = 0,
      count = 0;
    const entries = unzipSync(bytes, {
      filter: (file) => {
        const entryPath = file.name.replace(/\/$/, '');
        relativePath.parse(entryPath);
        // A paper archive must never install repository hooks, config or
        // Loom's own temporary files. Reject the whole archive before writing.
        if (entryPath.split('/').some(reservedSegment))
          throw new Error('ZIP contains repository metadata or temporary files.');
        total += file.originalSize;
        if (++count > 2000 || total > 128 * 1024 * 1024)
          throw new Error('ZIP exceeds project import limits.');
        return true;
      },
    });
    await fs.mkdir(destination, { recursive: false });
    for (const [path, data] of Object.entries(entries)) {
      if (path.endsWith('/')) {
        await fs.mkdir(join(destination, path), { recursive: true });
        continue;
      }
      await fs.mkdir(dirname(join(destination, path)), { recursive: true });
      await fs.writeFile(join(destination, path), data, { flag: 'wx' });
    }
    return this.open(destination);
  }
  async refresh(observe = false, onlyFileId?: string): Promise<void> {
    if (!this.project) return;
    const onlyFile = onlyFileId
      ? this.project.files.find((file) => file.id === onlyFileId)
      : undefined;
    if (onlyFileId && !onlyFile) return;
    const disk = onlyFile ? await this.scanOne(onlyFile, observe) : await this.scan(observe);
    // Persisting a project serializes every Yjs update. Only do that when a
    // refresh actually observed or produced a change; idle polls stay read-only.
    let changed = false;
    for (const file of this.project.files) {
      if (onlyFileId && file.id !== onlyFileId) continue;
      let found = disk.get(file.path);
      if (!found && !file.deleted) {
        const renamed = [...disk].find(
          ([path, v]) =>
            v.inode === file.inode &&
            // Require content evidence: recycled inodes must not hijack an
            // unrelated new file and merge the old document into it.
            (v.revision === file.diskRevision || (!!file.baseline && v.text === file.baseline)) &&
            !this.project!.files.some((f) => f.path === path && !f.deleted),
        );
        if (renamed) {
          file.path = renamed[0];
          found = renamed[1];
          changed = true;
        }
      }
      const diskKind = found ? (found.text === null ? 'binary' : 'text') : 'missing';
      if (file.diskKind !== diskKind) changed = true;
      file.diskKind = diskKind;
      const diskRevision = found?.revision ?? null;
      if (file.diskRevision !== diskRevision) changed = true;
      file.diskRevision = diskRevision;
      // Line endings are presentation, not content: both sides are canonical LF,
      // so only the preferred disk encoding follows the file we just observed.
      if (found && found.text !== null) {
        const eol = found.eol ?? '\n';
        if (file.eol !== eol) {
          file.eol = eol;
          changed = true;
        }
      }
      // Binary assets cannot be merged. If the file exists on disk, that copy is
      // authoritative, so a transient missing observation (for example while an
      // external build rewrites its PDF) must not leave a permanent conflict.
      if (file.binary) {
        // A large/binary asset may be replaced by valid UTF-8 text (or shrink
        // below the text limit). Restore editability instead of staying binary.
        if (found && found.text !== null) {
          file.binary = false;
          file.deleted = false;
          file.conflict = false;
          file.baseline = found.text;
          file.disk = found.text;
          file.eol = found.eol ?? '\n';
          file.inode = found.inode;
          this.setText(file, found.text, true);
          changed = true;
        } else {
          if (file.conflict) {
            file.conflict = false;
            changed = true;
          }
          if (!found) {
            if (file.disk !== null) {
              file.disk = null;
              changed = true;
            }
            continue;
          }
          if (file.deleted) {
            file.deleted = false;
            changed = true;
          }
          if (file.inode !== found.inode) {
            file.inode = found.inode;
            changed = true;
          }
          disk.delete(file.path);
          continue;
        }
      }
      if (file.deleted) {
        if (found) {
          disk.delete(file.path);
          file.deleted = false;
          file.conflict = true;
          file.disk = found.text;
          changed = true;
        }
        continue;
      }
      if (!found) {
        if (!file.conflict) {
          file.conflict = true;
          changed = true;
        }
        if (file.disk !== null) {
          file.disk = null;
          changed = true;
        }
        continue;
      }
      disk.delete(file.path);
      if (file.inode !== found.inode) {
        file.inode = found.inode;
        changed = true;
      }
      if (file.disk !== found.text) {
        file.disk = found.text;
        changed = true;
      }
      if (found.text === null) {
        if (!file.conflict) {
          file.conflict = true;
          changed = true;
        }
        continue;
      }
      // The common idle path never needs the local document at all. Only pull
      // the full text when the disk actually diverged from the last baseline.
      if (found.text === file.baseline) {
        if (!file.conflict) continue;
        if (this.text(file) === found.text) {
          file.conflict = false;
          changed = true;
        }
        continue;
      }
      const local = this.text(file);
      const merged = reconcile(file.baseline ?? '', local, found.text, DIFF_BUDGET);
      if (merged === null) {
        if (!file.conflict) {
          file.conflict = true;
          changed = true;
        }
        continue;
      }
      if (!this.setText(file, merged, local === file.baseline)) {
        if (!file.conflict) {
          file.conflict = true;
          changed = true;
        }
        continue;
      }
      file.baseline = found.text;
      file.conflict = false;
      changed = true;
      // A refreshed three-way merge must reach disk immediately. Leaving it
      // only in Yjs makes the paper look unsaved and makes builds stale.
      await this.save(file);
    }
    for (const [path, found] of onlyFile ? [] : disk) {
      const file: RecordFile = {
        id: randomUUID(),
        path,
        baseline: found.text,
        state: [],
        binary: found.text === null,
        deleted: false,
        inode: found.inode,
        conflict: false,
        disk: found.text,
        diskKind: found.text === null ? 'binary' : 'text',
        diskRevision: found.revision,
        eol: found.eol ?? '\n',
      };
      if (found.text !== null) this.setText(file, found.text);
      this.project.files.push(file);
      changed = true;
    }
    if (!onlyFileId && !this.project.rootId) {
      const roots = this.project.files.filter(
        (f) => !f.deleted && f.baseline?.includes('\\documentclass'),
      );
      if (roots.length === 1) {
        this.project.rootId = roots[0].id;
        changed = true;
      }
    }
    if (!onlyFile || onlyFile.path === 'loom.build.json') {
      const buildBefore = JSON.stringify([
        this.project.rootId,
        this.project.buildConfigRevision,
        this.project.buildConfigError,
        this.project.buildSettings,
      ]);
      this.readBuildConfiguration();
      if (
        buildBefore !==
        JSON.stringify([
          this.project.rootId,
          this.project.buildConfigRevision,
          this.project.buildConfigError,
          this.project.buildSettings,
        ])
      )
        changed = true;
    }
    if (changed) {
      this.persist();
      this.scheduleHistoryCheckpoint();
    }
    if (!onlyFileId) {
      const liveFiles = this.project.files.filter((file) => !file.deleted);
      const inputs = liveFiles.map(({ id, path, binary, state }) => ({ id, path, binary, state }));
      const previous = this.indexed;
      const reindex =
        !previous ||
        this.store.indexCount(this.root) !== inputs.length ||
        inputs.length !== previous.inputs.length ||
        inputs.some((file, i) => {
          const old = previous.inputs[i];
          return (
            file.id !== old.id ||
            file.path !== old.path ||
            file.binary !== old.binary ||
            file.state !== old.state
          );
        });
      if (reindex) {
        this.store.index(
          this.root,
          liveFiles.map((file) => ({
            id: file.id,
            path: file.path,
            content: file.binary ? '' : this.doc(file).getText('source').toString(),
          })),
        );
        this.indexed = { inputs, revision: this.store.changeCount() };
      }
    }
  }

  private async save(file: RecordFile, source: 'human' | 'agent' = 'human'): Promise<void> {
    if (file.binary || file.deleted || file.conflict) return;
    const text = normalizeNewlines(this.doc(file).getText('source').toString());
    if (text === file.baseline) return;
    const eol = file.eol ?? '\n';
    const target = await this.safe(file.path);
    let bytes: Buffer | null = null;
    try {
      bytes = await fs.readFile(target);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
    }
    // Prefer the raw hash of the disk state the baseline was observed from.
    // This is exact for CRLF and mixed-EOL files, where re-encoding the
    // canonical baseline with a single EOL would invent a false conflict.
    const expected =
      file.overrideHash ??
      file.diskRevision ??
      (file.baseline === null ? null : hash(encodeNewlines(file.baseline, eol)));
    const diskHash = bytes === null ? null : hash(bytes);
    if (diskHash !== expected) {
      file.conflict = true;
      file.diskRevision = diskHash;
      const decoded = bytes === null ? null : bytes.toString('utf8');
      file.disk = decoded === null ? null : normalizeNewlines(decoded);
      if (decoded !== null) file.eol = detectLineEnding(decoded);
      this.persist();
      this.scheduleHistoryCheckpoint();
      return;
    }
    if (source === 'human') this.onHumanWrite?.(file.path);
    this.persist();
    const written = Buffer.from(encodeNewlines(text, eol), 'utf8');
    const temp = join(dirname(target), `.loom-save-${randomUUID()}`);
    try {
      const handle = await fs.open(temp, 'wx', 0o600);
      try {
        await handle.writeFile(written);
        await handle.sync();
      } finally {
        await handle.close();
      }
      // Resolve mode before the final consistency read so no avoidable await
      // sits between the hash check and the atomic rename.
      try {
        await fs.chmod(temp, (await fs.stat(target)).mode);
      } catch {
        /* New file. */
      }
      let latest: Buffer | null = null;
      try {
        latest = await fs.readFile(target);
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
      }
      if ((latest === null ? null : hash(latest)) !== diskHash) {
        file.conflict = true;
        file.diskRevision = latest === null ? null : hash(latest);
        const decoded = latest === null ? null : latest.toString('utf8');
        file.disk = decoded === null ? null : normalizeNewlines(decoded);
        if (decoded !== null) file.eol = detectLineEnding(decoded);
        this.persist();
        return;
      }
      await renameWithRetry(temp, target);
      const dir = await fs.open(dirname(target), 'r');
      try {
        await dir.sync();
      } finally {
        await dir.close();
      }
      delete file.overrideHash;
      file.diskKind = 'text';
      file.diskRevision = hash(written);
      file.baseline = text;
      file.disk = text;
      const stat = await fs.stat(target);
      file.inode = `${stat.dev}:${stat.ino}`;
      this.persist();
      this.scheduleHistoryCheckpoint();
    } finally {
      await fs.rm(temp, { force: true });
    }
  }
  async command(command: ProjectCommand): Promise<ProjectSnapshot | null> {
    if (command.type === 'reopen') return this.reopen(command.projectId);
    if (command.type === 'library') throw new Error('Use the library result boundary.');
    if (command.type === 'rename-project')
      return this.renameLibraryProject(command.projectId, command.name);
    if (command.type === 'delete-project')
      throw new Error('Project deletion requires system Trash.');
    if (command.type === 'current') return this.current();
    if (!this.project) await this.current();
    if (!this.project) throw new Error('Open a project first.');
    // Preferences are private metadata; an unplugged project must not prevent saving working state or leaving it.
    if (command.type === 'preferences') {
      this.project.preferences = command.value;
      this.persist();
      return this.snapshot();
    }
    if (command.type === 'load') {
      this.loadedId = command.fileId;
      // Opening a tab never changes disk state. Return the snapshot directly.
      return this.snapshot();
    }
    if (command.type === 'sync') {
      this.loadedId = command.fileId;
      const file = this.project.files.find((f) => f.id === command.fileId);
      if (!file || file.binary) throw new Error('Text file is unavailable.');
      const baseline = command.baseline === null ? null : normalizeNewlines(command.baseline);
      const text = normalizeNewlines(command.text);
      Y.applyUpdate(this.doc(file), Uint8Array.from(command.update));
      // A stale renderer or IndexedDB recovery update can still insert CRLF into
      // an otherwise canonical Y.Text. Normalize the live document before any
      // offset-sensitive reconcile/save so Yjs indexes and editor offsets agree.
      const live = this.text(file);
      if (live.includes('\r')) this.setText(file, normalizeNewlines(live), true);
      if (baseline !== file.baseline && text !== baseline) {
        const merged = reconcile(baseline ?? '', text, file.baseline ?? '', DIFF_BUDGET);
        const applied = this.setText(file, merged ?? text);
        if (merged === null || !applied) {
          file.conflict = true;
          file.disk = file.baseline;
        }
      }
      file.state = Array.from(Y.encodeStateAsUpdate(this.doc(file)));
      // The update event cleared the cache; seed it once for the next snapshot.
      this.localRevision(file);
      this.persist();
      // Observe only this document's disk state (merge external edits), then
      // write it. This replaces a project-wide read/hash on every autosave.
      await this.refresh(false, file.id);
      await this.save(file);
      this.updateIndex(file);
      return this.snapshot();
    }
    // Search is authoritative: read once before querying so the index cannot
    // miss an external write. Other commands reuse the cached stat signatures.
    await this.refresh(command.type === 'search' ? false : true);
    if (
      command.type === 'refresh' &&
      command.knownRevision &&
      command.knownRevision === this.workspaceRevision()
    )
      return null;
    if (command.type === 'preview-image') {
      if (this.project.id !== command.projectId) throw new Error('The open paper changed.');
      const file = this.project.files.find((f) => f.path === command.path && !f.deleted);
      if (!file) throw new Error('This image is no longer in the paper.');
      const mime = imageMime(command.path);
      if (!mime || !['image/png', 'image/jpeg', 'image/gif', 'image/webp'].includes(mime))
        throw new Error('Unsupported image format.');
      await validateImage(this.root, command.path);
      const handle = await fs.open(await this.safe(command.path), 'r');
      let bytes: Buffer;
      try {
        const stat = await handle.stat();
        if (!stat.isFile() || stat.size > 10 * 1024 * 1024)
          throw new Error('This image is too large to preview.');
        bytes = Buffer.alloc(stat.size);
        const read = await handle.read(bytes, 0, bytes.length, 0);
        if (read.bytesRead !== bytes.length || !imageBytesMatch(mime, bytes))
          throw new Error('This image changed while opening. Try again.');
      } finally {
        await handle.close();
      }
      return {
        ...this.snapshot(),
        imagePreview: {
          path: command.path,
          mime: mime as 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp',
          data: bytes.toString('base64'),
        },
      };
    }
    if (command.type === 'search') {
      const hits = this.store.hits(this.root, command.query);
      return {
        ...this.snapshot(),
        matches: [...new Set(hits.map((hit) => hit.fileId))],
        hits,
      };
    }
    if (command.type === 'import-image') {
      return this.saveImage(command.projectId, command.path, Buffer.from(command.data, 'base64'));
    } else if (command.type === 'create-folder') {
      this.assertProject(command.projectId);
      const target = await this.safe(command.path);
      try {
        await fs.mkdir(target);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'EEXIST')
          throw new Error('A file or folder with this name already exists.');
        throw error;
      }
      await this.refresh(true);
    } else if (command.type === 'create') {
      const path = await this.safe(command.path);
      await fs.mkdir(dirname(path), { recursive: true });
      await fs.writeFile(path, '', { flag: 'wx' });
      await this.refresh();
    } else if ('fileId' in command) {
      const file = this.project.files.find((f) => f.id === command.fileId);
      if (!file) throw new Error('File is no longer in this project.');
      if (command.type === 'root') {
        if (file.deleted || !file.path.endsWith('.tex'))
          throw new Error('Select a .tex root document.');
        this.project.rootId = file.id;
      }
      if (command.type === 'rename') {
        if (file.deleted || file.conflict) throw new Error('Resolve this file before renaming.');
        const target = await this.safe(command.path);
        try {
          await fs.lstat(target);
          throw new Error('A file already exists at that path.');
        } catch (e) {
          if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
        }
        await fs.mkdir(dirname(target), { recursive: true });
        await renameWithRetry(await this.safe(file.path), target);
        file.path = command.path;
      }
      if (command.type === 'delete') {
        if (file.conflict) throw new Error('Resolve this file before deletion.');
        const bytes = await fs.readFile(await this.safe(file.path));
        file.recovery = Array.from(bytes);
        this.persist();
        await fs.unlink(await this.safe(file.path));
        file.deleted = true;
        if (this.project.rootId === file.id) this.project.rootId = null;
      }
      if (command.type === 'restore') {
        if (!file.deleted && !(file.conflict && file.diskKind === 'missing' && file.recovery))
          throw new Error('This file has no deleted recovery copy.');
        const bytes = Buffer.from(
          file.recovery ?? Array.from(Buffer.from(this.doc(file).getText('source').toString())),
        );
        await fs.mkdir(dirname(await this.safe(file.path)), { recursive: true });
        await fs.writeFile(await this.safe(file.path), bytes, { flag: 'wx' });
        const decoded = bytes.toString('utf8');
        file.deleted = false;
        file.eol = file.binary ? '\n' : detectLineEnding(decoded);
        file.baseline = file.binary ? null : normalizeNewlines(decoded);
        file.disk = file.baseline;
        file.diskKind = file.binary ? 'binary' : 'text';
        file.diskRevision = hash(bytes);
        file.conflict = false;
      }
      if (command.type === 'resolve') {
        if (!file.conflict) throw new Error('This conflict has already changed.');
        if (file.disk !== command.disk || (file.diskRevision ?? null) !== command.diskRevision)
          throw new Error('The disk changed again. Review the latest conflict.');
        if (command.choice === 'disk') {
          if (file.diskKind === 'binary') {
            file.binary = true;
            file.baseline = null;
          } else if (file.disk === null) {
            file.deleted = true;
            if (this.project.rootId === file.id) this.project.rootId = null;
          } else {
            this.setText(file, file.disk, true);
            file.baseline = file.disk;
          }
        } else {
          if (file.diskKind === 'binary') {
            if (file.diskRevision?.startsWith('stat:'))
              throw new Error(
                'This replacement exceeds the text size limit. Keep the disk asset or recover the source to another file.',
              );
            file.overrideHash = file.diskRevision ?? undefined;
          }
          file.baseline = file.disk;
        }
        file.conflict = false;
        if (command.choice === 'local' && !file.binary) await this.save(file);
      }
    }
    // Read-only commands (load, refresh, search) must not churn the metadata
    // database. Mutating commands persist their project record explicitly.
    if (
      command.type === 'create' ||
      command.type === 'root' ||
      command.type === 'rename' ||
      command.type === 'delete' ||
      command.type === 'restore' ||
      command.type === 'resolve'
    )
      this.persist();
    return this.snapshot();
  }
  private readBuildConfiguration() {
    if (!this.project) return;
    const file = this.project.files.find((f) => !f.deleted && f.path === 'loom.build.json');
    if (!file) {
      delete this.project.buildSettings;
      delete this.project.buildConfigError;
      delete this.project.buildConfigRevision;
      return;
    }
    const text = file.binary ? '' : this.doc(file).getText('source').toString();
    const baseRevision = hash(text) + ':' + String(file.conflict);
    try {
      if (file.conflict) throw new Error('Configuration needs external-change review.');
      const config = portableBuildSchema.parse(JSON.parse(text));
      const root = this.project.files.find(
        (f) => !f.deleted && f.path === config.root && f.path.endsWith('.tex'),
      );
      const revision = `${baseRevision}:${root?.id}:${root?.path}:${root?.diskKind}`;
      if (this.project.buildConfigRevision === revision) return;
      this.project.buildConfigRevision = revision;
      if (!root || root.diskKind !== 'text')
        throw new Error('Configured root is missing or unavailable.');
      this.project.rootId = root.id;
      this.project.buildSettings = config.settings;
      delete this.project.buildConfigError;
    } catch {
      delete this.project.buildConfigRevision;
      this.project.buildConfigError =
        'Invalid, missing-root or conflicting loom.build.json. Review the file, select the root and save build settings to repair it.';
    }
  }
  async configureBuild(
    projectId: string,
    settings: BuildSettings,
    source: 'human' | 'agent' = 'human',
  ) {
    const context = this.buildContext(projectId);
    const root = context.files.find((f) => f.id === context.snapshot.rootId)?.path;
    if (!root) throw new Error('Choose a root .tex document before saving build settings.');
    await this.refresh();
    let file = this.project!.files.find((f) => !f.deleted && f.path === 'loom.build.json');
    if (!file) {
      await this.command({ type: 'create', path: 'loom.build.json' });
      file = this.project!.files.find((f) => !f.deleted && f.path === 'loom.build.json');
    }
    if (!file || file.binary || file.conflict)
      throw new Error('Resolve external changes to loom.build.json before saving settings.');
    // Use the same checkpointed, fingerprint-checked atomic write as manuscript text.
    if (!this.setText(file, JSON.stringify({ version: 1, root, settings }, null, 2) + '\n'))
      throw new Error('Build configuration is too complex to update safely. Edit it manually.');
    this.persist();
    await this.save(file, source);
    if (file.conflict)
      throw new Error(
        'Build configuration changed on disk. Review the conflict before saving settings.',
      );
    await this.refresh();
  }
  /** Agent writes enter the same observed filesystem bridge; call inside run() after editor flush. */
  async agentCreateFile(projectId: string, path: string, text: string) {
    this.buildContext(projectId);
    if (Buffer.byteLength(text, 'utf8') > MAX_FILE || text.includes('\0'))
      throw new Error('Use a bounded UTF-8 text file.');
    const target = await this.safe(path);
    await fs.mkdir(dirname(target), { recursive: true });
    const temporary = join(dirname(target), `.loom-save-${randomUUID()}`);
    try {
      const handle = await fs.open(temporary, 'wx', 0o600);
      try {
        await handle.writeFile(text, 'utf8');
        await handle.sync();
      } finally {
        await handle.close();
      }
      await fs.link(temporary, target);
      const folder = await fs.open(dirname(target), 'r');
      try {
        await folder.sync();
      } finally {
        await folder.close();
      }
    } finally {
      await fs.rm(temporary, { force: true });
    }
    await this.refresh();
  }
  async agentSetRoot(projectId: string, path: string) {
    const context = this.buildContext(projectId);
    const file = this.project!.files.find((file) => !file.deleted && file.path === path);
    if (!file || file.binary || file.conflict || !path.endsWith('.tex'))
      throw new Error('Choose an available, conflict-free .tex document.');
    this.project!.rootId = file.id;
    await this.configureBuild(projectId, context.settings ?? defaultBuildSettings, 'agent');
  }
  /** Internal only: native roots never cross the renderer bridge. Call inside run(). */
  buildContext(projectId: string) {
    if (!this.project || this.project.id !== projectId)
      throw new Error('The open project changed.');
    const snapshot = this.snapshot();
    return {
      settings: this.project.buildSettings,
      configError: this.project.buildConfigError,
      root: this.root,
      snapshot,
      files: this.project.files
        .filter((f) => !f.deleted && !(f.binary && f.diskKind === 'missing'))
        .map((f) => ({
          id: f.id,
          path: f.path,
          diskKind: f.diskKind ?? (f.binary ? 'binary' : 'text'),
          revision: f.binary ? f.diskRevision : hash(this.doc(f).getText('source').toString()),
          text: f.binary ? null : this.doc(f).getText('source').toString(),
        })),
    };
  }
  /** Internal agent recovery boundary. Call only within run(), after renderer flush. */
  async agentFiles(projectId: string, includeSensitivePaths = false): Promise<Map<string, Buffer>> {
    this.assertProject(projectId);
    // Cache-backed observation discovers files the agent created or removed
    // without re-reading unchanged content.
    await this.refresh(true);
    const result = new Map<string, Buffer>();
    let total = 0;
    for (const file of this.project!.files) {
      if (file.deleted || (file.binary && file.diskKind === 'missing')) continue;
      // Credentials are never copied into agent recovery snapshots or exposed
      // to the review UI, even if the native harness can see them on disk.
      // Export preflight needs the path so it can list the file as excluded,
      // but it must not read or carry the secret bytes.
      if (isSensitivePath(file.path)) {
        if (includeSensitivePaths) result.set(file.path, Buffer.alloc(0));
        continue;
      }
      const target = await this.safe(file.path);
      let bytes: Buffer;
      try {
        bytes = await fs.readFile(target);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue;
        throw error;
      }
      total += bytes.length;
      if (total > 128 * 1024 * 1024)
        throw new Error('Agent recovery supports papers up to 128 MiB.');
      result.set(file.path, bytes);
    }
    return result;
  }
  async agentRestore(
    projectId: string,
    path: string,
    expected: Buffer | null,
    desired: Buffer | null,
  ): Promise<void> {
    this.buildContext(projectId);
    const target = await this.safe(path);
    let current: Buffer | null = null;
    try {
      current = await fs.readFile(target);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    if (
      (current === null) !== (expected === null) ||
      (current && expected && !current.equals(expected))
    )
      throw new Error('This file changed again. Review its latest version before reverting.');
    const file =
      this.project!.files.find((f) => f.path === path && !f.deleted) ??
      this.project!.files.find((f) => f.path === path);
    if (
      file &&
      ((file.conflict &&
        !(
          expected === null &&
          file.diskKind === 'missing' &&
          this.doc(file).getText('source').toString() === file.baseline
        )) ||
        (!file.binary && this.doc(file).getText('source').toString() !== file.baseline))
    )
      throw new Error('Review or save your newer writing before reverting this file.');
    if (desired === null) {
      if (file) {
        file.recovery = Array.from(current!);
        this.persist();
      }
      await fs.unlink(target);
      if (file) {
        file.deleted = true;
        file.conflict = false;
        if (this.project!.rootId === file.id) this.project!.rootId = null;
        this.persist();
      }
    } else {
      // Buffer from a caller may be canonical LF. Preserve the target file's
      // existing disk encoding when it is a text file, and encode before the
      // write rather than letting a revert silently convert CRLF to LF.
      let writeBytes = desired;
      if (file && !file.binary) {
        try {
          const decoded = new TextDecoder('utf-8', { fatal: true }).decode(desired);
          if (!decoded.includes('\0'))
            writeBytes = Buffer.from(
              encodeNewlines(decoded, file.eol ?? detectLineEnding(decoded)),
              'utf8',
            );
        } catch {
          /* Binary recovery. */
        }
      }
      await fs.mkdir(dirname(target), { recursive: true });
      if (!current) await fs.writeFile(target, writeBytes, { flag: 'wx' });
      else {
        const temp = join(dirname(target), `.loom-save-${randomUUID()}`);
        try {
          const handle = await fs.open(temp, 'wx', 0o600);
          try {
            await handle.writeFile(writeBytes);
            await handle.sync();
          } finally {
            await handle.close();
          }
          const latest = await fs.readFile(target);
          if (!latest.equals(current))
            throw new Error('This file changed again. Review before reverting.');
          await renameWithRetry(temp, target);
          const directory = await fs.open(dirname(target), 'r');
          try {
            await directory.sync();
          } finally {
            await directory.close();
          }
        } finally {
          await fs.rm(temp, { force: true });
        }
      }
      if (file) {
        let text: string | null = null;
        try {
          const decoded = new TextDecoder('utf-8', { fatal: true }).decode(writeBytes);
          if (!decoded.includes('\0')) {
            text = normalizeNewlines(decoded);
            file.eol = detectLineEnding(decoded);
          }
        } catch {
          /* Binary recovery. */
        }
        file.binary = text === null;
        file.baseline = text;
        file.conflict = false;
        file.deleted = false;
        if (text !== null) this.setText(file, text, true);
        this.persist();
      }
    }
    await this.refresh();
  }
  private resetHistory(): void {
    clearTimeout(this.historyTimer);
    this.historyTimer = undefined;
    this.historyDirty = false;
    this.historyLastAt = 0;
    this.historyLastDigest = '';
    if (!this.history || !this.project) return;
    const latest = this.history.latest(this.project.id);
    if (!latest) return;
    this.historyLastAt = latest.createdAt;
    this.historyLastDigest = latest.digest;
  }

  private scheduleHistoryCheckpoint(): void {
    if (!this.history || !this.project) return;
    this.historyDirty = true;
    if (this.historyTimer) return;
    const wait = Math.max(1000, 60000 - (Date.now() - this.historyLastAt));
    this.historyTimer = setTimeout(() => {
      this.historyTimer = undefined;
      if (!this.historyDirty) return;
      this.historyDirty = false;
      void this.checkpointHistory('autosave', 'Autosave', true).catch(() => {});
    }, wait);
    this.historyTimer.unref?.();
  }

  checkpointHistory(
    kind: CheckpointKind,
    label?: string,
    force = false,
    protectCheckpointId?: string,
  ): Promise<HistoryCheckpoint | null> {
    const projectId = this.project?.id;
    if (!this.history || !projectId) return Promise.resolve(null);
    const next = this.historyQueue.then(() =>
      this.writeCheckpoint(projectId, kind, label, force, protectCheckpointId),
    );
    this.historyQueue = next.catch(() => {});
    return next;
  }

  private async writeCheckpoint(
    projectId: string,
    kind: CheckpointKind,
    label: string | undefined,
    force: boolean,
    protectCheckpointId?: string,
  ): Promise<HistoryCheckpoint | null> {
    if (!this.history || !this.project || this.project.id !== projectId) return null;
    if (!force && kind === 'autosave' && Date.now() - this.historyLastAt < 60000) return null;
    const entries: Array<{ path: string; hash: string; binary: boolean; size: number }> = [];
    // A safety checkpoint is the rollback copy. Verify existing blobs by
    // content, not just size, and repair a damaged one from current bytes.
    const verifyExisting = kind === 'restore';
    const usableSize = async (contentHash: string): Promise<number | null> => {
      const size = this.history!.blobSize(contentHash);
      if (size === null || !(await this.history!.hasBlob(contentHash))) return null;
      if (verifyExisting) {
        try {
          await this.history!.verifyBlob(contentHash);
        } catch {
          return null;
        }
      }
      return size;
    };
    for (const file of this.project.files) {
      if (isSensitivePath(file.path)) continue;
      if (file.deleted) {
        // Deleting a file stores its bytes only in `recovery`. A safety
        // checkpoint taken before restoring an older copy must include those
        // bytes, otherwise the newer deletion is unrecoverable.
        if (!file.recovery) continue;
        const bytes = Buffer.from(file.recovery);
        const contentHash = hash(bytes);
        const existing = await usableSize(contentHash);
        const size = existing ?? (await this.history.putBlob(contentHash, bytes));
        entries.push({ path: file.path, hash: contentHash, binary: file.binary, size });
        continue;
      }
      if (file.binary) {
        if (file.diskKind === 'missing') continue;
        let contentHash = file.diskRevision ?? '';
        let size =
          contentHash && !contentHash.startsWith('stat:') ? await usableSize(contentHash) : null;
        if (size === null) {
          const bytes = await fs.readFile(await this.safe(file.path));
          contentHash = hash(bytes);
          size = await this.history.putBlob(contentHash, bytes);
        }
        if (!contentHash || contentHash.startsWith('stat:')) continue;
        entries.push({ path: file.path, hash: contentHash, binary: true, size });
      } else {
        const contentHash = this.localRevision(file);
        const existing = await usableSize(contentHash);
        const size =
          existing ??
          (await this.history.putBlob(contentHash, Buffer.from(this.text(file), 'utf8')));
        entries.push({ path: file.path, hash: contentHash, binary: false, size });
      }
    }
    entries.sort((a, b) => a.path.localeCompare(b.path));
    if (!this.project || this.project.id !== projectId) return null;
    const digest = hash(JSON.stringify(entries));
    if (digest === this.historyLastDigest) return null;
    const checkpoint = await this.history.create(
      projectId,
      kind,
      label ?? kind,
      digest,
      entries,
      protectCheckpointId ?? this.historyProtect,
    );
    this.historyLastDigest = digest;
    this.historyLastAt = checkpoint.createdAt;
    this.historyDirty = false;
    return checkpoint;
  }

  historyList(projectId: string): HistoryCheckpoint[] {
    this.assertProject(projectId);
    if (!this.history) throw new Error('Version history is unavailable.');
    return this.history.list(projectId);
  }

  historyCheckpoint(projectId: string, checkpointId: string): HistoryCheckpoint {
    this.assertProject(projectId);
    if (!this.history) throw new Error('Version history is unavailable.');
    const checkpoint = this.history.get(projectId, checkpointId);
    if (!checkpoint) throw new Error('This checkpoint is no longer available.');
    return checkpoint;
  }

  historyFiles(projectId: string, checkpointId: string): HistoryFile[] {
    this.historyCheckpoint(projectId, checkpointId);
    return this.history!.files(checkpointId).filter((file) => !isSensitivePath(file.path));
  }
  /** Read a verified checkpoint blob for an explicit export. */
  async historyBlob(hash: string): Promise<Buffer> {
    if (!this.history) throw new Error('Version history is unavailable.');
    if (!/^[a-f0-9]{64}$/.test(hash)) throw new Error('Invalid checkpoint content hash.');
    return this.history.readBlob(hash);
  }

  async historyDiff(projectId: string, checkpointId: string, path: string): Promise<HistoryDiff> {
    this.assertProject(projectId);
    if (!this.history) throw new Error('Version history is unavailable.');
    if (isSensitivePath(path))
      throw new Error('Sensitive files are not included in version history.');
    if (!this.history.get(projectId, checkpointId))
      throw new Error('This checkpoint is no longer available.');
    const entry = this.history.files(checkpointId).find((file) => file.path === path);
    if (!entry) throw new Error('This file is not in the selected checkpoint.');
    const before = await this.history.readBlob(entry.hash);
    const current = this.project!.files.find((file) => file.path === path && !file.deleted);
    if (entry.binary || current?.binary) return { path, binary: true, text: '', truncated: false };
    const beforeText = normalizeNewlines(before.toString('utf8'));
    const afterText = current ? this.text(current) : '';
    const patch = createTwoFilesPatch(
      `a/${path}`,
      `b/${path}`,
      beforeText,
      afterText,
      'checkpoint',
      'current',
      { context: 3 },
    );
    const truncated = patch.length > 250000;
    return {
      path,
      binary: false,
      text: truncated ? patch.slice(0, 250000) : patch,
      truncated,
    };
  }

  async restoreCheckpoint(projectId: string, checkpointId: string): Promise<void> {
    this.assertProject(projectId);
    if (!this.history) throw new Error('Version history is unavailable.');
    const checkpoint = this.history.get(projectId, checkpointId);
    if (!checkpoint) throw new Error('This checkpoint is no longer available.');
    const entries = this.history
      .files(checkpointId)
      .filter((entry) => !isSensitivePath(entry.path));
    if (!entries.length) throw new Error('This checkpoint has no files to restore.');

    const previousProtect = this.historyProtect;
    this.historyProtect = checkpointId;
    try {
      // Refresh first so the safety checkpoint describes the disk the restore is
      // about to replace, not a stale watcher observation. Then require all local
      // writing to be saved/resolved: a text conflict means disk content exists
      // only on disk, and a before-restore checkpoint cannot represent both sides.
      await this.refresh();
      const targets = new Set(entries.map((entry) => entry.path));
      const blocked = this.project!.files.find(
        (file) =>
          !file.deleted &&
          targets.has(file.path) &&
          !isSensitivePath(file.path) &&
          ((file.conflict && file.disk !== null) ||
            (!file.binary && !file.conflict && this.text(file) !== file.baseline)),
      );
      if (blocked)
        throw new Error(
          `Save or resolve all writing before restoring a checkpoint (${blocked.path}).`,
        );

      // Verify every blob and target boundary before the first write. A missing or
      // corrupt later blob must not leave earlier files half-restored. Snapshot
      // the target hashes too so an external write during the restore aborts
      // instead of being overwritten without a recovery copy.
      const expectedDisk = new Map<string, string | null>();
      for (const entry of entries) {
        await this.history.verifyBlob(entry.hash);
        const target = await this.safe(entry.path);
        try {
          if ((await fs.lstat(target)).isDirectory())
            throw new Error(`Cannot restore ${entry.path}: a folder is in the way.`);
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
        }
        let current: Buffer | null = null;
        try {
          current = await fs.readFile(target);
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
        }
        expectedDisk.set(entry.path, current === null ? null : hash(current));
      }

      await this.checkpointHistory('restore', 'Before restore', true, checkpointId);
      for (const entry of entries) {
        const raw = await this.history.readBlob(entry.hash);
        const target = await this.safe(entry.path);
        let current: Buffer | null = null;
        try {
          current = await fs.readFile(target);
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
        }
        if ((current === null ? null : hash(current)) !== expectedDisk.get(entry.path))
          throw new Error(
            `Restore stopped because ${entry.path} changed. The before-restore checkpoint is available.`,
          );
        const existing = this.project!.files.find(
          (candidate) => candidate.path === entry.path && !candidate.deleted,
        );
        const record =
          existing ?? this.project!.files.find((candidate) => candidate.path === entry.path);
        const rawText = entry.binary ? null : raw.toString('utf8');
        const text = rawText === null ? null : normalizeNewlines(rawText);
        // New checkpoint blobs are canonical LF, so prefer the current file's
        // EOL; old CRLF blobs still reveal their original encoding.
        const eol: LineEnding =
          text === null
            ? '\n'
            : (record?.eol ?? (detectLineEnding(rawText!) === '\r\n' ? '\r\n' : '\n'));
        const bytes = text === null ? raw : Buffer.from(encodeNewlines(text, eol), 'utf8');
        await fs.mkdir(dirname(target), { recursive: true });
        await atomicReplace(target, bytes, '.loom-history-');
        if (!record) continue;
        delete record.overrideHash;
        record.deleted = false;
        record.conflict = false;
        record.binary = entry.binary;
        if (entry.binary) {
          record.baseline = null;
          record.disk = null;
          record.diskKind = 'binary';
          record.diskRevision = hash(bytes);
        } else {
          record.eol = eol;
          this.setText(record, text!, true);
          record.baseline = text;
          record.disk = text;
          record.diskKind = 'text';
          record.diskRevision = hash(bytes);
        }
      }
      await this.refresh(false);
      this.persist();
      await this.checkpointHistory('restore', `Restored ${checkpoint.label}`, true);
    } finally {
      this.historyProtect = previousProtect;
    }
  }

  /** Cheap digest of everything the renderer presents; content is not included. */
  private workspaceRevision(): string {
    const p = this.project!;
    return hash(
      JSON.stringify([
        p.id,
        this.folders,
        p.rootId,
        p.files.map((file) => [
          file.id,
          file.path,
          file.deleted,
          file.conflict,
          file.binary,
          file.diskKind ?? null,
          file.diskRevision ?? null,
          file.contentRevision ?? null,
        ]),
      ]),
    );
  }
  snapshot(): ProjectSnapshot {
    const p = this.project!;
    return {
      id: p.id,
      name: p.name,
      rootId: p.rootId,
      preferences: p.preferences,
      folders: this.folders,
      workspaceRevision: this.workspaceRevision(),
      sourceRevision: hash(
        JSON.stringify([
          p.rootId,
          p.files
            .filter((f) => !f.deleted)
            .map((f) => [
              f.path,
              f.binary ? f.diskRevision : this.localRevision(f),
              f.diskRevision ?? null,
              f.diskKind ?? null,
            ])
            .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
        ]),
      ),
      files: p.files.map((f) => {
        // Only the loaded document crosses the wire with text and update bytes.
        const text = f.binary ? null : f.id === this.loadedId ? this.text(f) : null;
        return {
          id: f.id,
          path: f.path,
          loaded: f.id === this.loadedId,
          text: f.binary ? null : f.id === this.loadedId ? text : '',
          update: f.id === this.loadedId ? f.state : [],
          baseline: f.id === this.loadedId ? f.baseline : null,
          disk: f.id === this.loadedId ? f.disk : null,
          diskKind: f.diskKind ?? (f.disk === null ? 'missing' : 'text'),
          diskRevision: f.id === this.loadedId ? (f.diskRevision ?? null) : null,
          conflict: f.conflict,
          deleted: f.deleted,
          revision: f.binary ? hash('') : this.localRevision(f),
          saved:
            !f.conflict &&
            !f.deleted &&
            (f.binary ? f.baseline === null : this.localRevision(f) === this.baselineRevision(f)),
        };
      }),
    };
  }
}
