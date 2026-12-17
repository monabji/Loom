import { afterEach, expect, it, vi } from 'vitest';
import { createRoot } from 'solid-js';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createProjectWorkspace } from '../src/renderer/editor/documents';
import { MetadataStore } from '../src/services/project/store';
import { ProjectService } from '../src/services/project/projects';
import type { ProjectCommand, ProjectResult } from '../src/contracts/project';
vi.mock('solid-js', () => vi.importActual<typeof import('solid-js')>('solid-js/dist/solid.js'));
// Recovery timing is simulated; the document binding, service, SQLite and filesystem are real.
vi.mock('y-indexeddb', () => ({
  IndexeddbPersistence: class {
    whenSynced = Promise.resolve();
    destroy = async () => {};
    clearData = async () => {};
  },
}));
let cleanup: (() => void) | undefined;
afterEach(() => {
  cleanup?.();
  vi.unstubAllGlobals();
});
it.each(['none', 'overlap', 'compatible'])(
  'overlapping saves retain typing and distinguish real external edits (%s)',
  async (external) => {
    const directory = await mkdtemp(join(tmpdir(), 'loom-saving-'));
    const root = join(directory, 'paper');
    await mkdir(root);
    await writeFile(join(root, 'main.tex'), 'Original sentence.');
    const store = new MetadataStore(join(directory, 'data'));
    const service = new ProjectService(store);
    const opened = await service.open(root);
    let arm = false;
    let release!: () => void;
    let sent!: () => void;
    const captured = new Promise<void>((resolve) => {
      sent = resolve;
    });
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const bridge = async (command: ProjectCommand): Promise<ProjectResult> => {
      const value = await service.run(() => service.command(command));
      if (arm && command.type === 'sync') {
        arm = false;
        sent();
        await gate;
      }
      return { ok: true, value };
    };
    vi.stubGlobal('window', {
      loom: {
        project: bridge,
        chooseProject: async () => ({ ok: true, value: opened }),
        onServiceEvent: () => () => {},
        onCloseRequest: () => () => {},
      },
    });
    const workspace = createRoot((dispose) => {
      cleanup = dispose;
      return createProjectWorkspace(() => {});
    });
    try {
      await workspace.choose('open');
      const id = opened.files[0].id;
      await vi.waitFor(() => expect(workspace.live(id)?.initialized).toBe(true));
      await workspace.flush(id);
      const text = workspace.live(id)!.doc.getText('source');
      arm = true;
      text.insert(text.length, ' First edit.');
      const first = workspace.flush(id);
      await captured;
      text.insert(text.length, ' More typing.');
      if (external === 'overlap') {
        text.delete(0, text.length);
        text.insert(0, 'Human replacement.');
        await writeFile(join(root, 'main.tex'), 'A different external replacement.');
      }
      if (external === 'compatible')
        await writeFile(join(root, 'main.tex'), 'External sentence. First edit.');
      const second = workspace.flush(id);
      release();
      await Promise.all([first, second]);
      await workspace.flush(id);
      if (external === 'overlap') {
        expect(workspace.file()?.conflict).toBe(true);
        expect(text.toString()).toBe('Human replacement.');
        expect(await readFile(join(root, 'main.tex'), 'utf8')).toBe(
          'A different external replacement.',
        );
        return;
      }
      expect(workspace.file()?.conflict).toBe(false);
      expect(workspace.live(id)?.dirty).toBe(false);
      const expected =
        external === 'compatible'
          ? 'External sentence. First edit. More typing.'
          : 'Original sentence. First edit. More typing.';
      expect(text.toString()).toBe(expected);
      expect(await readFile(join(root, 'main.tex'), 'utf8')).toBe(expected);
    } finally {
      release();
      cleanup?.();
      cleanup = undefined;
      store.close();
      await rm(directory, { recursive: true, force: true });
    }
  },
);

it('makes “use disk version” authoritative for the live document and recovery store', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'loom-resolve-'));
  const root = join(directory, 'paper');
  await mkdir(root);
  await writeFile(join(root, 'main.tex'), 'Original sentence.');
  const store = new MetadataStore(join(directory, 'data'));
  const service = new ProjectService(store);
  const opened = await service.open(root);
  const bridge = async (command: ProjectCommand): Promise<ProjectResult> => ({
    ok: true,
    value: await service.run(() => service.command(command)),
  });
  vi.stubGlobal('window', {
    loom: {
      project: bridge,
      chooseProject: async () => ({ ok: true, value: opened }),
      onServiceEvent: () => () => {},
      onProjectChanged: () => () => {},
      onCloseRequest: () => () => {},
    },
  });
  const workspace = createRoot((dispose) => {
    cleanup = dispose;
    return createProjectWorkspace(() => {});
  });
  try {
    await workspace.choose('open');
    const id = opened.files[0].id;
    await vi.waitFor(() => expect(workspace.live(id)?.initialized).toBe(true));
    const text = workspace.live(id)!.doc.getText('source');
    text.delete(0, text.length);
    text.insert(0, 'Local sentence.');
    await writeFile(join(root, 'main.tex'), 'External sentence.');
    await workspace.command({ type: 'refresh' });
    const conflict = workspace.file()!;
    expect(conflict.conflict).toBe(true);
    const resolved = await workspace.command({
      type: 'resolve',
      fileId: id,
      choice: 'disk',
      disk: conflict.disk,
      diskRevision: conflict.diskRevision,
    });
    expect(resolved?.ok).toBe(true);
    await workspace.reload(id);
    await workspace.flush(id);
    expect(workspace.file()?.conflict).toBe(false);
    expect(workspace.live(id)?.dirty).toBe(false);
    expect(workspace.live(id)!.doc.getText('source').toString()).toBe('External sentence.');
    expect(await readFile(join(root, 'main.tex'), 'utf8')).toBe('External sentence.');
  } finally {
    cleanup?.();
    cleanup = undefined;
    store.close();
    await rm(directory, { recursive: true, force: true });
  }
});

it('does not dispatch a canceled research query after a queued document operation', async () => {
  let release!: () => void, entered!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve)),
    started = new Promise<void>((resolve) => (entered = resolve));
  const research = vi.fn();
  vi.stubGlobal('window', {
    loom: {
      project: async () => {
        entered();
        await gate;
        return { ok: true, value: null };
      },
      research,
      onServiceEvent: () => () => {},
      onCloseRequest: () => () => {},
    },
  });
  const workspace = createRoot((dispose) => {
    cleanup = dispose;
    return createProjectWorkspace(() => {});
  });
  const queued = workspace.command({ type: 'current' });
  await started;
  let current = true;
  const pending = workspace.research(
    {
      type: 'search',
      projectId: 'paper',
      requestId: 'canceled',
      provider: 'arxiv',
      query: 'private claim',
    },
    () => current,
  );
  current = false;
  release();
  await queued;
  await pending;
  expect(research).not.toHaveBeenCalled();
});
it('offers a folder picker after opening fails and keeps it through background refresh', async () => {
  const openChoice = vi.fn();
  vi.stubGlobal('window', {
    loom: {
      chooseProject: async () => ({ ok: false, error: { message: 'Folder unavailable' } }),
      project: async () => ({ ok: true, value: null }),
      onServiceEvent: () => () => {},
      onCloseRequest: () => () => {},
    },
  });
  const workspace = createRoot((dispose) => {
    cleanup = dispose;
    return createProjectWorkspace(() => {}, { openChoice });
  });
  await workspace.choose('open');
  await workspace.command({ type: 'current' });
  expect(workspace.error()).toBe('Folder unavailable');
  expect(workspace.recovery()?.label).toBe('Choose another folder');
  workspace.recovery()?.run();
  expect(openChoice).toHaveBeenCalledWith('open');
});
