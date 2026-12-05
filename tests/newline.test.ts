import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import * as Y from 'yjs';
import { MetadataStore } from '../src/services/project/store';
import {
  ProjectService,
  detectLineEnding,
  encodeNewlines,
  normalizeNewlines,
} from '../src/services/project/projects';
import { migrateCrlfText } from '../src/domain/newlines';

type StoredFile = {
  state: number[];
  baseline: string | null;
  disk: string | null;
  diskRevision: string | null;
  eol?: string;
  contentRevision?: string;
  baselineRevision?: { value: string | null; revision: string };
  [key: string]: unknown;
};
type StoredProject = { files: StoredFile[]; [key: string]: unknown };

const CRLF = 'alpha\r\nbeta\r\ngamma\r\n';
const LF = 'alpha\nbeta\ngamma\n';
const hash = (value: string | Uint8Array) => createHash('sha256').update(value).digest('hex');

let directory: string;
let root: string;
let store: MetadataStore;
let service: ProjectService;

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'loom-newline-'));
  root = join(directory, 'paper');
  await mkdir(root);
  await writeFile(join(root, 'main.tex'), CRLF);
  store = new MetadataStore(join(directory, 'data'));
  service = new ProjectService(store);
  const opened = await service.open(root);
  await service.command({ type: 'load', fileId: opened.files[0].id });
});
afterEach(async () => {
  store.close();
  await rm(directory, { recursive: true, force: true });
});

function loadedFile() {
  return service.snapshot().files[0];
}

async function commandEdit(fileId: string, mutate: (text: Y.Text) => void, text: string) {
  const file = service.snapshot().files.find((candidate) => candidate.id === fileId)!;
  const doc = new Y.Doc();
  Y.applyUpdate(doc, Uint8Array.from(file.update));
  mutate(doc.getText('source'));
  return service.command({
    type: 'sync',
    fileId,
    update: Array.from(Y.encodeStateAsUpdate(doc)),
    baseline: file.baseline,
    text,
  });
}

async function reopenStored(raw: StoredProject) {
  store.save(root, JSON.stringify(raw));
  store.close();
  store = new MetadataStore(join(directory, 'data'));
  service = new ProjectService(store);
  const opened = await service.open(root);
  await service.command({ type: 'load', fileId: opened.files[0].id });
  return opened;
}

describe('newline canonicalization', () => {
  it('normalizes, detects and encodes line endings', () => {
    expect(normalizeNewlines('a\r\nb\rc\nd')).toBe('a\nb\nc\nd');
    expect(detectLineEnding('a\r\nb')).toBe('\r\n');
    expect(detectLineEnding('a\r\nb\r\n')).toBe('\r\n');
    expect(detectLineEnding('a\nb')).toBe('\n');
    expect(detectLineEnding('a\r\nb\n')).toBe('\n');
    expect(detectLineEnding('a\rb')).toBe('\n');
    expect(detectLineEnding('a\r\nb\r')).toBe('\n');
    expect(encodeNewlines('a\nb', '\r\n')).toBe('a\r\nb');
    expect(encodeNewlines('a\r\nb', '\n')).toBe('a\nb');
  });

  it('migrates the same CRLF document on two replicas without duplicating it', () => {
    const initial = new Y.Doc();
    initial.getText('source').insert(0, CRLF);
    const update = Y.encodeStateAsUpdate(initial);
    const service = new Y.Doc();
    const renderer = new Y.Doc();
    Y.applyUpdate(service, update);
    Y.applyUpdate(renderer, update);

    expect(migrateCrlfText(service.getText('source'))).toBe(true);
    expect(migrateCrlfText(renderer.getText('source'))).toBe(true);
    Y.applyUpdate(service, Y.encodeStateAsUpdate(renderer));
    Y.applyUpdate(renderer, Y.encodeStateAsUpdate(service));
    expect(service.getText('source').toString()).toBe(LF);
    expect(renderer.getText('source').toString()).toBe(LF);
  });

  it('opens a CRLF file as canonical LF text in the snapshot and Yjs document', async () => {
    const file = loadedFile();
    expect(file).toMatchObject({
      text: LF,
      baseline: LF,
      disk: LF,
      conflict: false,
      saved: true,
    });
    const doc = new Y.Doc();
    Y.applyUpdate(doc, Uint8Array.from(file.update));
    expect(doc.getText('source').toString()).toBe(LF);
    expect(await readFile(join(root, 'main.tex'), 'utf8')).toBe(CRLF);
  });

  it('applies a sync insert at the correct Yjs offset and preserves CRLF on disk', async () => {
    const file = loadedFile();
    const expected = 'alpha\nbeta\nINSERTED\ngamma\n';
    const doc = new Y.Doc();
    Y.applyUpdate(doc, Uint8Array.from(file.update));
    doc.getText('source').insert(11, 'INSERTED\n');
    await service.command({
      type: 'sync',
      fileId: file.id,
      update: Array.from(Y.encodeStateAsUpdate(doc)),
      baseline: file.baseline,
      text: expected,
    });
    const saved = loadedFile();
    expect(saved).toMatchObject({
      text: expected,
      baseline: expected,
      disk: expected,
      conflict: false,
      saved: true,
    });
    const live = new Y.Doc();
    Y.applyUpdate(live, Uint8Array.from(saved.update));
    expect(live.getText('source').toString()).toBe(expected);
    const bytes = await readFile(join(root, 'main.tex'));
    expect(bytes.toString('utf8')).toBe('alpha\r\nbeta\r\nINSERTED\r\ngamma\r\n');
    expect(saved.diskRevision).toBe(hash(bytes));
  });

  it('preserves CRLF when an agent restore supplies canonical LF text', async () => {
    const file = loadedFile();
    const expected = await readFile(join(root, 'main.tex'));
    await service.agentRestore(
      service.snapshot().id,
      'main.tex',
      expected,
      Buffer.from(`${LF}MARKER\n`),
    );
    expect(await readFile(join(root, 'main.tex'), 'utf8')).toBe(
      'alpha\r\nbeta\r\ngamma\r\nMARKER\r\n',
    );
  });

  it('merges a second external CRLF write without a false conflict and keeps CRLF', async () => {
    const file = loadedFile();
    const local = 'alpha\nbeta\nlocal gamma\n';
    const doc = new Y.Doc();
    Y.applyUpdate(doc, Uint8Array.from(file.update));
    doc.getText('source').insert(11, 'local ');
    // The external edit only appends a line. The local edit only touches the
    // third line, so a normalized three-way merge has no overlap.
    await writeFile(join(root, 'main.tex'), 'alpha\r\nbeta\r\ngamma\r\nexternal\r\n');
    await service.command({
      type: 'sync',
      fileId: file.id,
      update: Array.from(Y.encodeStateAsUpdate(doc)),
      baseline: file.baseline,
      text: local,
    });
    const merged = 'alpha\nbeta\nlocal gamma\nexternal\n';
    const saved = loadedFile();
    expect(saved).toMatchObject({
      text: merged,
      baseline: merged,
      disk: merged,
      conflict: false,
      saved: true,
    });
    expect(await readFile(join(root, 'main.tex'), 'utf8')).toBe(
      'alpha\r\nbeta\r\nlocal gamma\r\nexternal\r\n',
    );
    // A later local edit keeps using the file's preferred CRLF encoding.
    await commandEdit(saved.id, (live) => live.insert(live.length, 'later\n'), `${merged}later\n`);
    expect(await readFile(join(root, 'main.tex'), 'utf8')).toBe(
      'alpha\r\nbeta\r\nlocal gamma\r\nexternal\r\nlater\r\n',
    );
  });

  it('migrates persisted CRLF Yjs state to LF when the project is opened', async () => {
    const legacy = new Y.Doc();
    legacy.getText('source').insert(0, CRLF);
    const raw = JSON.parse(store.load(root)!) as StoredProject;
    raw.files[0].state = Array.from(Y.encodeStateAsUpdate(legacy));
    raw.files[0].baseline = CRLF;
    raw.files[0].disk = CRLF;
    raw.files[0].diskRevision = hash(CRLF);
    raw.files[0].contentRevision = hash(CRLF);
    raw.files[0].baselineRevision = { value: CRLF, revision: hash(CRLF) };
    delete raw.files[0].eol;
    await reopenStored(raw);
    const file = loadedFile();
    expect(file).toMatchObject({ text: LF, baseline: LF, disk: LF, saved: true, conflict: false });
    const live = new Y.Doc();
    Y.applyUpdate(live, Uint8Array.from(file.update));
    expect(live.getText('source').toString()).toBe(LF);
    expect(await readFile(join(root, 'main.tex'), 'utf8')).toBe(CRLF);

    // The migrated state and normalized baseline are what get persisted.
    const repaired = JSON.parse(store.load(root)!) as StoredProject;
    const persisted = new Y.Doc();
    Y.applyUpdate(persisted, Uint8Array.from(repaired.files[0].state));
    expect(persisted.getText('source').toString()).toBe(LF);
    expect(repaired.files[0].baseline).toBe(LF);
  });

  it('normalizes a persisted CRLF baseline when the Yjs state is already LF', async () => {
    const current = new Y.Doc();
    current.getText('source').insert(0, LF);
    const raw = JSON.parse(store.load(root)!) as StoredProject;
    raw.files[0].state = Array.from(Y.encodeStateAsUpdate(current));
    raw.files[0].baseline = CRLF;
    raw.files[0].disk = CRLF;
    raw.files[0].diskRevision = hash(CRLF);
    raw.files[0].contentRevision = hash(LF);
    raw.files[0].baselineRevision = { value: CRLF, revision: hash(CRLF) };
    delete raw.files[0].eol;
    await reopenStored(raw);
    const file = loadedFile();
    expect(file).toMatchObject({ text: LF, baseline: LF, disk: LF, saved: true, conflict: false });

    // The old baseline/disk was the only evidence of CRLF, so saving keeps it.
    const expected = 'alpha\nbeta\ngamma\nextra\n';
    await commandEdit(file.id, (text) => text.insert(text.length, 'extra\n'), expected);
    expect(await readFile(join(root, 'main.tex'), 'utf8')).toBe(
      'alpha\r\nbeta\r\ngamma\r\nextra\r\n',
    );
  });

  it('normalizes CRLF introduced by a stale sync update before saving', async () => {
    const file = loadedFile();
    const doc = new Y.Doc();
    Y.applyUpdate(doc, Uint8Array.from(file.update));
    doc.getText('source').insert(11, 'LEGACY\r\n');
    const expected = 'alpha\nbeta\nLEGACY\ngamma\n';
    await service.command({
      type: 'sync',
      fileId: file.id,
      update: Array.from(Y.encodeStateAsUpdate(doc)),
      baseline: file.baseline,
      text: expected,
    });
    const saved = loadedFile();
    expect(saved).toMatchObject({
      text: expected,
      baseline: expected,
      disk: expected,
      conflict: false,
      saved: true,
    });
    const live = new Y.Doc();
    Y.applyUpdate(live, Uint8Array.from(saved.update));
    expect(live.getText('source').toString()).toBe(expected);
    const bytes = await readFile(join(root, 'main.tex'));
    expect(bytes.toString('utf8')).toBe('alpha\r\nbeta\r\nLEGACY\r\ngamma\r\n');
    expect(saved.diskRevision).toBe(hash(bytes));
  });

  it('saves an edited mixed-EOL file without a false conflict', async () => {
    await writeFile(join(root, 'mixed.tex'), 'one\r\ntwo\nthree');
    await service.command({ type: 'refresh' });
    const file = service.snapshot().files.find((entry) => entry.path === 'mixed.tex')!;
    await service.command({ type: 'load', fileId: file.id });
    const loaded = service.snapshot().files.find((entry) => entry.id === file.id)!;
    const expected = 'one\ntwo\nthreefour\n';
    await commandEdit(file.id, (text) => text.insert(text.length, 'four\n'), expected);
    const saved = service.snapshot().files.find((entry) => entry.id === file.id)!;
    expect(saved).toMatchObject({
      text: expected,
      baseline: expected,
      conflict: false,
      saved: true,
    });
    expect(await readFile(join(root, 'mixed.tex'), 'utf8')).toBe(expected);
  });

  it('keeps an LF file as LF and follows an EOL-only external rewrite', async () => {
    await writeFile(join(root, 'plain.tex'), 'one\ntwo\n');
    await service.command({ type: 'refresh' });
    const plain = service.snapshot().files.find((file) => file.path === 'plain.tex')!;
    await service.command({ type: 'load', fileId: plain.id });
    const loaded = service.snapshot().files.find((file) => file.id === plain.id)!;
    expect(loaded.text).toBe('one\ntwo\n');
    await commandEdit(plain.id, (text) => text.insert(text.length, 'three\n'), 'one\ntwo\nthree\n');
    expect(await readFile(join(root, 'plain.tex'), 'utf8')).toBe('one\ntwo\nthree\n');

    // An external rewrite that only changes line endings is not a conflict.
    await writeFile(join(root, 'main.tex'), LF);
    await service.command({ type: 'refresh' });
    const main = service.snapshot().files.find((file) => file.path === 'main.tex')!;
    await service.command({ type: 'load', fileId: main.id });
    const unchanged = service.snapshot().files.find((file) => file.id === main.id)!;
    expect(unchanged).toMatchObject({ text: LF, disk: LF, conflict: false, saved: true });
    const merged = 'alpha\nbeta\ngamma\nfour\n';
    await commandEdit(unchanged.id, (text) => text.insert(text.length, 'four\n'), merged);
    expect(await readFile(join(root, 'main.tex'), 'utf8')).toBe(merged);
  });
});
