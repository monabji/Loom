import { thumbnail } from './thumbnail';
import { LoomLogo } from '../ui/LoomLogo';
import { createMemo, createSignal, For, onCleanup, onMount, Show } from 'solid-js';
import type { ProjectChoice, RecentProject } from '../../contracts/project';
import { ActionMenu } from '../ui/ActionMenu';
import { Icon } from '../ui/Icon';
import { EmptyState, IconButton, Modal } from '../ui/primitives';

function PaperCover(props: { entry: RecentProject }) {
  const [image, setImage] = createSignal<string>();
  onMount(() => {
    void thumbnail(props.entry.id)
      .then((value) => setImage(value))
      .catch(() => {});
  });
  const [title, body] = props.entry.excerpt?.split('\n') ?? [];
  return (
    <Show
      when={image()}
      fallback={
        <span class="paper-excerpt" title="Source preview">
          <strong>{title || props.entry.name}</strong>
          <span>{body || 'No preview yet'}</span>
        </span>
      }
    >
      {(src) => <img src={src()} alt="" title="Last previewed PDF · Page 1" />}
    </Show>
  );
}

export function ProjectManager(props: {
  pending: boolean;
  error: string;
  current?: string;
  onContinue: () => void;
  recovery?: { label: string; run: () => void } | null;
  onChoose: (choice: ProjectChoice) => void;
  onOpen: (id: string) => Promise<void>;
  onRenameProject: (id: string, name: string) => Promise<boolean>;
  onDeleteProject: (id: string, expectedPath: string) => Promise<boolean>;
  onAppearance: () => void;
  onMore: () => void;
  onSettings: () => void;
  onService: () => void;
  serviceLabel: string;
}) {
  const [entries, setEntries] = createSignal<RecentProject[]>([]);
  const [loading, setLoading] = createSignal(true);
  const [error, setError] = createSignal('');
  const [query, setQuery] = createSignal('');
  const [view, setView] = createSignal<'list' | 'grid'>('list');
  const [sort, setSort] = createSignal<'recent' | 'name'>('recent');
  const [editing, setEditing] = createSignal<{
    type: 'rename' | 'delete';
    entry: RecentProject;
  } | null>(null);
  const [projectName, setProjectName] = createSignal('');
  const [operationError, setOperationError] = createSignal('');
  const [operating, setOperating] = createSignal(false);
  let input!: HTMLInputElement;
  let disposed = false;
  let generation = 0;
  const refresh = async () => {
    const request = ++generation;
    setLoading(true);
    setError('');
    try {
      if (!window.loom) {
        setError('Open Loom on your desktop to access local projects.');
        return;
      }
      const result = await window.loom.project({ type: 'library' });
      if (disposed || request !== generation) return;
      if (result.ok && result.library) setEntries(result.library);
      else
        setError(result.ok ? 'The local project library could not be read.' : result.error.message);
    } catch {
      if (!disposed && request === generation)
        setError('The local project library is unavailable. Retry to reconnect.');
    } finally {
      if (!disposed && request === generation) setLoading(false);
    }
  };
  onMount(() => {
    try {
      const saved = localStorage.getItem('loom.project-library.v1');
      if (saved === 'grid') setView('grid');
    } catch {
      /* Default view remains usable. */
    }
    void refresh();
    const unsubscribe = window.loom?.onServiceEvent((event) => {
      if (event.status.state === 'ready') void refresh();
    });
    onCleanup(() => {
      disposed = true;
      unsubscribe?.();
    });
  });
  const setMode = (mode: 'list' | 'grid') => {
    setView(mode);
    try {
      localStorage.setItem('loom.project-library.v1', mode);
    } catch {
      setError('Your view changed, but could not be saved on this device.');
    }
  };
  const filtered = createMemo(() => {
    const needle = query().trim().toLocaleLowerCase();
    return entries()
      .filter((p) => `${p.name} ${p.path}`.toLocaleLowerCase().includes(needle))
      .sort((a, b) =>
        sort() === 'name'
          ? a.name.localeCompare(b.name)
          : b.lastOpened - a.lastOpened || a.name.localeCompare(b.name),
      );
  });
  const clear = () => {
    setQuery('');
    input.focus();
  };
  const openedDate = (entry: RecentProject) =>
    entry.lastOpened
      ? new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', year: 'numeric' }).format(
          entry.lastOpened,
        )
      : 'Previously opened';
  const beginOperation = (type: 'rename' | 'delete', entry: RecentProject) => {
    setEditing({ type, entry });
    setProjectName(entry.name);
    setOperationError('');
  };
  const submitOperation = async (event: SubmitEvent) => {
    event.preventDefault();
    const operation = editing();
    if (!operation || operating()) return;
    setOperating(true);
    setOperationError('');
    try {
      const success =
        operation.type === 'rename'
          ? await props.onRenameProject(operation.entry.id, projectName().trim())
          : await props.onDeleteProject(operation.entry.id, operation.entry.path);
      if (!success) {
        setOperationError(
          props.error || 'The project could not be updated. Refresh the library and try again.',
        );
        return;
      }
      if (operation.type === 'delete') void thumbnail(operation.entry.id, null).catch(() => {});
      setEditing(null);
      await refresh();
    } catch {
      setOperationError('Project operation interrupted. Refresh the library.');
    } finally {
      setOperating(false);
    }
  };
  return (
    <div class="project-manager">
      <aside class="library-sidebar" aria-label="Project library">
        <div class="library-brand">
          <LoomLogo />
        </div>
        <nav aria-label="Projects">
          <p class="muted">On this device</p>
          <button
            class="library-nav"
            aria-current="page"
            onClick={() => {
              setQuery('');
              void refresh();
            }}
          >
            <Icon name="folder" />
            Your projects
          </button>
        </nav>
        <div class="library-local">
          <Icon name="monitor" size={18} />
          <div>
            Local workspace<small>Saved on this computer</small>
          </div>
        </div>
        <div class="library-settings">
          <button onClick={props.onMore}>Project options</button>
        </div>
      </aside>
      <main
        class="library-main"
        aria-labelledby="library-heading"
        aria-busy={loading() || props.pending}
      >
        <header class="library-toolbar">
          <h1 id="library-heading" tabIndex={-1}>
            Your projects
          </h1>
          <div class="library-actions">
            <div class="library-search">
              <Icon name="search" size={19} />
              <input
                ref={input}
                aria-label="Search projects"
                placeholder="Search projects"
                value={query()}
                onInput={(e) => setQuery(e.currentTarget.value)}
              />
              <Show when={query()}>
                <IconButton label="Clear project search" icon="close" onClick={clear} />
              </Show>
            </div>
            <div class="library-views" role="group" aria-label="Project view">
              <IconButton
                label="List view"
                icon="list"
                active={view() === 'list'}
                onClick={() => setMode('list')}
              />
              <IconButton
                label="Grid view"
                icon="tools"
                active={view() === 'grid'}
                onClick={() => setMode('grid')}
              />
            </div>
            <button
              class="secondary-button library-open"
              disabled={props.pending}
              onClick={() => props.onChoose('open')}
            >
              <Icon name="folder" size={18} />
              Open folder
            </button>
            <ActionMenu
              label="Import project"
              icon="download"
              disabled={props.pending}
              actions={[
                {
                  label: 'Import folder',
                  icon: 'folder',
                  run: () => props.onChoose('import-folder'),
                },
                { label: 'Import ZIP', icon: 'file', run: () => props.onChoose('import-zip') },
              ]}
            />
            <button
              class="primary-button library-new"
              disabled={props.pending}
              onClick={() => props.onChoose('create')}
            >
              <Icon name="plus" size={19} />
              New project
            </button>
          </div>
        </header>
        <div class="library-subheader">
          <span role="status">
            {loading()
              ? 'Loading projects…'
              : props.pending
                ? 'Opening project…'
                : `${filtered().length} ${filtered().length === 1 ? 'project' : 'projects'}`}
          </span>
          <button
            onClick={() => setSort(sort() === 'recent' ? 'name' : 'recent')}
            aria-label={
              sort() === 'recent' ? 'Sort projects by name' : 'Sort projects by last opened'
            }
          >
            {sort() === 'recent' ? 'Last opened' : 'Name'}
            <Icon name="down" size={14} />
          </button>
          <IconButton
            label="Refresh projects"
            icon="refresh"
            disabled={loading() || props.pending}
            onClick={() => void refresh()}
          />
        </div>
        <Show when={error() || props.error}>
          <div class="library-error" role="alert">
            {error() || props.error}
            <Show
              when={error()}
              fallback={
                <Show when={props.recovery}>
                  {(action) => (
                    <button
                      class="text-button"
                      disabled={props.pending}
                      onClick={() => action().run()}
                    >
                      {action().label}
                    </button>
                  )}
                </Show>
              }
            >
              <button class="text-button" disabled={loading()} onClick={() => void refresh()}>
                Refresh library
              </button>
            </Show>
          </div>
        </Show>
        <Show when={props.current}>
          <div class="library-resume">
            <span>{props.current} is open</span>
            <button class="text-button" disabled={props.pending} onClick={props.onContinue}>
              Return to workspace
              <Icon name="chevron" size={16} />
            </button>
          </div>
        </Show>
        <div class="library-content">
          <Show when={!loading() && !error() && !entries().length}>
            <EmptyState icon="folder" title="A place for your next paper">
              <p>Create a LaTeX project or open a folder you already use.</p>
              <p>Your paper stays in a local folder. No Loom account is required.</p>
              <div class="button-row">
                <button
                  class="primary-button"
                  disabled={props.pending}
                  onClick={() => props.onChoose('create')}
                >
                  Create project
                </button>
                <button
                  class="secondary-button"
                  disabled={props.pending}
                  onClick={() => props.onChoose('open')}
                >
                  Open existing project
                </button>
                <button
                  class="secondary-button"
                  disabled={props.pending}
                  onClick={() => props.onChoose('sample')}
                >
                  Try a sample paper
                </button>
              </div>
              <div class="first-run-checklist">
                <strong>Get started</strong>
                <ol>
                  <li>Try a sample paper, start a project, or open or import one of your own.</li>
                  <li>Create a PDF from your workspace. Some papers may need extra setup.</li>
                  <li>
                    Connect an assistant for writing help. Your text is sent to the provider you
                    choose.
                  </li>
                </ol>
              </div>
            </EmptyState>
          </Show>
          <Show when={!loading() && entries().length && !filtered().length}>
            <EmptyState icon="search" title="No matching projects">
              <p>Try another name or folder path.</p>
              <button class="secondary-button" onClick={clear}>
                Clear search
              </button>
            </EmptyState>
          </Show>
          <Show when={filtered().length > 0}>
            <ul class={`library-projects library-${view()}`} aria-label="Saved projects">
              <For each={filtered()}>
                {(entry) => (
                  <li>
                    <div class="library-project-row">
                      <button
                        class="library-project"
                        disabled={props.pending}
                        onClick={() => void props.onOpen(entry.id)}
                        aria-label={`Open ${entry.name}`}
                      >
                        <span class="library-document" aria-hidden="true">
                          <Show
                            when={view() === 'grid' && entry.available}
                            fallback={<Icon name="fileText" size={30} />}
                          >
                            <PaperCover entry={entry} />
                          </Show>
                        </span>
                        <span class="library-project-info">
                          <strong>{entry.name}</strong>
                          <span class="library-path" title={entry.path}>
                            {entry.path}
                          </span>
                          <Show when={!entry.available}>
                            <span class="library-missing">
                              Folder unavailable · Reconnect or restore its folder
                            </span>
                          </Show>
                        </span>
                        <span class="library-date">{openedDate(entry)}</span>
                        <Icon name="chevron" size={17} />
                      </button>
                      <ActionMenu
                        label={`Actions for ${entry.name}`}
                        disabled={props.pending || !entry.available}
                        actions={[
                          {
                            label: 'Rename project',
                            icon: 'edit',
                            run: () => beginOperation('rename', entry),
                          },
                          {
                            label: 'Delete project',
                            icon: 'trash',
                            danger: true,
                            run: () => beginOperation('delete', entry),
                          },
                        ]}
                      />
                    </div>
                  </li>
                )}
              </For>
            </ul>
          </Show>
        </div>
        <footer class="library-footer">
          <Icon name="lock" size={14} />
          <span>Local projects · No account required</span>
          <button class="text-button" onClick={props.onService}>
            {props.serviceLabel}
          </button>
          <IconButton label="Workspace settings" icon="settings" onClick={props.onSettings} />
          <button class="text-button" onClick={props.onAppearance}>
            Appearance
          </button>
          <button class="text-button" onClick={props.onMore}>
            More options
          </button>
        </footer>
      </main>
      <Modal
        open={editing()?.type === 'rename'}
        title="Rename project"
        initialFocus="input"
        onClose={() => {
          if (!operating()) setEditing(null);
        }}
      >
        <form onSubmit={(event) => void submitOperation(event)}>
          <label class="form-field">
            Project folder name
            <input
              aria-label="Project folder name"
              onFocus={(e) => e.currentTarget.select()}
              value={projectName()}
              maxLength={120}
              disabled={operating()}
              onInput={(event) => {
                setProjectName(event.currentTarget.value);
                setOperationError('');
              }}
            />
          </label>
          <p class="muted">This renames the folder on disk and updates Loom’s project library.</p>
          <Show when={operationError()}>
            <p class="inline-error" role="alert">
              {operationError()}
            </p>
          </Show>
          <div class="modal-actions">
            <button
              type="button"
              class="secondary-button"
              disabled={operating()}
              onClick={() => setEditing(null)}
            >
              Cancel
            </button>
            <button
              type="submit"
              class="primary-button"
              disabled={operating() || !projectName().trim()}
            >
              {operating() ? 'Renaming…' : 'Rename project'}
            </button>
          </div>
        </form>
      </Modal>
      <Modal
        open={editing()?.type === 'delete'}
        title="Delete project?"
        initialFocus=".secondary-button"
        onClose={() => {
          if (!operating()) setEditing(null);
        }}
      >
        <form onSubmit={(event) => void submitOperation(event)}>
          <p>
            Move <strong>{editing()?.entry.name}</strong> and its entire folder to system Trash? You
            can restore it from Trash.
          </p>
          <p class="muted project-delete-path">{editing()?.entry.path}</p>
          <Show when={operationError()}>
            <p class="inline-error" role="alert">
              {operationError()}
            </p>
          </Show>
          <div class="modal-actions">
            <button
              type="button"
              class="secondary-button"
              disabled={operating()}
              onClick={() => setEditing(null)}
            >
              Cancel
            </button>
            <button type="submit" class="danger-button" disabled={operating()}>
              {operating() ? 'Moving…' : 'Move to Trash'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
