import { createEffect, createSignal, For, on, Show } from 'solid-js';
import type {
  HistoryCheckpoint,
  HistoryCommand,
  HistoryDiff,
  HistoryFile,
} from '../../contracts/history';
import { GitDiff } from '../git/GitDiff';
import { EmptyState, Modal } from '../ui/primitives';
import { Icon } from '../ui/Icon';
import './history.css';

function kindLabel(kind: HistoryCheckpoint['kind']): string {
  if (kind === 'initial') return 'Initial';
  if (kind === 'manual') return 'Manual';
  if (kind === 'autosave') return 'Autosave';
  if (kind === 'build') return 'Before build';
  if (kind === 'agent') return 'Agent changes';
  if (kind === 'restore') return 'Restore';
  return 'External change';
}

function dateLabel(value: number): string {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}

function sizeLabel(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function HistoryDialog(props: {
  open: boolean;
  projectId: () => string | undefined;
  onClose: () => void;
  beforeRestore: () => Promise<boolean>;
  onRestored: () => Promise<void>;
  report: (message: string) => void;
}) {
  const [checkpoints, setCheckpoints] = createSignal<HistoryCheckpoint[]>([]);
  const [query, setQuery] = createSignal('');
  const matches = () =>
    checkpoints().filter((item) =>
      [item.label, kindLabel(item.kind), dateLabel(item.createdAt)]
        .join(' ')
        .toLowerCase()
        .includes(query().trim().toLowerCase()),
    );
  const [selected, setSelected] = createSignal<HistoryCheckpoint | null>(null);
  const [files, setFiles] = createSignal<HistoryFile[]>([]);
  const [selectedPath, setSelectedPath] = createSignal('');
  const [diff, setDiff] = createSignal<HistoryDiff | null>(null);
  const [label, setLabel] = createSignal('');
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal('');
  const [confirming, setConfirming] = createSignal(false);

  const call = async (command: HistoryCommand) => {
    if (!window.loom) {
      setError('Version history requires the desktop app.');
      return undefined;
    }
    setBusy(true);
    try {
      const result = await window.loom.history(command);
      if (!result.ok) {
        setError(result.error.message);
        return undefined;
      }
      setError('');
      return result.value;
    } catch {
      setError('Version history is unavailable. Retry.');
      return undefined;
    } finally {
      setBusy(false);
    }
  };

  const loadList = async (selectId?: string) => {
    const projectId = props.projectId();
    if (!projectId) return;
    const value = await call({ type: 'list', projectId });
    if (!value || value.kind !== 'list') return;
    setCheckpoints(value.checkpoints);
    const next =
      value.checkpoints.find((checkpoint) => checkpoint.id === selectId) ??
      value.checkpoints.find((checkpoint) => checkpoint.id === selected()?.id) ??
      value.checkpoints[0];
    if (next) await selectCheckpoint(next);
    else {
      setSelected(null);
      setFiles([]);
      setDiff(null);
    }
  };

  const loadDiff = async (path: string) => {
    const projectId = props.projectId();
    const checkpoint = selected();
    if (!projectId || !checkpoint) return;
    setSelectedPath(path);
    setDiff(null);
    const value = await call({
      type: 'diff',
      projectId,
      checkpointId: checkpoint.id,
      path,
    });
    if (value?.kind === 'diff') setDiff(value.diff);
  };

  const selectCheckpoint = async (checkpoint: HistoryCheckpoint) => {
    setSelected(checkpoint);
    setConfirming(false);
    const projectId = props.projectId();
    if (!projectId) return;
    const value = await call({
      type: 'files',
      projectId,
      checkpointId: checkpoint.id,
    });
    if (!value || value.kind !== 'files') return;
    setFiles(value.files);
    const first = value.files[0];
    if (first) await loadDiff(first.path);
    else {
      setSelectedPath('');
      setDiff(null);
    }
  };

  const create = async () => {
    const projectId = props.projectId();
    if (!projectId) return;
    const value = await call({
      type: 'create',
      projectId,
      label: label().trim() || undefined,
    });
    if (!value || value.kind !== 'created') return;
    setLabel('');
    if (!value.checkpoint) {
      props.report('No changes since the latest checkpoint.');
      return;
    }
    setQuery('');
    await loadList(value.checkpoint.id);
    props.report('Checkpoint created.');
  };

  const restore = async () => {
    const projectId = props.projectId();
    const checkpoint = selected();
    if (!projectId || !checkpoint) return;
    if (!(await props.beforeRestore())) {
      setError('Save all writing before restoring a checkpoint.');
      return;
    }
    setBusy(true);
    const value = await call({
      type: 'restore',
      projectId,
      checkpointId: checkpoint.id,
    });
    setBusy(false);
    if (!value || value.kind !== 'restored') return;
    setConfirming(false);
    try {
      await props.onRestored();
      props.report(`Restored files from ${checkpoint.label}.`);
      props.onClose();
    } catch {
      setError('Files were restored, but the editor could not reload. Reopen the paper.');
    }
  };

  createEffect(
    on(
      () => props.open,
      (open) => {
        if (!open) {
          setSelected(null);
          setFiles([]);
          setDiff(null);
          setConfirming(false);
          setError('');
          setQuery('');
          setLabel('');
          return;
        }
        void loadList();
      },
    ),
  );

  return (
    <Modal
      title="Version history"
      icon="history"
      open={props.open}
      onClose={props.onClose}
      initialFocus=".history-name"
      wide
    >
      <div class="history-layout">
        <section class="history-timeline" aria-label="Checkpoints">
          <strong>Save a checkpoint</strong>
          <div class="history-create">
            <input
              class="history-name"
              aria-label="Checkpoint name"
              placeholder="Optional checkpoint name"
              maxLength={200}
              value={label()}
              onInput={(event) => setLabel(event.currentTarget.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') void create();
              }}
            />
            <button class="secondary-button" disabled={busy()} onClick={() => void create()}>
              Create
            </button>
          </div>
          <Show
            when={checkpoints().length}
            fallback={
              <EmptyState icon="history" title="No checkpoints yet">
                <p>Loom records a checkpoint when you save, build, or finish an agent turn.</p>
              </EmptyState>
            }
          >
            <label class="history-filter">
              Timeline · {matches().length}
              <input
                class="history-name"
                type="search"
                placeholder="Search name, type or date"
                value={query()}
                onInput={(e) => setQuery(e.currentTarget.value)}
              />
            </label>
            <ol class="history-list">
              <For each={matches()} fallback={<li class="muted">No matching checkpoints.</li>}>
                {(checkpoint) => (
                  <li>
                    <button
                      disabled={busy()}
                      class="history-item"
                      classList={{ selected: selected()?.id === checkpoint.id }}
                      aria-current={selected()?.id === checkpoint.id ? 'true' : undefined}
                      onClick={() => void selectCheckpoint(checkpoint)}
                    >
                      <span class="history-item-top">
                        <strong>{checkpoint.label}</strong>
                        <span class="history-kind">{kindLabel(checkpoint.kind)}</span>
                      </span>
                      <span class="history-item-meta">
                        {dateLabel(checkpoint.createdAt)} · {checkpoint.fileCount} files ·{' '}
                        {sizeLabel(checkpoint.bytes)}
                      </span>
                    </button>
                  </li>
                )}
              </For>
            </ol>
          </Show>
        </section>

        <section class="history-review" aria-label="Checkpoint review">
          <Show
            when={selected()}
            fallback={<p class="muted">Choose a checkpoint to review its files.</p>}
          >
            {(checkpoint) => (
              <>
                <header class="history-review-heading">
                  <div>
                    <h3>{checkpoint().label}</h3>
                    <p class="muted">
                      {kindLabel(checkpoint().kind)} · {dateLabel(checkpoint().createdAt)} ·{' '}
                      {checkpoint().fileCount} files
                    </p>
                  </div>
                  <Show
                    when={confirming()}
                    fallback={
                      <button
                        class="secondary-button"
                        disabled={busy()}
                        onClick={() => setConfirming(true)}
                      >
                        Restore files
                      </button>
                    }
                  >
                    <button class="primary-button" disabled={busy()} onClick={() => void restore()}>
                      Confirm restore
                    </button>
                    <button class="text-button" onClick={() => setConfirming(false)}>
                      Cancel
                    </button>
                  </Show>
                </header>
                <Show when={confirming()}>
                  <p class="history-restore-note" role="alert">
                    Restore these files into the project. Files added after this checkpoint stay in
                    the project. Loom creates a checkpoint before restoring, so you can undo it.
                  </p>
                </Show>
                <strong class="history-caption">
                  Choose a file to compare with your current version
                </strong>
                <div class="history-files" role="list" aria-label="Checkpoint files">
                  <For each={files()}>
                    {(file) => (
                      <button
                        disabled={busy()}
                        class="history-file"
                        classList={{ selected: selectedPath() === file.path }}
                        onClick={() => void loadDiff(file.path)}
                      >
                        <Icon name={file.binary ? 'fileImage' : 'fileText'} size={14} />
                        <span>{file.path}</span>
                        <small>{file.binary ? 'Asset' : sizeLabel(file.size)}</small>
                      </button>
                    )}
                  </For>
                </div>
                <Show when={diff()} fallback={<p class="muted">Loading file changes…</p>}>
                  {(value) => (
                    <Show
                      when={!value().binary}
                      fallback={
                        <p class="muted">Binary file changed; textual review is unavailable.</p>
                      }
                    >
                      <Show
                        when={value().text.trim()}
                        fallback={<p class="muted">No changes in this file.</p>}
                      >
                        <GitDiff path={value().path} text={value().text} />
                      </Show>
                      <Show when={value().truncated}>
                        <p class="muted">Diff is truncated at 250,000 characters.</p>
                      </Show>
                    </Show>
                  )}
                </Show>
              </>
            )}
          </Show>
          <Show when={error()}>
            <p class="inline-error" role="alert">
              {error()}
              <button class="text-button" onClick={() => void loadList()}>
                Retry
              </button>
            </p>
          </Show>
        </section>
      </div>
    </Modal>
  );
}
