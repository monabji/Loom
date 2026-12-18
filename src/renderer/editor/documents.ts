import type { ResearchCommand } from '../../contracts/research';
import { createSignal, onCleanup, onMount } from 'solid-js';
import * as Y from 'yjs';
import { IndexeddbPersistence } from 'y-indexeddb';
import type {
  ProjectChoice,
  ProjectCommand,
  ProjectResult,
  ProjectSnapshot,
} from '../../contracts/project';
import { layoutSchema, type Layout } from '../workspace/layout';
import { createProjectSearch } from './projectSearch';
import { hasLoneCarriageReturn, migrateCrlfText, normalizeNewlines } from '../../domain/newlines';
/** Wait for every queued Yjs update transaction to commit before closing the window. */
function flushRecovery(persistence: IndexeddbPersistence): Promise<boolean> {
  const db = persistence.db;
  if (!db) return Promise.resolve(true);
  return new Promise((resolve) => {
    let done = false;
    let timer: ReturnType<typeof setTimeout>;
    const finish = (ok: boolean) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(ok);
    };
    timer = setTimeout(() => finish(false), 1000);
    try {
      // IndexedDB serializes read-write transactions over the same store.
      // This transaction commits only after all earlier update transactions.
      const transaction = db.transaction('updates', 'readwrite');
      transaction.oncomplete = () => finish(true);
      transaction.onerror = () => finish(false);
      transaction.onabort = () => finish(false);
      transaction.objectStore('updates').count();
    } catch {
      finish(false);
    }
  });
}
export type Caret = { anchor: number; head: number; scroll: number };
export type LiveDocument = {
  doc: Y.Doc;
  persistence: IndexeddbPersistence;
  ready: Promise<void>;
  undo: Y.UndoManager;
  baseline: string | null;
  dirty: boolean;
  initialized: boolean;
};
export function createProjectWorkspace(
  report: (message: string) => void,
  options: { libraryFirst?: boolean; openChoice?: (choice: ProjectChoice) => void } = {},
) {
  const [project, setProject] = createSignal<ProjectSnapshot | null>(null),
    [active, setActive] = createSignal(''),
    [tabs, setTabs] = createSignal<string[]>([]),
    [pending, setPending] = createSignal(false),
    [error, setMessage] = createSignal(''),
    [recovery, setRecovery] = createSignal<{
      label: string;
      run: () => void;
      operation?: ProjectCommand['type'];
    } | null>(null),
    [storageError, setStorageError] = createSignal(''),
    [version, setVersion] = createSignal(0),
    [editVersion, setEditVersion] = createSignal(0),
    [font, setFont] = createSignal(14),
    [wrap, setWrap] = createSignal(true),
    [storedLayout, setStoredLayout] = createSignal<Layout | null>(null);
  function setError(message: string, action: ReturnType<typeof recovery> = null) {
    setRecovery(action);
    setMessage(message);
  }
  function choiceError(message: string, choice: ProjectChoice | { projectId: string }) {
    const retry = typeof choice === 'string' && choice !== 'main-folder' ? choice : 'open';
    setError(message, {
      label:
        retry === 'open'
          ? 'Choose another folder'
          : retry === 'import-zip'
            ? 'Choose another ZIP'
            : 'Try again',
      run: () => void (options.openChoice ?? choose)(retry),
    });
  }
  const docs = new Map<string, LiveDocument>(),
    timers = new Map<string, ReturnType<typeof setTimeout>>(),
    carets = new Map<string, Caret>();
  let dirtyCount = 0;
  const [dirtyVersion, setDirtyVersion] = createSignal(0);
  function setDocumentDirty(document: LiveDocument, dirty: boolean) {
    if (document.dirty === dirty) return;
    document.dirty = dirty;
    dirtyCount += dirty ? 1 : -1;
    setDirtyVersion((value) => value + 1);
  }
  let disposed = false,
    preferencesTimer: ReturnType<typeof setTimeout> | undefined,
    queue: Promise<unknown> = Promise.resolve(),
    loading = new Set<string>();
  const file = () => project()?.files.find((f) => f.id === active()),
    live = (id: string) => docs.get(id);
  function accept(snapshot: ProjectSnapshot | null, ack?: { id: string; text: string }) {
    if (project()?.id !== snapshot?.id) {
      clearTimeout(preferencesTimer);
      for (const t of timers.values()) clearTimeout(t);
      timers.clear();
      for (const d of docs.values()) {
        void d.persistence.destroy();
        d.doc.destroy();
      }
      docs.clear();
      loading.clear();
      carets.clear();
      dirtyCount = 0;
      setDirtyVersion((value) => value + 1);
      setActive('');
      setTabs([]);
      setFont(14);
      setWrap(true);
      setStoredLayout(null);
      if (!snapshot) {
        setProject(null);
        setVersion((v) => v + 1);
        return;
      }
      try {
        const p = JSON.parse(snapshot.preferences ?? '{}');
        if (typeof p.font === 'number' && p.font >= 11 && p.font <= 24) setFont(p.font);
        if (typeof p.wrap === 'boolean') setWrap(p.wrap);
        if (Array.isArray(p.tabs))
          setTabs(
            p.tabs.filter(
              (id: unknown) => typeof id === 'string' && snapshot.files.some((f) => f.id === id),
            ),
          );
        if (typeof p.active === 'string') setActive(p.active);
        const layout = layoutSchema.safeParse(p.layout);
        if (layout.success) setStoredLayout(layout.data);
        if (p.carets && typeof p.carets === 'object')
          for (const [id, c] of Object.entries(p.carets)) {
            const v = c as Caret;
            if (
              Number.isSafeInteger(v.anchor) &&
              Number.isSafeInteger(v.head) &&
              v.anchor >= 0 &&
              v.head >= 0 &&
              Number.isFinite(v.scroll)
            )
              carets.set(id, v);
          }
      } catch {
        /* Defaults preserve usability. */
      }
    }
    if (!snapshot) return;
    for (const f of snapshot.files) {
      const d = docs.get(f.id);
      if (!d || !d.initialized || !f.loaded) continue;
      // An acknowledged own write advances the bridge even if typing continued.
      // Keep newer text dirty; do not apply the older document over it.
      if (ack?.id === f.id && !f.conflict && d.doc.getText('source').toString() === ack.text)
        setDocumentDirty(d, false);
      if (ack?.id === f.id && !f.conflict && f.baseline === ack.text) {
        d.baseline = f.baseline;
        setDocumentDirty(d, d.doc.getText('source').toString() !== ack.text);
        d.doc.transact(() => d.doc.getMap('bridge').set('baseline', f.baseline), 'service');
      }
      if (!d.dirty) {
        Y.applyUpdate(d.doc, Uint8Array.from(f.update), 'service');
        d.baseline = f.baseline;
        d.doc.transact(() => d.doc.getMap('bridge').set('baseline', f.baseline), 'service');
      }
    }
    setProject(snapshot);
    setVersion((v) => v + 1);
    if (!snapshot.files.some((f) => f.id === active() && !f.deleted)) {
      const first =
        snapshot.files.find((f) => f.id === snapshot.rootId && !f.deleted) ??
        snapshot.files.find((f) => !f.deleted && f.text !== null);
      if (first) void select(first.id);
    } else if (!docs.has(active()) && !loading.has(active())) void select(active());
    else if (active() && docs.has(active()) && !snapshot.files.some((file) => file.loaded))
      // Reopening the same project resets the service's loaded document. Ask
      // for it explicitly so external updates keep flowing into the live tab.
      void request({ type: 'load', fileId: active() });
  }
  function request(
    input: ProjectCommand | (() => ProjectCommand | undefined),
  ): Promise<ProjectResult | undefined> {
    const run = async () => {
      if (disposed) return;
      if (!window.loom) {
        setError('Open the Electron app to work with project files.');
        return;
      }
      const c = typeof input === 'function' ? input() : input;
      if (!c) return;
      const ack = c.type === 'sync' ? { id: c.fileId, text: c.text } : undefined;
      const result = await window.loom.project(c);
      if (disposed) return;
      if (result.ok) {
        if (!recovery() || recovery()?.operation === c.type) setError('');
        if (result.value || (c.type === 'delete-project' && project()?.id === c.projectId))
          accept(result.value, ack);
      } else {
        const path = 'fileId' in c && project()?.files.find((f) => f.id === c.fileId)?.path;
        const message = path ? path + ' — ' + result.error.message : result.error.message;
        setError(
          message,
          c.type === 'sync'
            ? { operation: c.type, label: 'Retry save', run: () => void flush(c.fileId) }
            : c.type === 'load'
              ? { operation: c.type, label: 'Reopen file', run: () => void select(c.fileId) }
              : c.type === 'refresh'
                ? { operation: c.type, label: 'Refresh files', run: () => void command(c) }
                : null,
        );
      }
      return result;
    };
    const next = queue.then(run);
    queue = next.catch(() => {});
    return next;
  }
  async function flush(id = active()) {
    const d = docs.get(id);
    if (!d) return;
    clearTimeout(timers.get(id));
    timers.delete(id);
    await d.ready;
    if (!d.initialized)
      return {
        ok: false as const,
        error: {
          code: 'RECOVERY_UNAVAILABLE',
          message: 'Recovery storage is unavailable. Reopen Loom to retry.',
          retryable: true,
        },
      };
    return request(() => {
      if (docs.get(id) !== d) return;
      // Capture after earlier saves are acknowledged, not when entering the queue.
      return {
        type: 'sync',
        fileId: id,
        baseline: d.baseline,
        text: d.doc.getText('source').toString(),
        update: Array.from(Y.encodeStateAsUpdate(d.doc)),
      };
    });
  }
  async function flushPending() {
    for (const [id, d] of docs)
      if (d.dirty) {
        const result = await flush(id);
        if (result && !result.ok) return false;
      }
    return true;
  }
  async function command(c: ProjectCommand) {
    if (c.type !== 'sync' && c.type !== 'current' && !(await flushPending())) return;
    return request(c);
  }
  function persistPreferences() {
    if (!project()) return Promise.resolve(undefined);
    const ids = new Set(
      (project()?.files ?? []).filter((file) => !file.deleted).map((file) => file.id),
    );
    const payload: Record<string, unknown> = {
      active: active(),
      tabs: tabs()
        .filter((id) => ids.has(id))
        .slice(-50),
      font: font(),
      wrap: wrap(),
      layout: storedLayout(),
      carets: Object.fromEntries([...carets].filter(([id]) => ids.has(id)).slice(-50)),
    };
    let value = JSON.stringify(payload);
    // Preferences are cosmetic. Prune recovery state deterministically rather
    // than exceeding the contract and locking project switching.
    if (value.length > 19_000) {
      payload.carets = {};
      value = JSON.stringify(payload);
    }
    if (value.length > 19_000) {
      payload.tabs = [];
      value = JSON.stringify(payload);
    }
    return request({ type: 'preferences', value });
  }
  function preferences() {
    clearTimeout(preferencesTimer);
    preferencesTimer = setTimeout(() => void persistPreferences(), 300);
  }
  async function closeTab(id: string): Promise<boolean> {
    if (!tabs().includes(id)) return true;
    const live = docs.get(id);
    if (live?.dirty) {
      const result = await flush(id);
      if (result && !result.ok) return false;
    }
    const index = tabs().indexOf(id);
    const remaining = tabs().filter((tab) => tab !== id);
    setTabs(remaining);
    if (docs.get(id)) {
      const closed = docs.get(id)!;
      docs.delete(id);
      carets.delete(id);
      timers.delete(id);
      setDocumentDirty(closed, false);
      void closed.persistence.destroy();
      closed.doc.destroy();
    }
    if (active() === id) {
      const next = remaining[Math.min(index, remaining.length - 1)];
      if (next) await select(next);
      else setActive('');
    }
    preferences();
    return true;
  }
  /** Discard local recovery for a file and reload the authoritative service copy. */
  async function reload(id: string): Promise<void> {
    const live = docs.get(id);
    if (!live) return select(id);
    clearTimeout(timers.get(id));
    timers.delete(id);
    docs.delete(id);
    setDocumentDirty(live, false);
    await live.persistence.clearData();
    live.doc.destroy();
    await select(id);
  }
  async function select(id: string) {
    const f = project()?.files.find((f) => f.id === id);
    if (!f || f.deleted) return;
    const existing = docs.has(id);
    setActive(id);
    setTabs((old) => (old.includes(id) ? old : [...old, id]));
    if (f.text !== null && !docs.has(id) && !loading.has(id)) {
      loading.add(id);
      const projectId = project()!.id;
      let loaded = f;
      if (!loaded.loaded) {
        const result = await request({ type: 'load', fileId: id });
        if (!result?.ok || !result.value) {
          loading.delete(id);
          return;
        }
        loaded = result.value.files.find((f) => f.id === id)!;
      }
      if (project()?.id !== projectId || disposed) return;
      const doc = new Y.Doc(),
        persistence = new IndexeddbPersistence(`loom:${projectId}:${id}`, doc),
        undo = new Y.UndoManager(doc.getText('source'));
      const d: LiveDocument = {
        doc,
        persistence,
        undo,
        ready: Promise.resolve(),
        baseline: loaded.baseline,
        dirty: false,
        initialized: false,
      };
      docs.set(id, d);
      loading.delete(id);
      let recoveryTimeout: ReturnType<typeof setTimeout>;
      const recovered = Promise.race([
        persistence.whenSynced,
        new Promise<never>((_resolve, reject) => {
          recoveryTimeout = setTimeout(() => reject(new Error('Recovery timeout')), 5000);
        }),
      ]);
      d.ready = recovered
        .then(() => {
          clearTimeout(recoveryTimeout);
          if (disposed || docs.get(id) !== d) return;
          const recovered = doc.getMap('bridge').get('baseline');
          const source = doc.getText('source');
          const rawRecoveredText = source.toString();
          const loneCr =
            hasLoneCarriageReturn(rawRecoveredText) ||
            (typeof recovered === 'string' && hasLoneCarriageReturn(recovered));
          // Old recovery databases can still hold CRLF in Y.Text. Delete only
          // the CR characters of CRLF pairs; the service may have migrated a
          // copy sharing these item IDs, and identical deletions converge.
          migrateCrlfText(source);
          const recoveredText = source.toString();
          const recoveredBaseline =
            typeof recovered === 'string' && !loneCr ? normalizeNewlines(recovered) : recovered;
          if (recoveredText !== rawRecoveredText || recoveredBaseline !== recovered) {
            doc.transact(() => {
              if (typeof recoveredBaseline === 'string')
                doc.getMap('bridge').set('baseline', recoveredBaseline);
            }, 'migration');
          }
          if (
            (typeof recoveredBaseline === 'string' || recoveredBaseline === null) &&
            recoveredText !== recoveredBaseline
          ) {
            d.baseline = recoveredBaseline;
            setDocumentDirty(d, true);
          } else {
            if (loaded.update.length) Y.applyUpdate(doc, Uint8Array.from(loaded.update), 'service');
            d.baseline = loaded.baseline;
            doc.transact(() => doc.getMap('bridge').set('baseline', loaded.baseline), 'service');
          }
          d.initialized = true;
          doc.on('update', (_update: Uint8Array, origin: unknown) => {
            if (origin === 'service') {
              setVersion((v) => v + 1);
              return;
            }
            setDocumentDirty(d, true);
            setEditVersion((v) => v + 1);
            setVersion((v) => v + 1);
            clearTimeout(timers.get(id));
            timers.set(
              id,
              setTimeout(() => void flush(id), 350),
            );
          });
          if (persistence.db)
            persistence.db.onerror = () =>
              setStorageError('Local recovery storage failed. Save to disk before closing.');
          setVersion((v) => v + 1);
          void flush(id);
        })
        .catch(() => {
          setStorageError(
            'Local recovery storage is unavailable. Reopen Loom to retry; project files are retained.',
          );
        });
      setVersion((v) => v + 1);
    }
    if (existing) await command({ type: 'load', fileId: id });
    preferences();
  }
  async function newFile(directory?: string) {
    const current = project();
    if (!current || pending()) return;
    if (!window.loom) {
      setError('File dialogs require the Electron desktop app.');
      return;
    }
    setError('');
    setPending(true);
    try {
      if (!(await flushPending())) return;
      await queue;
      const known = new Set(current.files.map((f) => f.id));
      const result = await window.loom.chooseFile({
        projectId: current.id,
        ...(directory ? { directory } : {}),
      });
      if (!result.ok) {
        setError(result.error.message, {
          label: 'Try creating file again',
          run: () => void newFile(directory),
        });
        return;
      }
      if (!result.value) return;
      setError('');
      accept(result.value);
      const created = result.value.files.find((f) => !known.has(f.id) && !f.deleted);
      if (created) {
        await select(created.id);
        report(`Created ${created.path}.`);
        return created.id;
      }
    } finally {
      setPending(false);
    }
  }
  async function choose(choice: ProjectChoice | { projectId: string }) {
    if (pending()) return;
    if (!window.loom) {
      setError('Project folders require the Electron desktop app.');
      return;
    }
    setPending(true);
    try {
      if (!(await flushPending())) return;
      clearTimeout(preferencesTimer);
      const preferencesResult = await persistPreferences();
      if (project() && preferencesResult && !preferencesResult.ok)
        report('Workspace state could not be saved; the project opens anyway.');
      await queue;
      const result =
        typeof choice === 'string'
          ? await window.loom.chooseProject(choice)
          : await window.loom.project({ type: 'reopen', projectId: choice.projectId });
      if (result.ok) {
        if (result.value) {
          accept(result.value);
          setError('');
          report(`Opened ${result.value.name}.`);
          return result.value;
        }
      } else choiceError(result.error.message, choice);
    } finally {
      setPending(false);
    }
  }
  const saved = () => {
    version();
    const f = file(),
      d = docs.get(active());
    return !!f?.saved && (!d || !d.dirty);
  };
  const anyDirty = () => {
    dirtyVersion();
    return dirtyCount > 0;
  };
  async function locate(id: string, offset: number, length = 0) {
    const projectId = project()?.id;
    await select(id);
    await docs.get(id)?.ready;
    if (project()?.id !== projectId || active() !== id) return;
    requestAnimationFrame(() => {
      if (project()?.id !== projectId || active() !== id) return;
      document
        .querySelector('.cm-editor')
        ?.dispatchEvent(new CustomEvent('loom:locate', { detail: { offset, length } }));
    });
  }
  const search = createProjectSearch({ project, command, locate });
  onMount(() => {
    if (!options.libraryFirst) void request({ type: 'current' });
    let refreshing = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const unsavedDocuments = () => [...docs.values()].some((d) => d.dirty);
    const hidden = () => typeof document !== 'undefined' && document.visibilityState === 'hidden';
    const schedule = (delay: number) => {
      if (disposed) return;
      clearTimeout(timer);
      timer = setTimeout(() => void pump(), delay);
    };
    const pump = async () => {
      if (disposed) return;
      try {
        if (!refreshing && project() && !pending()) {
          refreshing = true;
          try {
            if (await flushPending())
              await request({
                type: 'refresh',
                knownRevision: project()?.workspaceRevision,
              });
          } finally {
            refreshing = false;
          }
        }
      } finally {
        // Poll quickly only while a save or external merge is in flight. An
        // idle paper is refreshed on focus and on a slow background cadence.
        // The service watcher pushes real changes immediately; this is only a
        // fallback for filesystems where recursive watching is unavailable.
        schedule(hidden() ? 60_000 : unsavedDocuments() ? 1_000 : 10_000);
      }
    };
    const refreshNow = () => {
      if (hidden()) return;
      clearTimeout(timer);
      void pump();
    };
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function')
      window.addEventListener('focus', refreshNow);
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function')
      document.addEventListener('visibilitychange', refreshNow);
    schedule(1_000);
    const unsubscribe = window.loom?.onServiceEvent((event) => {
      if (event.status.state === 'ready' && project())
        void (async () => {
          setError('Reconnecting project and recovery state…');
          await request({ type: 'current' });
          for (const id of docs.keys()) await flush(id);
        })();
    });
    const unwatch = window.loom?.onProjectChanged?.((event) => {
      if (event.projectId !== project()?.id) return;
      clearTimeout(timer);
      const localSavePending = unsavedDocuments();
      void pump().then(() => {
        // External files should refresh an open project search. A save caused by
        // this editor should not re-query the whole project on every keystroke.
        if (!localSavePending && search.query().trim() && !search.composing()) void search.run();
      });
    });
    let closing = false;
    const close = window.loom?.onCloseRequest(() => {
      if (closing) return;
      closing = true;
      void (async () => {
        try {
          for (const [id, document] of docs) {
            if (!document.dirty) continue;
            const result = await flush(id);
            if (result && !result.ok) return;
          }
          clearTimeout(preferencesTimer);
          const preferencesResult = await persistPreferences();
          // Keep the app open so the user can retry cosmetic state persistence;
          // manuscript text has already been flushed above.
          if (project() && !preferencesResult?.ok) return;
          await queue;
          if ([...docs.values()].some((d) => d.dirty)) {
            setError('Still saving. Wait for the disk acknowledgment and close again.');
            return;
          }
          // A stale IndexedDB snapshot must not be newer than the disk copy on
          // the next launch. Every document was just flushed to the service;
          // wait for its queued recovery writes to commit before closing. If a
          // recovery database cannot be confirmed, discard it so disk wins.
          const recoveries = await Promise.all(
            [...docs.values()].map(async (document) => ({
              document,
              durable: await flushRecovery(document.persistence),
            })),
          );
          for (const { document, durable } of recoveries)
            if (!durable) await document.persistence.clearData().catch(() => undefined);
          await window.loom?.completeClose();
        } finally {
          closing = false;
        }
      })();
    });
    onCleanup(() => {
      clearTimeout(timer);
      if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function')
        window.removeEventListener('focus', refreshNow);
      if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function')
        document.removeEventListener('visibilitychange', refreshNow);
      unsubscribe?.();
      unwatch?.();
      close?.();
    });
  });
  onCleanup(() => {
    disposed = true;
    clearTimeout(preferencesTimer);
    for (const t of timers.values()) clearTimeout(t);
    for (const d of docs.values()) {
      void d.persistence.destroy();
      d.doc.destroy();
    }
  });
  return {
    project,
    active,
    tabs,
    closeTab,
    reload,
    isDirty: (id: string) => {
      dirtyVersion();
      return !!docs.get(id)?.dirty;
    },
    anyDirty,
    file,
    live,
    version,
    editVersion,
    pending,
    error: () => storageError() || error(),
    recovery: () => (storageError() ? null : recovery()),
    loading: () => {
      version();
      return !!file() && file()?.text !== null && !docs.get(active())?.initialized;
    },
    saved,
    font,
    wrap,
    storedLayout,
    setStoredLayout: (v: Layout) => {
      setStoredLayout(v);
      preferences();
    },
    setFont: (v: number) => {
      setFont(v);
      preferences();
    },
    setWrap: (v: boolean) => {
      setWrap(v);
      preferences();
    },
    caret: (id: string) => carets.get(id),
    saveCaret: (id: string, c: Caret) => {
      carets.set(id, c);
      preferences();
    },
    locate,
    select,
    command,
    flush,
    choose,
    newFile,
    flushPending,
    saveSession: async () => {
      if (pending() || !(await flushPending())) return false;
      clearTimeout(preferencesTimer);
      const result = await persistPreferences();
      await queue;
      if (project() && result && !result.ok)
        report('Workspace state could not be saved; your paper is still safe.');
      // Preferences are cosmetic and must never block navigation or closing.
      return true;
    },
    research: async (command: ResearchCommand, isCurrent: () => boolean = () => true) => {
      if (!(await flushPending()) || !window.loom) return;
      await queue;
      if (!isCurrent()) return;
      const result = await window.loom.research(command);
      if (result.ok && result.value.snapshot && project()?.id === result.value.snapshot.id)
        accept(result.value.snapshot);
      return result;
    },
    search,
  };
}
export type ProjectWorkspace = ReturnType<typeof createProjectWorkspace>;
