import { externalReferenceExtension } from '../../domain/attachments';
import { imageMime } from '../../domain/images';
import type { LatexWorkspace } from '../latex/workspace';
import {
  type JSX,
  createEffect,
  createMemo,
  createSignal,
  createUniqueId,
  For,
  Show,
  untrack,
} from 'solid-js';
import { relativePath, type ProjectFile } from '../../contracts/project';
import type { ProjectWorkspace } from './documents';
import { Modal, IconButton } from '../ui/primitives';
import { ActionMenu, type MenuAction } from '../ui/ActionMenu';
import { Icon, type IconName } from '../ui/Icon';
import { HighlightedText } from '../ui/HighlightedText';

function fileIcon(path: string): IconName {
  const ext = path.split('.').pop()?.toLowerCase() ?? '';
  if (['tex', 'ltx', 'sty', 'cls'].includes(ext)) return 'fileText';
  if (ext === 'bib') return 'fileBib';
  if (['png', 'jpg', 'jpeg', 'svg', 'gif', 'pdf', 'eps'].includes(ext)) return 'fileImage';
  return 'file';
}

type FileOperation = { type: 'rename' | 'delete'; id: string; path: string };
export function ProjectPanel(props: {
  workspace: ProjectWorkspace;
  chats?: JSX.Element;
  agentWorking?: boolean;
  onNewChat?: () => void;
  onUpload?: () => void;
  onAttach?: (path: string) => void;
  latex?: LatexWorkspace;
  onNavigate?: () => void;
  onSettings?: () => void;
  tab?: 'files' | 'chats';
  onTabChange?: (tab: 'files' | 'chats') => void;
}) {
  const w = props.workspace;
  const formId = createUniqueId();
  const [localTab, setLocalTab] = createSignal<'files' | 'chats'>('files');
  const tab = () => props.tab ?? localTab();
  const changeTab = (value: 'files' | 'chats') => {
    setLocalTab(value);
    props.onTabChange?.(value);
  };
  const {
    query,
    setQuery,
    composing,
    setComposing,
    searching,
    error: searchError,
    hits,
    run: searchNow,
  } = w.search;
  const [searchOpen, setSearchOpen] = createSignal(!!query());
  const [operation, setOperation] = createSignal<FileOperation | null>(null);
  const [path, setPath] = createSignal('');
  const [busy, setBusy] = createSignal(false);
  const [formError, setFormError] = createSignal('');
  const [outlineOpen, setOutlineOpen] = createSignal(true);
  const [recoveryOpen, setRecoveryOpen] = createSignal(false);
  const [recoveryError, setRecoveryError] = createSignal('');
  const [folderParent, setFolderParent] = createSignal<string | null>(null);
  const [folderName, setFolderName] = createSignal('');
  const [sourceNotice, setSourceNotice] = createSignal('');
  const projectId = createMemo(() => w.project()?.id);
  createEffect(() => {
    projectId();
    setSourceNotice('');
    setFolderParent(null);
  });
  const [agentInfo, setAgentInfo] = createSignal(false);
  const [collapsed, setCollapsed] = createSignal(new Set<string>());
  let searchInput!: HTMLInputElement;
  let renameInput!: HTMLInputElement;
  let searchToggle!: HTMLButtonElement;
  const files = createMemo(() => new Map(w.project()?.files.map((file) => [file.id, file]) ?? []));
  const deleted = createMemo(() => w.project()?.files.filter((file) => file.deleted) ?? []);
  // Rebuild the folder tree only when names or membership change, not on every
  // save acknowledgment or agent poll that replaces the same file objects.
  const treeKey = createMemo(() =>
    (w.project()?.files ?? [])
      .map((file) => `${file.id}:${file.path}:${file.deleted ? 1 : 0}`)
      .join('|'),
  );
  // Primitive keys preserve row focus across one-second project snapshots.
  const folders = createMemo(() => w.project()?.folders ?? [], [], {
    equals: (a, b) => a.length === b.length && a.every((v, i) => v === b[i]),
  });
  const mainId = createMemo(() => w.project()?.rootId);
  const entries = createMemo(() => {
    treeKey();
    const map = untrack(files);
    const main = 'file:' + mainId();
    const result = new Map<string, Set<string>>();
    const add = (directory: string, key: string) => {
      if (!result.has(directory)) result.set(directory, new Set());
      result.get(directory)!.add(key);
    };
    for (const folder of folders()) {
      add(folder.slice(0, Math.max(0, folder.lastIndexOf('/'))), 'folder:' + folder);
    }
    for (const file of map.values()) {
      if (file.deleted) continue;
      const parts = file.path.split('/');
      parts.pop();
      let parent = '';
      for (const part of parts) {
        const folder = parent ? `${parent}/${part}` : part;
        add(parent, `folder:${folder}`);
        parent = folder;
      }
      add(parent, `file:${file.id}`);
    }
    return new Map(
      [...result].map(([directory, keys]) => [
        directory,
        [...keys].sort((a, b) => {
          if (a === main || b === main) return a === main ? -1 : 1;
          if (a.startsWith('folder:') !== b.startsWith('folder:'))
            return a.startsWith('folder:') ? -1 : 1;
          const label = (key: string) =>
            key.startsWith('folder:') ? key.slice(7) : (map.get(key.slice(5))?.path ?? '');
          return label(a).localeCompare(label(b), undefined, { numeric: true });
        }),
      ]),
    );
  });
  const fileCounts = createMemo(() => {
    treeKey();
    const counts = new Map<string, number>();
    for (const file of untrack(files).values()) {
      if (file.deleted) continue;
      for (let i = file.path.indexOf('/'); i >= 0; i = file.path.indexOf('/', i + 1)) {
        const folder = file.path.slice(0, i);
        counts.set(folder, (counts.get(folder) ?? 0) + 1);
      }
    }
    return counts;
  });
  const activePath = createMemo(() => files().get(w.active())?.path);
  let previousProject: string | undefined;
  let knownFolders = new Set<string>();
  createEffect(() => {
    const id = projectId();
    const current = folders();
    if (previousProject !== id) {
      previousProject = id;
      setCollapsed(new Set<string>());
    } else if (untrack(() => props.agentWorking)) {
      const active = untrack(activePath);
      const added = current.filter(
        (folder) => !knownFolders.has(folder) && !active?.startsWith(folder + '/'),
      );
      if (added.length) setCollapsed((old) => new Set([...old, ...added]));
    }
    knownFolders = new Set(current);
  });
  createEffect(() => {
    const value = activePath();
    if (!value) return;
    setCollapsed(
      (previous) => new Set([...previous].filter((folder) => !value.startsWith(`${folder}/`))),
    );
  });
  const clearSearch = () => {
    w.search.clear();
    searchInput?.focus();
  };
  const sections = createMemo(() => {
    w.version();
    const text = w.live(w.active())?.doc.getText('source').toString() ?? w.file()?.text ?? '';
    return [...text.matchAll(/\\(?:sub)*section\*?(?:\[[^\]]*\])?\{([^}]*)\}/g)].map((match) => ({
      title: match[1],
      offset: match.index!,
    }));
  });
  function editFile(type: FileOperation['type'], file: ProjectFile) {
    setOperation({ type, id: file.id, path: file.path });
    setPath(file.path);
    setFormError('');
  }
  function startFolder(parent = '') {
    setFolderName('');
    setFormError('');
    setFolderParent(parent);
  }
  async function createFolder() {
    const projectId = w.project()?.id;
    const parent = folderParent();
    const name = folderName().trim();
    if (!projectId || busy() || parent === null) return;
    const path = parent ? parent + '/' + name : name;
    if (!name || /[\\/:*?"<>|\x00-\x1f]/.test(name) || !relativePath.safeParse(path).success) {
      setFormError('Enter a folder name without slashes or special characters.');
      return;
    }
    setBusy(true);
    try {
      const result = await w.command({ type: 'create-folder', projectId, path });
      if (!result?.ok) {
        setFormError(result?.error.message ?? 'Save your changes and try again.');
        return;
      }
      w.search.clear();
      setCollapsed((old) => new Set([...old].filter((item) => item !== parent && item !== path)));
      setFolderParent(null);
      requestAnimationFrame(() => document.getElementById(formId + '-' + path)?.focus());
    } finally {
      setBusy(false);
    }
  }
  async function addSources(directory?: string) {
    const projectId = w.project()?.id;
    if (!window.loom || !projectId || busy()) return;
    setSourceNotice('');
    setBusy(true);
    try {
      const result = await window.loom.chooseAttachments({
        projectId,
        addSources: true,
        directory,
      });
      if (w.project()?.id !== projectId || (result.ok && result.value.cancelled)) return;
      const refreshed = await w.command({ type: 'refresh' });
      if (!result.ok) {
        setSourceNotice(result.error.message);
        return;
      }
      if (!refreshed?.ok) {
        setSourceNotice('Refresh the project to see the selected files.');
        return;
      }
      w.search.clear();
      const count = result.value.imported ?? 0;
      if (directory && count)
        setCollapsed((old) => new Set([...old].filter((item) => item !== directory)));
      setSourceNotice(
        count === 0
          ? 'These files are already in your project.'
          : count === 1 && result.value.paths.length === 1
            ? 'Added ' + result.value.paths[0]
            : 'Added ' + count + (count === 1 ? ' source' : ' sources') + ' to the project.',
      );
    } finally {
      setBusy(false);
    }
  }
  async function createFile(directory?: string) {
    const id = await w.newFile(directory);
    if (id) {
      w.search.clear();
      props.onNavigate?.();
      await w.locate(id, 0);
    }
  }
  async function submit() {
    const op = operation();
    if (busy() || !op) return;
    if (op.type === 'rename' && !relativePath.safeParse(path()).success) {
      setFormError('Use a filename or path inside this project, such as sections/results.tex.');
      renameInput.focus();
      return;
    }
    setBusy(true);
    try {
      const result = await w.command(
        op.type === 'rename'
          ? { type: 'rename', fileId: op.id, path: path() }
          : { type: 'delete', fileId: op.id },
      );
      if (result?.ok) setOperation(null);
      else
        setFormError(
          result && !result.ok
            ? result.error.message
            : 'Save pending edits before retrying this action.',
        );
    } finally {
      setBusy(false);
    }
  }
  function FileRow(row: { id: string }) {
    const initial = files().get(row.id)!;
    const file = () => files().get(row.id) ?? initial;
    const actions = (): MenuAction[] => [
      {
        label: 'Attach to chat',
        icon: 'chat',
        disabled:
          !props.onAttach ||
          file().conflict ||
          !(
            file().diskKind === 'text' ||
            imageMime(file().path) ||
            externalReferenceExtension(file().path)
          ),
        run: () => props.onAttach?.(file().path),
      },
      {
        label: 'Rename / move',
        icon: 'edit',
        run: () => editFile('rename', file()),
        disabled: file().conflict,
      },
      {
        label: `Use ${file().path} as root`,
        icon: 'star',
        run: () => void w.command({ type: 'root', fileId: row.id }),
        disabled: !file().path.endsWith('.tex'),
      },
    ];
    return (
      <li class="file-entry" classList={{ selected: w.active() === row.id }}>
        <button
          class="file-row"
          aria-label={file().path}
          title={file().path}
          aria-description={
            file().conflict
              ? 'External changes need review'
              : w.project()?.rootId === row.id
                ? 'Root document'
                : undefined
          }
          aria-current={w.active() === row.id ? 'true' : undefined}
          onClick={() => {
            props.onNavigate?.();
            void w.select(row.id);
          }}
        >
          <Icon name={fileIcon(file().path)} size={16} />
          <span class="file-name">{file().path.split('/').pop()}</span>
          <Show when={file().conflict}>
            <span class="file-status conflict-status" title="External changes need review">
              Conflict
            </span>
          </Show>
          <Show when={!file().conflict && w.project()?.rootId === row.id}>
            <span class="file-status" title="Root document">
              <Icon name="star" size={12} />
            </span>
          </Show>
        </button>
        <IconButton
          label={`Delete ${file().path}`}
          icon="trash"
          disabled={w.pending() || file().conflict}
          onClick={() => editFile('delete', file())}
        />
        <ActionMenu
          label={`Actions for ${file().path}`}
          actions={actions()}
          disabled={w.pending()}
        />
      </li>
    );
  }
  function FolderContents(folder: { directory: string }) {
    return (
      <ul
        class="file-tree"
        aria-label={folder.directory ? `${folder.directory} files` : 'Project files'}
      >
        <For each={entries().get(folder.directory) ?? []}>
          {(key) => (
            <Show when={key.startsWith('folder:')} fallback={<FileRow id={key.slice(5)} />}>
              {(() => {
                const directory = key.slice(7);
                return (
                  <li>
                    <div class="folder-entry">
                      <button
                        class="folder-row"
                        title={directory}
                        id={formId + '-' + directory}
                        aria-label={`Folder ${directory}`}
                        aria-expanded={!collapsed().has(directory)}
                        onClick={() =>
                          setCollapsed((old) => {
                            const next = new Set(old);
                            next.has(directory) ? next.delete(directory) : next.add(directory);
                            return next;
                          })
                        }
                      >
                        <span
                          class="disclosure-chevron"
                          classList={{ collapsed: collapsed().has(directory) }}
                        >
                          <Icon name="down" size={13} />
                        </span>
                        <Icon name="folder" size={17} />
                        <span class="file-name">{directory.split('/').pop()}</span>
                        <span class="folder-count" aria-hidden="true">
                          {fileCounts().get(directory) ?? 0}
                        </span>
                      </button>
                      <IconButton
                        label={`New file in ${directory}`}
                        icon="plus"
                        disabled={w.pending()}
                        onClick={() => void createFile(directory)}
                      />
                      <ActionMenu
                        label={'Folder actions for ' + directory}
                        disabled={w.pending() || busy()}
                        actions={[
                          {
                            label: 'Add sources',
                            icon: 'upload',
                            run: () => void addSources(directory),
                          },
                          {
                            label: 'New file',
                            icon: 'filePlus',
                            run: () => void createFile(directory),
                          },
                          {
                            label: 'New folder',
                            icon: 'folder',
                            run: () => startFolder(directory),
                          },
                        ]}
                      />
                    </div>
                    <Show when={!collapsed().has(directory)}>
                      <FolderContents directory={directory} />
                    </Show>
                  </li>
                );
              })()}
            </Show>
          )}
        </For>
      </ul>
    );
  }
  return (
    <div class="project-panel">
      <Show when={props.onNavigate && w.error()}>
        <p class="panel-error" role="alert">
          {w.error()}
        </p>
      </Show>
      <div class="file-toolbar">
        <div class="tab-buttons" role="group" aria-label="Sidebar content">
          <button
            aria-pressed={tab() === 'files'}
            classList={{ selected: tab() === 'files' }}
            onClick={() => changeTab('files')}
          >
            <Icon name="folder" size={15} />
            Files
          </button>
          <button
            aria-pressed={tab() === 'chats'}
            classList={{ selected: tab() === 'chats' }}
            onClick={() => changeTab('chats')}
          >
            <Icon name="chat" size={15} />
            Chats
          </button>
        </div>
        <Show when={tab() === 'files'}>
          <button
            ref={searchToggle}
            class="icon-button"
            title="Search project"
            aria-label="Search project"
            aria-expanded={searchOpen()}
            onClick={() => {
              setSearchOpen(!searchOpen());
              if (searchOpen()) requestAnimationFrame(() => searchInput?.focus());
              else w.search.clear();
            }}
          >
            <Icon name="search" />
          </button>
          <ActionMenu
            label="Project file options"
            actions={[
              {
                label: 'Upload files for the agent',
                icon: 'upload',
                disabled: w.pending() || !props.onUpload,
                run: () => props.onUpload?.(),
              },
              {
                label: `Deleted files (${deleted().length})`,
                icon: 'restore',
                run: () => {
                  setRecoveryError('');
                  setRecoveryOpen(true);
                },
              },
              {
                label: 'Project settings',
                icon: 'settings',
                run: () => props.onSettings?.(),
                disabled: !props.onSettings,
              },
            ]}
          />
        </Show>
        <Show when={tab() === 'chats'}>
          <IconButton
            label="New conversation"
            icon="plus"
            onClick={() => (props.onNewChat ? props.onNewChat() : setAgentInfo(true))}
          />
        </Show>
      </div>
      <Show
        when={tab() === 'files'}
        fallback={
          props.chats ?? (
            <div class="sidebar-empty chat-empty">
              <Icon name="chat" size={24} />
              <p>No conversations yet</p>
              <span>Connect a local agent to discuss your paper.</span>
              <button
                class="text-button"
                onClick={() => (props.onNewChat ? props.onNewChat() : setAgentInfo(true))}
              >
                Agent connection details
              </button>
            </div>
          )
        }
      >
        <div class="file-create-actions">
          <button
            class="add-sources"
            disabled={busy() || w.pending()}
            onClick={() => void addSources()}
            title="Copy documents, references, images or data into this project"
          >
            <Icon name="upload" size={16} />
            Add sources
          </button>
          <IconButton
            label="New file"
            icon="filePlus"
            disabled={busy() || w.pending()}
            onClick={() => void createFile()}
          />
          <IconButton
            label="New folder"
            icon="folderPlus"
            disabled={busy() || w.pending()}
            onClick={() => startFolder()}
          />
        </div>
        <Show when={sourceNotice()}>
          <div class="source-notice" role="status">
            <span>{sourceNotice()}</span>
            <IconButton
              icon="close"
              label="Dismiss source notice"
              onClick={() => setSourceNotice('')}
            />
          </div>
        </Show>
        <Show when={searchOpen()}>
          <div class="search-field project-search-field">
            <Icon name="search" size={15} />
            <input
              ref={searchInput}
              aria-label="Search project text"
              placeholder="Search project…"
              maxLength={500}
              aria-describedby={`${formId}-search-help`}
              value={query()}
              onInput={(event) => setQuery(event.currentTarget.value)}
              onCompositionStart={() => setComposing(true)}
              onCompositionEnd={(event) => {
                setQuery(event.currentTarget.value);
                setComposing(false);
              }}
              onKeyDown={(event) => {
                if (event.isComposing || composing()) return;
                if (event.key === 'Enter') {
                  event.preventDefault();
                  void searchNow();
                }
                if (event.key === 'Escape') {
                  event.preventDefault();
                  event.stopPropagation();
                  if (query()) clearSearch();
                  else {
                    setSearchOpen(false);
                    searchToggle.focus();
                  }
                }
              }}
            />
            <Show when={query()}>
              <IconButton label="Clear project search" icon="close" onClick={clearSearch} />
            </Show>
          </div>
          <p class="search-help" id={`${formId}-search-help`}>
            Fuzzy search · filenames and text
          </p>
        </Show>
        <div class="project-browser">
          <Show
            when={query().trim()}
            fallback={
              <Show
                when={entries().size}
                fallback={
                  <div class="sidebar-empty">
                    <p>No files yet</p>
                    <span>Add a source or create your first file above.</span>
                  </div>
                }
              >
                <FolderContents directory="" />
              </Show>
            }
          >
            <section
              class="search-hits"
              aria-label="Project search results"
              aria-busy={searching()}
            >
              <p class="search-summary" role="status">
                {searching()
                  ? 'Searching…'
                  : `${hits().length === 200 ? 'Top 200' : hits().length} results`}
              </p>
              <Show when={searchError()}>
                <p class="inline-error" role="alert">
                  {searchError()}
                  <button onClick={() => void searchNow()}>Retry search</button>
                </p>
              </Show>
              <For each={hits()}>
                {(hit) => (
                  <button
                    class="search-hit"
                    classList={{ 'is-selected': w.search.selected() === hit }}
                    aria-current={w.search.selected() === hit ? 'location' : undefined}
                    title={`${hit.path}${hit.kind === 'content' ? `:${hit.line}` : ''}`}
                    onClick={() => {
                      props.onNavigate?.();
                      void w.search.navigate(hit);
                    }}
                  >
                    <strong>
                      <HighlightedText text={hit.path} ranges={hit.pathRanges} />
                      {hit.kind === 'content' ? `:${hit.line}` : ''}
                    </strong>
                    <span>
                      <HighlightedText text={hit.snippet} ranges={hit.ranges} />
                    </span>
                    <Show when={hit.approximate}>
                      <small class="search-match-kind">
                        Approximate {hit.kind === 'path' ? 'filename' : 'text'} match
                      </small>
                    </Show>
                  </button>
                )}
              </For>
              <Show when={!searching() && !searchError() && !hits().length}>
                <p class="outline-empty">Try another word or filename.</p>
              </Show>
            </section>
          </Show>
        </div>
        <section
          class="project-outline"
          classList={{ 'is-collapsed': !outlineOpen() }}
          aria-label="Document outline"
        >
          <button
            class="outline-heading"
            aria-expanded={outlineOpen()}
            onClick={() => setOutlineOpen(!outlineOpen())}
          >
            <span class="disclosure-chevron" classList={{ collapsed: !outlineOpen() }}>
              <Icon name="down" size={14} />
            </span>
            Outline
          </button>
          <Show when={outlineOpen()}>
            <div class="outline-list">
              <For
                each={sections()}
                fallback={<p class="outline-empty">No sections in this file.</p>}
              >
                {(section) => (
                  <button
                    class="outline-item"
                    onClick={() => {
                      props.onNavigate?.();
                      void w.locate(w.active(), section.offset);
                    }}
                  >
                    {section.title}
                  </button>
                )}
              </For>
              <Show when={props.latex?.items().length}>
                <details class="project-structure">
                  <summary>Project structure</summary>
                  <For each={props.latex?.items()}>
                    {(item) => (
                      <button
                        class="outline-item"
                        title={`${item.path}:${item.line}`}
                        onClick={() => {
                          props.onNavigate?.();
                          void props.latex?.locate(item);
                        }}
                      >
                        <small>{item.kind} · </small>
                        {item.title}
                        <span class="structure-path">
                          {item.path}:{item.line}
                        </span>
                      </button>
                    )}
                  </For>
                </details>
              </Show>
            </div>
          </Show>
        </section>
      </Show>
      <Modal
        open={folderParent() !== null}
        title="New folder"
        initialFocus="input"
        onClose={() => {
          if (!busy()) setFolderParent(null);
        }}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void createFolder();
          }}
        >
          <label class="form-field">
            Folder name
            <input
              placeholder="References"
              value={folderName()}
              disabled={busy()}
              onInput={(e) => {
                setFolderName(e.currentTarget.value);
                setFormError('');
              }}
            />
          </label>
          <p class="help-text">Inside {folderParent() || w.project()?.name}</p>
          <Show when={formError()}>
            <p class="inline-error" role="alert">
              {formError()}
            </p>
          </Show>
          <div class="modal-actions">
            <button
              type="button"
              class="secondary-button"
              disabled={busy()}
              onClick={() => setFolderParent(null)}
            >
              Cancel
            </button>
            <button class="primary-button" disabled={busy() || !folderName().trim()}>
              Create folder
            </button>
          </div>
        </form>
      </Modal>
      <Modal
        open={operation() !== null}
        title={operation()?.type === 'delete' ? 'Delete file' : 'Rename or move file'}
        initialFocus={operation()?.type === 'delete' ? '.cancel-action' : 'input'}
        onClose={() => {
          if (!busy()) setOperation(null);
        }}
      >
        <form
          novalidate
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <Show
            when={operation()?.type === 'rename'}
            fallback={
              <p>
                Delete <strong>{operation()?.path}</strong>? You can restore it from Deleted files.
              </p>
            }
          >
            <label class="form-field">
              Project-relative path
              <input
                ref={renameInput}
                aria-label="Project-relative path"
                value={path()}
                aria-invalid={!!formError()}
                aria-describedby={formError() ? `${formId}-error` : `${formId}-help`}
                onInput={(event) => {
                  setPath(event.currentTarget.value);
                  setFormError('');
                }}
              />
            </label>
            <p class="help-text" id={`${formId}-help`}>
              Use a folder path to move the file, such as sections/results.tex.
            </p>
          </Show>
          <Show when={formError()}>
            <p role="alert" class="inline-error" id={`${formId}-error`}>
              {formError()}
            </p>
          </Show>
          <div class="modal-actions">
            <button
              type="button"
              class="cancel-action secondary-button"
              disabled={busy()}
              onClick={() => setOperation(null)}
            >
              Cancel
            </button>
            <button
              classList={{
                'danger-button': operation()?.type === 'delete',
                'primary-button': operation()?.type === 'rename',
              }}
              disabled={busy()}
            >
              {busy() ? 'Working…' : operation()?.type === 'delete' ? 'Delete' : 'Rename'}
            </button>
          </div>
        </form>
      </Modal>
      <Modal
        open={recoveryOpen()}
        title="Deleted files"
        onClose={() => {
          if (!busy()) setRecoveryOpen(false);
        }}
      >
        <p class="muted">
          Restore files deleted through Loom. Existing files are never overwritten.
        </p>
        <Show when={recoveryError()}>
          <p class="inline-error" role="alert">
            {recoveryError()}
          </p>
        </Show>
        <For
          each={deleted()}
          fallback={
            <div class="recovery-empty">
              <Icon name="restore" size={28} />
              <p>No deleted files</p>
            </div>
          }
        >
          {(file) => (
            <div class="recovery-row">
              <Icon name={fileIcon(file.path)} />
              <span>{file.path}</span>
              <button
                class="secondary-button"
                aria-label={`Restore ${file.path}`}
                disabled={busy()}
                onClick={async () => {
                  setBusy(true);
                  setRecoveryError('');
                  try {
                    const result = await w.command({ type: 'restore', fileId: file.id });
                    if (!result?.ok)
                      setRecoveryError(
                        result && !result.ok
                          ? result.error.message
                          : 'Save pending edits before restoring.',
                      );
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                Restore
              </button>
            </div>
          )}
        </For>
      </Modal>
      <Modal open={agentInfo()} title="Agent not connected" onClose={() => setAgentInfo(false)}>
        <p>
          Use the agent connection control below your source to connect a local agent and start a
          conversation about this paper.
        </p>
      </Modal>
    </div>
  );
}
