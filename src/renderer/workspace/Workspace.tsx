import { LoomLogo } from '../ui/LoomLogo';
import { ProjectManager } from '../projects/ProjectManager';
import '../projects/projects.css';
import { AppearanceDialog, createAppearance } from '../appearance/Appearance';
import {
  AgentChanges,
  AgentDiff,
  pendingChanges,
  selectedChange,
  type ChangeSelection,
} from '../agent/AgentChanges';
import { ConflictComparison } from '../editor/ConflictComparison';
import { changeLocations, createAgentChangePreview } from '../agent/changePreview';
import { createAgentWorkspace } from '../agent/workspace';
import {
  AgentChats,
  AgentComposer,
  AgentConnections,
  AgentConversation,
  AgentImagePreview,
} from '../agent/AgentSurface';
import { createLatexWorkspace } from '../latex/workspace';
import { createManuscriptWorkspace } from '../manuscript/workspace';
import { ManuscriptStudio } from '../manuscript/ManuscriptStudio';
import { BuildFeedback } from '../latex/BuildFeedback';
import { pdfIssue, pdfProgress, pdfStatus } from '../latex/presentation';
import type { ProjectChoice } from '../../contracts/project';
import { createProjectWorkspace } from '../editor/documents';
import { FlowEditor } from '../editor/FlowEditor';
import { SourceEditor, type DocumentStats } from '../editor/SourceEditor';
import { ProjectPanel } from '../editor/ProjectPanel';
import {
  untrack,
  createEffect,
  createMemo,
  createSignal,
  For,
  lazy,
  onCleanup,
  onMount,
  Show,
} from 'solid-js';
import type { LoomDesktop, ServiceStatus } from '../../contracts/desktop';
import { Icon } from '../ui/Icon';
import { ActionMenu } from '../ui/ActionMenu';
import { CommandPalette, type PaletteCommand, type PaletteFile } from '../ui/CommandPalette';
import { EmptyState, IconButton, Modal } from '../ui/primitives';
import { defaultLayout, loadLayout, saveLayout, type Layout } from './layout';
import { exampleSource, tokenize } from './example';
import { imageMime } from '../../domain/images';
import type { GitStatus } from '../../contracts/git';
import { APP_VERSION } from '../../version';
import { UpdatesPanel, AboutPanel } from '../updates/UpdateCenter';
import { createUpdateWorkspace } from '../updates/workspace';
import { HistoryDialog } from '../history/HistoryDialog';

declare global {
  interface Window {
    loom?: LoomDesktop;
  }
}
type Dialog =
  | 'files'
  | 'projects'
  | 'flow'
  | 'tools'
  | 'settings'
  | 'shortcuts'
  | 'updates'
  | 'about'
  | 'availability'
  | 'service'
  | 'build'
  | null;
const isMac = typeof navigator !== 'undefined' && navigator.userAgent.includes('Mac');
const modKey = isMac ? '⌘' : 'Ctrl';
// PDF.js and its worker are the largest dependency in the app. Load them only
// when a compiled page is actually shown, keeping first paint fast.
const PdfViewer = lazy(() =>
  import('../latex/PdfViewer').then((module) => ({ default: module.PdfViewer })),
);
const BuildDialog = lazy(() =>
  import('../latex/BuildDialog').then((module) => ({ default: module.BuildDialog })),
);
const References = lazy(() =>
  import('../references/References').then((module) => ({ default: module.References })),
);
const GitWorkspace = lazy(() =>
  import('../git/GitWorkspace').then((module) => ({ default: module.GitWorkspace })),
);
export function Workspace() {
  const layoutStorage = {
    getItem: (key: string) => window.localStorage.getItem(key),
    setItem: (key: string, value: string) => window.localStorage.setItem(key, value),
  };
  const appearance = createAppearance();
  const updates = createUpdateWorkspace();
  const [appearanceOpen, setAppearanceOpen] = createSignal(false);
  const [historyOpen, setHistoryOpen] = createSignal(false);
  const initial = loadLayout(layoutStorage);
  const [layout, setLayout] = createSignal(initial.layout);
  const [notice, setNotice] = createSignal(initial.warning ?? '');
  const [noticePaused, setNoticePaused] = createSignal(false);
  createEffect(() => {
    if (!notice() || noticePaused()) return;
    const timer = setTimeout(() => setNotice(''), 8000);
    onCleanup(() => clearTimeout(timer));
  });
  const [libraryOpen, setLibraryOpen] = createSignal(true);
  const projects = createProjectWorkspace(setNotice, {
    libraryFirst: true,
    openChoice: (choice) => void openProject(choice),
  });
  const [returningToLibrary, setReturningToLibrary] = createSignal(false);
  let navigationTransition: ViewTransition | undefined;
  function navigateLibrary(open: boolean) {
    navigationTransition?.skipTransition();
    layoutTransition?.skipTransition();
    // Close the chooser now; a following PDF/setup dialog must survive the async update.
    setDialog(null);
    const previous = document.activeElement;
    const apply = () => setLibraryOpen(open);
    const focusDestination = () =>
      requestAnimationFrame(() => {
        if (
          libraryOpen() !== open ||
          (document.activeElement !== previous && document.activeElement !== document.body)
        )
          return;
        const target = open
          ? document.querySelector<HTMLElement>('#library-heading')
          : effectiveMode() === 'pdf'
            ? pdf
            : (document.querySelector<HTMLElement>('.cm-content') ?? source);
        target?.focus({ preventScroll: true });
      });
    if (document.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const transition = document.startViewTransition({
        types: ['project-navigation', open ? 'project-return' : 'project-open'],
        update: apply,
      });
      navigationTransition = transition;
      void transition.ready.catch(() => {});
      void transition.updateCallbackDone.then(focusDestination).catch(() => {});
      void transition.finished
        .catch(() => {})
        .finally(() => {
          if (navigationTransition === transition) navigationTransition = undefined;
        });
    } else {
      apply();
      focusDestination();
    }
  }
  onCleanup(() => navigationTransition?.skipTransition());
  const showLibrary = async () => {
    if (returningToLibrary()) return;
    setReturningToLibrary(true);
    try {
      if (await projects.saveSession()) navigateLibrary(true);
    } finally {
      setReturningToLibrary(false);
    }
  };
  const BackToProjects = () => (
    <button
      class="workspace-back"
      aria-label="Back to projects"
      title="Back to projects"
      disabled={returningToLibrary() || projects.pending()}
      aria-busy={returningToLibrary()}
      onClick={() => void showLibrary()}
    >
      <Icon name="back" size={16} />
      <span>Projects</span>
    </button>
  );
  const latex = createLatexWorkspace(projects, setNotice);
  const agent = createAgentWorkspace(projects, setNotice, () => ({
    activeFile: projects.file()?.path,
    editorDiagnostics: latex.editorDiagnostics(),
    errors: [
      { source: 'editor' as const, message: projects.error() },
      { source: 'pdf' as const, message: latex.error() },
      { source: 'service' as const, message: serviceError() },
    ]
      .filter((item) => item.message)
      .map((item) => ({ ...item, message: item.message.slice(0, 2000) })),
  }));
  const studio = createManuscriptWorkspace(projects, latex, setNotice);
  const [chatHeight, setChatHeight] = createSignal(68);
  const resizeChat = (height: number) => setChatHeight(Math.max(40, Math.min(82, height)));
  const [referencesOpen, setReferencesOpen] = createSignal(false);
  const [gitOpen, setGitOpen] = createSignal(false);
  const [gitStatus, setGitStatus] = createSignal<GitStatus | null>(null);
  const [cloneUrl, setCloneUrl] = createSignal('');
  const [cloneBusy, setCloneBusy] = createSignal(false);
  const [cloneError, setCloneError] = createSignal('');
  const cloneFromChooser = async () => {
    const url = cloneUrl().trim();
    if (!url || !window.loom) return;
    if (!(await projects.saveSession())) return;
    setCloneBusy(true);
    setCloneError('');
    const result = await window.loom.cloneGit({ url });
    setCloneBusy(false);
    if (!result.ok) {
      setCloneError(result.error.message);
      return;
    }
    if (result.value) {
      setCloneUrl('');
      await projects.command({ type: 'current' });
      setDialog(null);
      navigateLibrary(false);
    }
  };
  let gitProjectId: string | undefined;
  createEffect(() => {
    const id = projects.project()?.id;
    if (id !== gitProjectId) setGitStatus(null);
    gitProjectId = id;
    if (!id || example() || !window.loom) return;
    let current = true;
    void window.loom.git({ type: 'status', projectId: id }).then((result) => {
      if (!current || projects.project()?.id !== id) return;
      setGitStatus(result.ok && result.value.kind === 'status' ? result.value : null);
    });
    onCleanup(() => {
      current = false;
    });
  });
  const [connectionsOpen, setConnectionsOpen] = createSignal(false);
  const [newChatProject, setNewChatProject] = createSignal<string | null>(null);
  const [chatBeforeReview, setChatBeforeReview] = createSignal<number | null>(null);
  const [reviewSelection, setReviewSelection] = createSignal<ChangeSelection | null>(null);
  const [undoChanges, setUndoChanges] = createSignal<ChangeSelection[] | null>(null);
  const reviewChange = () => selectedChange(agent, reviewSelection());
  const selectReview = (selection: ChangeSelection) => {
    if (!reviewSelection()) setChatBeforeReview(chatHeight());
    setReviewSelection(selection);
    agent.setOpen(true);
    setChatHeight(45);
    const file = projects
      .project()
      ?.files.find((file) => file.path === selection.path && !file.deleted);
    if (file) void projects.select(file.id);
    requestAnimationFrame(() => document.querySelector<HTMLElement>('.agent-source-diff')?.focus());
  };
  const openReview = () => {
    const entry = pendingChanges(agent).at(-1);
    if (entry) selectReview({ turnId: entry.turnId, path: entry.change.path });
  };
  const reviewProject = createMemo(() => projects.project()?.id);
  createEffect(() => {
    reviewProject();
    setReviewSelection(null);
    setUndoChanges(null);
  });
  const resolveFile = async (choice: 'local' | 'disk') => {
    const file = projects.file();
    if (!file) return;
    const result = await projects.command({
      type: 'resolve',
      fileId: file.id,
      choice,
      disk: file.disk,
      diskRevision: file.diskRevision,
    });
    if (result?.ok) await projects.reload(file.id);
  };
  const closeReview = () => {
    if (chatBeforeReview() !== null) setChatHeight(chatBeforeReview()!);
    setChatBeforeReview(null);
    setReviewSelection(null);
    requestAnimationFrame(() => document.querySelector<HTMLElement>('.cm-content')?.focus());
  };
  const keepReview = async () => {
    const target = reviewSelection();
    if (target && (await agent.review(target.turnId, target.path, 'keep'))) closeReview();
  };
  const agentConnect = () => {
    setNewChatProject(null);
    setConnectionsOpen(true);
  };
  const attachProjectFile = (path: string) => {
    setDialog(null);
    agent.setOpen(true);
    if (agent.busy() || agent.state()?.running) {
      agent.setError('Wait for the current request to finish before attaching files.');
      return;
    }
    const paths = new Set([...agent.attachments(), path]);
    if (paths.size > 20) {
      agent.setError('Attach up to 20 files per request.');
      return;
    }
    agent.setAttachments([...paths]);
    requestAnimationFrame(() =>
      document.querySelector<HTMLTextAreaElement>('.agent-prompt')?.focus(),
    );
  };
  const uploadAgentFiles = async () => {
    if (await agent.attachFiles()) {
      agent.setOpen(true);
      setNotice('Files attached to the agent request. Name them in your prompt or send now.');
      requestAnimationFrame(() =>
        document.querySelector<HTMLTextAreaElement>('.agent-prompt')?.focus(),
      );
    }
  };
  const newChat = () => {
    const projectId = projects.project()?.id;
    if (!projectId || agent.busy()) return;
    if (agent.state()?.running) {
      agent.setError('Stop the current request before starting a new conversation.');
      agent.setOpen(true);
      return;
    }
    if (agent.state()?.connection === 'connected') {
      void agent.newChat().then((ok) => {
        if (ok)
          requestAnimationFrame(() =>
            document.querySelector<HTMLTextAreaElement>('.agent-prompt')?.focus(),
          );
      });
    } else {
      setNewChatProject(projectId);
      setConnectionsOpen(true);
    }
  };
  const [pdfPosition, setPdfPosition] = createSignal({ page: 1, zoom: 1, scroll: 0 });
  const pdfProjectIdentity = createMemo(() => projects.project()?.id);
  createEffect(() => {
    pdfProjectIdentity();
    setPdfPosition({ page: 1, zoom: 1, scroll: 0 });
  });
  const [example, setExample] = createSignal(false);
  const [sampleHint, setSampleHint] = createSignal(false);
  const [dialog, setDialog] = createSignal<Dialog>(null);
  const [paletteOpen, setPaletteOpen] = createSignal(false);
  const [paletteMode, setPaletteMode] = createSignal<'all' | 'files'>('all');
  const [docStats, setDocStats] = createSignal<DocumentStats | null>(null);
  createEffect(() => {
    projects.active();
    setDocStats(null);
  });
  function prepareScientificRequest(instruction: string, notice: string) {
    const draft = [agent.draft(), instruction].filter(Boolean).join('\n\n');
    if (draft.length > 50000) {
      setNotice('The assistant draft is full. Shorten it before adding a scientific request.');
      return;
    }
    const file = projects.file();
    const caret = file ? projects.caret(file.id) : undefined;
    let selectionNotice = '';
    if (caret && caret.anchor !== caret.head) {
      if (agent.selection())
        selectionNotice =
          ' The previously attached passage was retained; the current selection was not attached.';
      else if (!agent.attachSelection())
        selectionNotice =
          ' The current selection could not be attached; check the assistant message.';
    }
    agent.setDraft(draft);
    agent.setOpen(true);
    setDialog(null);
    setNotice(notice + selectionNotice);
    requestAnimationFrame(() =>
      document.querySelector<HTMLTextAreaElement>('.agent-prompt')?.focus(),
    );
  }
  const chooseMain = latex.mainChoiceRequired;
  const setChooseMain = latex.setMainChoiceRequired;
  const [availability, setAvailability] = createSignal({ title: '', detail: '' });
  const [query, setQuery] = createSignal('');
  const [searchOpen, setSearchOpen] = createSignal(false);
  const [narrow, setNarrow] = createSignal(window.innerWidth < 1100);
  const [service, setService] = createSignal<ServiceStatus>({
    state: 'starting',
    pid: null,
    version: APP_VERSION,
  });
  const [serviceError, setServiceError] = createSignal('');
  const [busy, setBusy] = createSignal(false);
  let source!: HTMLElement;
  let pdf!: HTMLElement;
  let previewToggle!: HTMLButtonElement;
  let search!: HTMLInputElement;
  let shell!: HTMLDivElement;
  let dragCleanup: (() => void) | undefined;
  let layoutTransition: ViewTransition | undefined;
  const update = (patch: Partial<Layout>) => {
    const apply = () => setLayout((old) => ({ ...old, ...patch }));
    const changesVisibility = 'sidebarOpen' in patch || 'pdfOpen' in patch || 'mode' in patch;
    if (
      changesVisibility &&
      document.startViewTransition &&
      !matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      layoutTransition?.skipTransition();
      layoutTransition = document.startViewTransition(apply);
    } else apply();
  };
  const effectiveMode = () => (narrow() && layout().mode === 'split' ? 'source' : layout().mode);
  const sidebarVisible = () => layout().sidebarOpen && !narrow() && effectiveMode() === 'split';
  const sourceVisible = () => effectiveMode() !== 'pdf';
  const pdfVisible = () =>
    effectiveMode() === 'pdf' || (effectiveMode() === 'split' && layout().pdfOpen);
  const columns = () =>
    [
      sidebarVisible() ? `${layout().sidebar}fr 6px` : '',
      sourceVisible()
        ? `${100 - (sidebarVisible() ? layout().sidebar : 0) - (pdfVisible() ? layout().pdf : 0)}fr`
        : '',
      sourceVisible() && pdfVisible() ? '6px' : '',
      pdfVisible() ? `${sourceVisible() ? layout().pdf : 100}fr` : '',
    ]
      .filter(Boolean)
      .join(' ');
  const showUnavailable = (title: string, detail: string) => {
    setAvailability({ title, detail });
    setDialog('availability');
  };
  const showExample = () => {
    setExample(true);
    navigateLibrary(false);
    setNotice('Read-only example loaded. No project files were created.');
  };
  const afterLayout = (action: () => void) => {
    if (layoutTransition)
      void layoutTransition.updateCallbackDone.then(() => requestAnimationFrame(action));
    else requestAnimationFrame(action);
  };
  const focusMode = (mode: Layout['mode']) => {
    const previous = document.activeElement;
    update({ mode });
    afterLayout(() => {
      // A later keyboard/pointer action owns focus; do not steal it from a menu.
      if (document.activeElement === previous || document.activeElement === document.body)
        (mode === 'pdf' ? pdf : source)?.focus();
    });
  };
  const togglePreview = () => {
    const open = !pdfVisible();
    update({ pdfOpen: open, mode: open && narrow() ? 'pdf' : 'split' });
    afterLayout(() => {
      if (!open) previewToggle?.focus();
      else if (narrow()) pdf?.focus();
    });
  };
  const pdfLabel = () => (latex.state()?.successful ? 'Update PDF' : 'Create PDF');
  const buildBusy = () => latex.busy() || latex.running() || !!latex.state()?.queued;
  const RecoveryAction = () => (
    <Show when={projects.recovery()}>
      {(action) => (
        <button disabled={projects.pending()} onClick={() => action().run()}>
          {action().label}
        </button>
      )}
    </Show>
  );
  const assistantWorking = () => agent.submitting() || !!agent.state()?.running;
  const pdfActivity = () => pdfProgress(latex.state(), assistantWorking());
  const issue = () => pdfIssue(projects.project(), latex.state());
  const [dismissedPdfIssue, setDismissedPdfIssue] = createSignal('');
  // Polling replaces state objects. Identify the message by its build and content,
  // so dismissal survives refreshes but never hides a new attempt or problem.
  const pdfIssueKey = () =>
    JSON.stringify([projects.project()?.id, latex.state()?.current?.id, issue()]);
  const visiblePdfIssue = () =>
    pdfActivity() || dismissedPdfIssue() === pdfIssueKey() ? null : issue();
  const showPdf = () => update({ pdfOpen: true, mode: narrow() ? 'pdf' : 'split' });
  createAgentChangePreview({
    agent: agent.state,
    project: projects.project,
    latex,
    pdfVisible,
    report: setNotice,
  });
  const previewChange = createMemo(() => {
    if (assistantWorking() || buildBusy() || latex.stale()) return;
    const revision = latex.state()?.successful?.revision;
    if (!revision || projects.project()?.sourceRevision !== revision) return;
    const turn = agent
      .state()
      ?.turns.find(
        (t) =>
          t.resultRevision === revision &&
          t.changes.some((c) => c.review === 'pending' || c.review === 'auto-kept'),
      );
    if (!turn) return;
    const locations = changeLocations(
      turn.changes.filter((c) => c.review === 'pending' || c.review === 'auto-kept'),
    );
    if (!locations.length) return;
    return async () => {
      showPdf();
      for (const location of locations) {
        if (await latex.previewSource(location, revision)) return;
      }
      setNotice('The PDF is open, but Loom could not locate the changed passage.');
    };
  });
  async function createPdf(checkSetup = true) {
    if (buildBusy()) return;
    showPdf();
    if (
      chooseMain() ||
      !projects.project()?.rootId ||
      (checkSetup && issue()?.action === 'setup')
    ) {
      setDialog('build');
      return;
    }
    setDialog(null);
    await latex.compile();
  }
  async function openProject(choice: ProjectChoice, makePdf = false) {
    const previousMain = projects
      .project()
      ?.files.find((file) => file.id === projects.project()?.rootId)
      ?.path.split('/')
      .pop();
    const opened = await projects.choose(choice);
    if (!opened) return;
    const newMain = opened.files.find((file) => file.id === opened.rootId)?.path;
    const conflictingMain = choice === 'main-folder' && newMain !== previousMain;
    setChooseMain(conflictingMain);
    setDialog(null);
    setExample(false);
    setSampleHint(choice === 'sample');
    if (choice === 'sample') {
      const introduction = opened.files.find((file) => file.path === 'sections/introduction.tex');
      if (introduction) await projects.select(introduction.id);
    }
    if (makePdf) showPdf();
    else if (!projects.storedLayout()) update({ pdfOpen: true, mode: 'split' });
    navigateLibrary(false);
    if (makePdf) {
      if (!opened.rootId || conflictingMain) setDialog('build');
      else await latex.compile();
    }
  }
  function recoverPdf() {
    const problem = issue();
    if (!problem) return;
    if (problem.action === 'folder') void openProject('main-folder', true);
    else if (problem.action === 'main' || problem.action === 'setup') setDialog('build');
    else if (problem.location) {
      void latex.locate(problem.location);
      if (narrow()) focusMode('source');
    } else if (problem.action === 'source') setDialog('files');
    else void createPdf();
  }
  const resize = (which: 'sidebar' | 'pdf', delta: number) => {
    const value = Math.max(
      which === 'sidebar' ? 18 : 22,
      Math.min(which === 'sidebar' ? 38 : 45, layout()[which] + delta),
    );
    if (value + layout()[which === 'sidebar' ? 'pdf' : 'sidebar'] <= 75) update({ [which]: value });
  };
  const startDrag = (event: PointerEvent, which: 'sidebar' | 'pdf') => {
    if (event.button !== 0) return;
    event.preventDefault();
    dragCleanup?.();
    const target = event.currentTarget as HTMLElement;
    target.focus();
    target.setPointerCapture(event.pointerId);
    let last = event.clientX;
    const move = (e: PointerEvent) => {
      resize(which, ((e.clientX - last) / shell.clientWidth) * 100 * (which === 'pdf' ? -1 : 1));
      last = e.clientX;
    };
    const end = () => {
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', end);
      target.removeEventListener('lostpointercapture', end);
      document.body.classList.remove('resizing');
      dragCleanup = undefined;
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', end);
    target.addEventListener('lostpointercapture', end);
    document.body.classList.add('resizing');
    dragCleanup = end;
  };
  const separator = (which: 'sidebar' | 'pdf') => (
    <div
      class="panel-separator"
      role="separator"
      aria-label={which === 'sidebar' ? 'Sidebar width' : 'PDF width'}
      aria-orientation="vertical"
      aria-valuemin={which === 'sidebar' ? 18 : 22}
      aria-valuemax={which === 'sidebar' ? 38 : 45}
      aria-valuenow={Math.round(layout()[which])}
      tabIndex={0}
      onPointerDown={(e) => startDrag(e, which)}
      onDblClick={() => update({ [which]: defaultLayout[which] })}
      onKeyDown={(e) => {
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
          e.preventDefault();
          resize(which, (e.key === 'ArrowRight' ? 1 : -1) * (which === 'pdf' ? -1 : 1));
        }
        if (e.key === 'Home') {
          e.preventDefault();
          update({ [which]: defaultLayout[which] });
        }
      }}
    />
  );
  const fileCounts = createMemo(() => {
    const counts = new Map<string, number>();
    for (const file of projects.project()?.files ?? []) {
      if (file.deleted) continue;
      const name = file.path.split('/').pop() ?? file.path;
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
    return counts;
  });
  const fileLabel = (path: string) => {
    const name = path.split('/').pop() ?? path;
    return (fileCounts().get(name) ?? 0) > 1 ? path : name;
  };
  const [tabsOverflow, setTabsOverflow] = createSignal(false);
  const [canScrollLeft, setCanScrollLeft] = createSignal(false);
  const [canScrollRight, setCanScrollRight] = createSignal(false);
  let tabStrip!: HTMLDivElement;
  function observeTabs(strip: HTMLDivElement) {
    tabStrip = strip;
    const measure = () => {
      const end = strip.scrollWidth - strip.clientWidth;
      setCanScrollLeft(strip.scrollLeft > 1);
      setCanScrollRight(strip.scrollLeft < end - 1);
      const controls = strip.parentElement?.querySelector('.tab-arrows');
      setTabsOverflow(end > (controls?.clientWidth ?? 0) + 1);
    };
    const reveal = () => {
      strip
        .querySelector('.document-tab-shell.active')
        ?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
      measure();
    };
    const observer = new ResizeObserver(reveal);
    observer.observe(strip);
    strip.addEventListener('scroll', measure);
    createEffect(() => {
      projects.active();
      tabPaths();
      const frame = requestAnimationFrame(reveal);
      onCleanup(() => cancelAnimationFrame(frame));
    });
    onCleanup(() => {
      observer.disconnect();
      strip.removeEventListener('scroll', measure);
    });
  }
  const openTabs = createMemo(() =>
    projects.tabs().flatMap((id) => {
      const file = projects.project()?.files.find((entry) => entry.id === id && !entry.deleted);
      return file ? [{ id: file.id, path: file.path, label: fileLabel(file.path) }] : [];
    }),
  );
  const tabPaths = createMemo(() => JSON.stringify(openTabs().map((tab) => tab.path)));
  const paletteFiles = createMemo<PaletteFile[]>(() =>
    (projects.project()?.files ?? [])
      .filter((file) => !file.deleted)
      .map((file) => ({ id: file.id, path: file.path, label: fileLabel(file.path) })),
  );
  const runEditorCommand = (name: string) => {
    requestAnimationFrame(() =>
      document.querySelector('.cm-editor')?.dispatchEvent(new CustomEvent(name)),
    );
  };
  const createCheckpoint = async () => {
    const projectId = projects.project()?.id;
    if (!projectId || !window.loom) return;
    const result = await window.loom.history({ type: 'create', projectId });
    if (!result) return;
    if (!result.ok) {
      setNotice(result.error.message);
      return;
    }
    if (result.value.kind === 'created')
      setNotice(
        result.value.checkpoint ? 'Checkpoint created.' : 'No changes since the latest checkpoint.',
      );
  };
  const beforeInstall = async () => {
    if (latex.running() || latex.state()?.queued) {
      updates.setError('Wait for the current PDF build to finish.');
      return false;
    }
    if (agent.state()?.running || agent.busy()) {
      updates.setError('Stop the active agent request before installing an update.');
      return false;
    }
    if (!(await projects.flushPending())) {
      updates.setError('Save all writing before installing an update.');
      return false;
    }
    return true;
  };
  const paletteCommands = createMemo<PaletteCommand[]>(() => {
    const project = projects.project();
    const hasProject = !!project && !example();
    const file = projects.file();
    return [
      {
        id: 'save',
        label: 'Save current file',
        group: 'File',
        icon: 'save',
        shortcut: `${modKey} S`,
        disabled: !file,
        run: () => void projects.flush(),
      },
      {
        id: 'new-file',
        label: 'New file in project',
        group: 'File',
        icon: 'filePlus',
        disabled: !hasProject,
        run: () => void projects.newFile(),
      },
      {
        id: 'upload-files',
        label: 'Upload files for the agent',
        group: 'File',
        icon: 'upload',
        disabled: !hasProject || agent.busy() || !!agent.state()?.running,
        run: () => void uploadAgentFiles(),
      },
      {
        id: 'find',
        label: 'Find or replace in file',
        group: 'Edit',
        icon: 'search',
        shortcut: `${modKey} F`,
        disabled: !file,
        run: () => runEditorCommand('loom:find'),
      },
      {
        id: 'build',
        label: latex.running() ? 'Stop the current build' : pdfLabel(),
        group: 'PDF',
        icon: latex.running() ? 'stop' : 'build',
        shortcut: latex.running() ? undefined : `${modKey} Shift B`,
        disabled: !hasProject,
        run: () => (latex.running() ? void latex.cancel() : void createPdf()),
      },
      {
        id: 'export-pdf',
        label: 'Export PDF',
        group: 'PDF',
        icon: 'download',
        disabled: !latex.state()?.successful,
        run: () => void latex.exportPdf(),
      },
      {
        id: 'studio',
        label: 'Manuscript studio',
        group: 'Manuscript',
        icon: 'science',
        disabled: !hasProject,
        run: () => {
          studio.setOpen(true);
          studio.setTab('overview');
        },
      },
      {
        id: 'quality',
        label: 'Check spelling, grammar and LaTeX',
        group: 'Manuscript',
        icon: 'check',
        disabled: !hasProject || !file,
        run: () => {
          studio.setOpen(true);
          studio.setTab('quality');
          void studio.runLint();
        },
      },
      {
        id: 'format',
        label: 'Format current file',
        group: 'Manuscript',
        icon: 'fileCode',
        shortcut: `${modKey} Shift F`,
        disabled: !hasProject || !file,
        run: () => {
          studio.setOpen(true);
          studio.setTab('quality');
          void studio.formatCurrent();
        },
      },
      {
        id: 'templates',
        label: 'Create from a venue template',
        group: 'Manuscript',
        icon: 'filePlus',
        run: () => {
          studio.setOpen(true);
          studio.setTab('templates');
        },
      },
      {
        id: 'submission',
        label: 'Submission preflight and arXiv bundle',
        group: 'Manuscript',
        icon: 'download',
        disabled: !hasProject,
        run: () => {
          studio.setOpen(true);
          studio.setTab('submission');
        },
      },
      {
        id: 'portable',
        label: 'Export portable archive',
        group: 'Manuscript',
        icon: 'download',
        disabled: !hasProject,
        run: () => void studio.exportFile('portable'),
      },
      {
        id: 'privacy',
        label: 'Privacy and data flow',
        group: 'Help',
        icon: 'shieldCheck',
        run: () => {
          studio.setOpen(true);
          studio.setTab('privacy');
        },
      },
      {
        id: 'references',
        label: 'Search references and citations',
        group: 'Research',
        icon: 'bookOpen',
        disabled: !hasProject,
        run: () => {
          setReferencesOpen(true);
        },
      },
      {
        id: 'git',
        label: 'Review Git changes',
        group: 'Git',
        icon: 'gitBranch',
        shortcut: `${modKey} Shift G`,
        disabled: !hasProject,
        run: () => {
          setGitOpen(true);
        },
      },
      {
        id: 'new-chat',
        label: 'New agent conversation',
        group: 'Agent',
        icon: 'chat',
        shortcut: `${modKey} Shift N`,
        disabled: !hasProject,
        run: newChat,
      },
      {
        id: 'connections',
        label: 'Manage agent connections',
        group: 'Agent',
        icon: 'plug',
        run: agentConnect,
      },
      {
        id: 'toggle-sidebar',
        label: layout().sidebarOpen ? 'Hide sidebar' : 'Show sidebar',
        group: 'View',
        icon: 'panel',
        shortcut: `${modKey} B`,
        run: () => update({ sidebarOpen: !layout().sidebarOpen }),
      },
      {
        id: 'toggle-preview',
        label: pdfVisible() ? 'Hide PDF preview' : 'Show PDF preview',
        group: 'View',
        icon: 'preview',
        run: togglePreview,
      },
      {
        id: 'focus-source',
        label: 'Focus source',
        group: 'View',
        icon: 'fileCode',
        shortcut: `${modKey} Alt 1`,
        run: () => focusMode('source'),
      },
      {
        id: 'focus-pdf',
        label: 'Focus PDF',
        group: 'View',
        icon: 'fileText',
        shortcut: `${modKey} Alt 2`,
        run: () => focusMode('pdf'),
      },
      {
        id: 'focus-split',
        label: 'Show split view',
        group: 'View',
        icon: 'tools',
        shortcut: `${modKey} Alt 3`,
        disabled: narrow(),
        run: () => focusMode('split'),
      },
      {
        id: 'close-tab',
        label: 'Close current tab',
        group: 'File',
        icon: 'close',
        shortcut: `${modKey} W`,
        disabled: !file,
        run: () => void projects.closeTab(projects.active()),
      },
      {
        id: 'history',
        label: 'Version history',
        group: 'File',
        icon: 'history',
        disabled: !hasProject,
        run: () => {
          setHistoryOpen(true);
        },
      },
      {
        id: 'checkpoint',
        label: 'Create version checkpoint',
        group: 'File',
        icon: 'history',
        disabled: !hasProject,
        run: () => void createCheckpoint(),
      },
      {
        id: 'appearance',
        label: 'Appearance and themes',
        group: 'Settings',
        icon: 'appearance',
        run: () => {
          setAppearanceOpen(true);
        },
      },
      {
        id: 'flow-diagram',
        label: 'Create or edit a TikZ flow diagram',
        group: 'Workspace',
        icon: 'tools',
        disabled: !projects.project(),
        run: () => setDialog('flow'),
      },
      {
        id: 'scientific-tools',
        label: 'Scientific tools',
        group: 'Workspace',
        icon: 'tools',
        disabled: !projects.project(),
        run: () => {
          setDialog('tools');
        },
      },
      {
        id: 'settings',
        label: 'Workspace settings',
        group: 'Settings',
        icon: 'settings',
        run: () => {
          setDialog('settings');
        },
      },
      {
        id: 'updates',
        label: 'Check for updates',
        group: 'Settings',
        icon: 'update',
        run: () => {
          setDialog('updates');
          void updates.check();
        },
      },
      {
        id: 'about',
        label: 'About Loom',
        group: 'Help',
        icon: 'info',
        run: () => {
          setDialog('about');
        },
      },
      {
        id: 'shortcuts',
        label: 'Keyboard shortcuts',
        group: 'Help',
        icon: 'info',
        shortcut: '?',
        run: () => {
          setDialog('shortcuts');
        },
      },
      {
        id: 'library',
        label: 'Open project library',
        group: 'File',
        icon: 'folder',
        shortcut: `${modKey} O`,
        run: () => void showLibrary(),
      },
    ];
  });

  const checkService = async (restart = false) => {
    if (busy()) return;
    setBusy(true);
    setServiceError('');
    try {
      if (!window.loom) {
        setService({ state: 'unavailable', pid: null, version: APP_VERSION });
        setServiceError(
          'Desktop service is unavailable in the browser preview. Open the Electron app with npm run dev.',
        );
        return;
      }
      const result = await (restart ? window.loom.restartService() : window.loom.getStatus());
      if (result.ok) setService(result.value);
      else {
        setService({ state: 'unavailable', pid: null, version: APP_VERSION });
        setServiceError(result.error.message);
      }
    } catch {
      setService({ state: 'unavailable', pid: null, version: APP_VERSION });
      setServiceError('Could not reach the desktop service. Retry the connection.');
    } finally {
      setBusy(false);
    }
  };
  let restoredProject = '';
  createEffect(() => {
    const project = projects.project();
    if (project && restoredProject !== project.id) {
      restoredProject = project.id;
      setExample(false);
      const saved = untrack(projects.storedLayout);
      if (saved) setLayout(saved);
      else projects.setStoredLayout(untrack(layout));
    }
  });
  createEffect(() => {
    const value = layout();
    if (untrack(projects.project)) projects.setStoredLayout(value);
  });
  createEffect(() => {
    if (!saveLayout(layoutStorage, layout()))
      setNotice(
        'Layout could not be saved. This session still works; allow local storage to retain it.',
      );
  });
  onMount(() => {
    void checkService();
    const unsubscribe = window.loom?.onServiceEvent((event) => {
      setService(event.status);
      setServiceError(event.error?.message ?? '');
    });
    const handleResize = () => setNarrow(window.innerWidth < 1100);
    const cycleTabs = (delta: number) => {
      const list = openTabs();
      if (list.length < 2) return;
      const index = list.findIndex((tab) => tab.id === projects.active());
      const next = list[(index + delta + list.length) % list.length];
      if (next) void projects.select(next.id);
    };
    const shortcuts = (e: KeyboardEvent) => {
      if (e.isComposing || e.defaultPrevented || document.querySelector('dialog[open]')) return;
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      const target = e.target instanceof HTMLElement ? e.target : null;
      const typing = !!target?.closest(
        'input, textarea, select, [contenteditable="true"], .cm-editor',
      );
      if (!dialog() && !libraryOpen() && !paletteOpen() && !studio.open()) {
        if (mod && !e.altKey && key === 'k') {
          e.preventDefault();
          setPaletteMode('all');
          setPaletteOpen(true);
          return;
        }
        if (mod && !e.altKey && key === 'p') {
          e.preventDefault();
          setPaletteMode(e.shiftKey ? 'all' : 'files');
          setPaletteOpen(true);
          return;
        }
        if (mod && !e.altKey && !e.shiftKey && key === 's') {
          e.preventDefault();
          void projects.flush();
          return;
        }
        if (mod && !e.altKey && !e.shiftKey && key === 'w') {
          if (projects.active()) {
            e.preventDefault();
            void projects.closeTab(projects.active());
          }
          return;
        }
        if (mod && !e.altKey && !e.shiftKey && key === 'o') {
          e.preventDefault();
          void showLibrary();
          return;
        }
        if (mod && e.shiftKey && !e.altKey && key === 'b') {
          e.preventDefault();
          if (projects.project()) void createPdf();
          return;
        }
        if (mod && !e.altKey && !e.shiftKey && key === 'b') {
          e.preventDefault();
          update({ sidebarOpen: !layout().sidebarOpen });
          return;
        }
        if (mod && e.shiftKey && !e.altKey && key === 'g') {
          e.preventDefault();
          setGitOpen(true);
          return;
        }
        if (
          mod &&
          e.shiftKey &&
          !e.altKey &&
          (key === 'n' || key === 'm') &&
          target?.closest('input, textarea, select, [contenteditable="true"]') &&
          !target.closest('.cm-editor')
        )
          return;
        if (mod && e.shiftKey && !e.altKey && key === 'n') {
          e.preventDefault();
          newChat();
          return;
        }
        if (mod && e.shiftKey && !e.altKey && key === 'm') {
          e.preventDefault();
          studio.setOpen(true);
          return;
        }
        if (mod && e.key === 'Tab') {
          e.preventDefault();
          cycleTabs(e.shiftKey ? -1 : 1);
          return;
        }
        if (e.key === '?' && !mod && !e.altKey && !typing) {
          e.preventDefault();
          setDialog('shortcuts');
          return;
        }
      }
      if (dialog() || libraryOpen() || paletteOpen() || studio.open()) return;
      if (mod && e.altKey) {
        if (['1', '2', '3', 'b'].includes(key)) e.preventDefault();
        if (e.key === '1') focusMode('source');
        if (e.key === '2') focusMode('pdf');
        if (e.key === '3') focusMode('split');
        if (key === 'b') update({ sidebarOpen: !layout().sidebarOpen });
      }
      if (e.key === 'F6') {
        e.preventDefault();
        const regions = [...document.querySelectorAll<HTMLElement>('[data-focus-region]')].filter(
          (el) => el.getClientRects().length,
        );
        const current = regions.findIndex(
          (el) => el === document.activeElement || el.contains(document.activeElement),
        );
        regions[(current + (e.shiftKey ? regions.length - 1 : 1)) % regions.length]?.focus();
      }
    };
    window.addEventListener('resize', handleResize);
    window.addEventListener('keydown', shortcuts);
    onCleanup(() => {
      unsubscribe?.();
      dragCleanup?.();
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('keydown', shortcuts);
    });
  });
  return (
    <div class="app-shell" classList={{ 'library-visible': libraryOpen() }} ref={shell}>
      <Show when={libraryOpen()}>
        <ProjectManager
          pending={projects.pending()}
          error={projects.error()}
          recovery={projects.recovery()}
          current={projects.project()?.name}
          onContinue={() => navigateLibrary(false)}
          onChoose={(choice) => void openProject(choice)}
          onOpen={async (projectId) => {
            const opened = await projects.choose({ projectId });
            if (opened) navigateLibrary(false);
          }}
          onRenameProject={async (projectId, name) => {
            if (!(await projects.saveSession())) return false;
            const result = await projects.command({ type: 'rename-project', projectId, name });
            return !!result?.ok;
          }}
          onDeleteProject={async (projectId, expectedPath) => {
            if (!(await projects.saveSession())) return false;
            const result = await projects.command({
              type: 'delete-project',
              projectId,
              expectedPath,
            });
            return !!result?.ok;
          }}
          onAppearance={() => setAppearanceOpen(true)}
          onMore={() => setDialog('projects')}
          onSettings={() => setDialog('settings')}
          onService={() => setDialog('service')}
          serviceLabel={
            service().state === 'ready'
              ? 'Local service ready'
              : service().state === 'starting'
                ? 'Local service starting'
                : 'Local service unavailable'
          }
        />
      </Show>
      <a
        class="skip-link"
        href="#source"
        onClick={(event) => {
          event.preventDefault();
          focusMode('source');
        }}
      >
        Skip to source
      </a>
      <header class="compact-bar">
        <BackToProjects />
        <nav aria-label="Workspace views">
          <button aria-pressed={effectiveMode() === 'source'} onClick={() => focusMode('source')}>
            Source
          </button>
          <button aria-pressed={effectiveMode() === 'pdf'} onClick={() => focusMode('pdf')}>
            PDF
          </button>
          <button
            aria-pressed={effectiveMode() === 'split'}
            disabled={narrow()}
            title={
              narrow() ? 'Split view needs a window at least 1100 pixels wide' : 'Show all panels'
            }
            onClick={() => focusMode('split')}
          >
            Split
          </button>
        </nav>
        <Show when={narrow() && projects.project()}>
          <IconButton label="Project files" icon="folder" onClick={() => setDialog('files')} />
          <IconButton
            label="Agent conversations"
            icon="chat"
            onClick={() => {
              update({ tab: 'chats' });
              setDialog('files');
            }}
          />
        </Show>
        <IconButton
          label="Command palette"
          icon="search"
          onClick={() => {
            setPaletteMode('all');
            setPaletteOpen(true);
          }}
        />
        <IconButton
          label="Check for updates"
          icon="update"
          onClick={() => {
            setDialog('updates');
            void updates.check();
          }}
        />
        <IconButton
          label="Workspace settings"
          icon="settings"
          onClick={() => setDialog('settings')}
        />
        <IconButton label="Appearance" icon="appearance" onClick={() => setAppearanceOpen(true)} />
      </header>
      <div class="workspace-grid" style={{ 'grid-template-columns': columns() }}>
        <Show when={sidebarVisible()}>
          <aside class="sidebar" aria-label="Project sidebar" tabIndex={-1} data-focus-region>
            <div class="sidebar-brand">
              <div class="wordmark">
                <LoomLogo />
              </div>
              <IconButton
                label="Collapse sidebar"
                icon="panel"
                onClick={() => update({ sidebarOpen: false })}
              />
            </div>
            <BackToProjects />
            <button
              class="project-selector"
              title="Your projects"
              onClick={() => void showLibrary()}
            >
              <span>
                {projects.project()?.name ?? (example() ? 'Example project' : 'No project open')}
              </span>
              <Icon name="down" />
            </button>
            <Show when={!projects.project()}>
              <div class="file-toolbar">
                <div class="tab-buttons" role="group" aria-label="Sidebar content">
                  <button
                    aria-pressed={layout().tab === 'files'}
                    classList={{ selected: layout().tab === 'files' }}
                    onClick={() => update({ tab: 'files' })}
                  >
                    <Icon name="folder" size={15} />
                    Files
                  </button>
                  <button
                    aria-pressed={layout().tab === 'chats'}
                    classList={{ selected: layout().tab === 'chats' }}
                    onClick={() => update({ tab: 'chats' })}
                  >
                    <Icon name="chat" size={15} />
                    Chats
                  </button>
                </div>
                <IconButton
                  label="Search example files"
                  icon="search"
                  active={searchOpen()}
                  onClick={() => {
                    setSearchOpen(!searchOpen());
                    if (searchOpen()) requestAnimationFrame(() => search?.focus());
                    else setQuery('');
                  }}
                />
                <IconButton
                  label={
                    layout().tab === 'files'
                      ? 'Open or create a project'
                      : 'New chat — availability'
                  }
                  icon="plus"
                  onClick={() => {
                    if (layout().tab === 'files') setDialog('projects');
                    else
                      showUnavailable(
                        'Agent conversations',
                        'Open a paper folder, then connect a local agent to start a conversation.',
                      );
                  }}
                />
              </div>
              <Show when={searchOpen()}>
                <div class="search-field">
                  <Icon name="search" />
                  <input
                    ref={search}
                    aria-label="Search example files"
                    placeholder="Search example files…"
                    value={query()}
                    onInput={(e) => setQuery(e.currentTarget.value)}
                  />
                  <Show when={query()}>
                    <IconButton
                      label="Clear file search"
                      icon="close"
                      onClick={() => {
                        setQuery('');
                        search.focus();
                      }}
                    />
                  </Show>
                </div>
              </Show>
              <div class="file-list" aria-live="polite">
                <Show
                  when={layout().tab === 'files'}
                  fallback={
                    <div class="sidebar-empty">
                      <Icon name="chat" />
                      <p>No conversations yet</p>
                      <span>Open a paper folder to start a conversation.</span>
                    </div>
                  }
                >
                  <Show
                    when={example()}
                    fallback={
                      <div class="sidebar-empty">
                        <Icon name="folder" />
                        <p>Your project starts here</p>
                        <span>Open or create a project to begin.</span>
                        <button class="text-button" onClick={showExample}>
                          View workspace example
                        </button>
                      </div>
                    }
                  >
                    <Show
                      when={'main.tex'.includes(query().toLowerCase())}
                      fallback={
                        <div class="sidebar-empty">
                          <p>No matching example files</p>
                          <button
                            class="text-button"
                            onClick={() => {
                              setQuery('');
                              search?.focus();
                            }}
                          >
                            Clear search
                          </button>
                        </div>
                      }
                    >
                      <button
                        class="file-row selected"
                        onClick={() => {
                          focusMode('split');
                          source?.focus();
                        }}
                      >
                        <Icon name="file" />
                        <span>main.tex</span>
                        <span class="file-badge">example</span>
                      </button>
                    </Show>
                  </Show>
                </Show>
              </div>
            </Show>
            <Show when={projects.project()}>
              <ProjectPanel
                agentWorking={assistantWorking()}
                onAttach={attachProjectFile}
                latex={latex}
                workspace={projects}
                chats={<AgentChats agent={agent} onConnect={agentConnect} onNewChat={newChat} />}
                onNewChat={newChat}
                onUpload={() => void uploadAgentFiles()}
                tab={layout().tab}
                onTabChange={(tab) => update({ tab })}
                onSettings={() => setDialog('projects')}
              />
            </Show>
            <Show when={!projects.project()}>
              <section class="outline">
                <button
                  class="outline-heading"
                  aria-expanded={layout().outlineOpen}
                  onClick={() => update({ outlineOpen: !layout().outlineOpen })}
                >
                  <span classList={{ rotated: !layout().outlineOpen }}>
                    <Icon name="down" size={16} />
                  </span>
                  Outline
                </button>
                <Show when={layout().outlineOpen}>
                  <Show
                    when={example()}
                    fallback={<p class="outline-empty">Sections will appear here.</p>}
                  >
                    <button
                      class="outline-item"
                      onClick={() => {
                        focusMode('source');
                        requestAnimationFrame(() =>
                          document.getElementById('line-19')?.scrollIntoView({ block: 'center' }),
                        );
                      }}
                    >
                      Introduction
                    </button>
                  </Show>
                </Show>
              </section>
            </Show>
            <footer class="sidebar-footer">
              <IconButton
                label="Check for updates"
                icon="update"
                onClick={() => {
                  setDialog('updates');
                  void updates.check();
                }}
              />
              <IconButton
                label="Workspace settings"
                icon="settings"
                onClick={() => setDialog('settings')}
              />
              <IconButton
                label="Appearance"
                icon="appearance"
                onClick={() => setAppearanceOpen(true)}
              />
            </footer>
          </aside>
          {separator('sidebar')}
        </Show>
        <Show when={sourceVisible()}>
          <main
            class="source-column"
            id="source"
            aria-label="Source workspace"
            tabIndex={-1}
            data-focus-region
            ref={source}
          >
            <div class="source-toolbar">
              <Show when={!sidebarVisible()}>
                <IconButton
                  label={narrow() ? 'Open project files' : 'Restore sidebar'}
                  icon="panel"
                  onClick={() => {
                    if (narrow()) setDialog('files');
                    else update({ sidebarOpen: true, mode: 'split' });
                  }}
                />
              </Show>
              <Show
                when={projects.project()}
                fallback={
                  <span class="source-tab">
                    <Icon name="file" />
                    <span>{example() ? 'main.tex' : 'Workspace'}</span>
                  </span>
                }
              >
                <div class="open-files" role="group" aria-label="Open files">
                  <div
                    class="document-tabs"
                    ref={observeTabs}
                    onWheel={(event) => {
                      if (event.ctrlKey || event.deltaX || !event.deltaY || !tabsOverflow()) return;
                      event.preventDefault();
                      event.currentTarget.scrollLeft +=
                        event.deltaY * (event.deltaMode === 1 ? 16 : 1);
                    }}
                  >
                    <For each={openTabs()}>
                      {(tab) => (
                        <div
                          class="document-tab-shell"
                          classList={{ active: projects.active() === tab.id }}
                        >
                          <button
                            class="document-tab"
                            classList={{ 'source-tab': projects.active() === tab.id }}
                            aria-label={tab.path}
                            title={tab.path}
                            aria-pressed={projects.active() === tab.id}
                            onClick={() => void projects.select(tab.id)}
                            onAuxClick={(event) => {
                              if (event.button === 1) {
                                event.preventDefault();
                                void projects.closeTab(tab.id);
                              }
                            }}
                          >
                            <Icon name="file" size={15} />
                            <span>{tab.label}</span>
                            <Show when={projects.isDirty(tab.id)}>
                              <span
                                class="tab-dirty"
                                title="Unsaved changes"
                                aria-label="Unsaved changes"
                              />
                            </Show>
                          </button>
                          <button
                            class="tab-close"
                            aria-label={`Close ${tab.path}`}
                            title="Close tab"
                            onClick={() => void projects.closeTab(tab.id)}
                          >
                            <Icon name="close" size={12} />
                          </button>
                        </div>
                      )}
                    </For>
                  </div>
                  <Show when={tabsOverflow()}>
                    <div class="tab-arrows">
                      <IconButton
                        label="Scroll tabs left"
                        icon="chevron"
                        disabled={!canScrollLeft()}
                        onClick={() =>
                          tabStrip.scrollBy({
                            left: -tabStrip.clientWidth * 0.8,
                            behavior: 'smooth',
                          })
                        }
                      />
                      <IconButton
                        label="Scroll tabs right"
                        icon="chevron"
                        disabled={!canScrollRight()}
                        onClick={() =>
                          tabStrip.scrollBy({
                            left: tabStrip.clientWidth * 0.8,
                            behavior: 'smooth',
                          })
                        }
                      />
                    </div>
                  </Show>
                  <Show when={openTabs().length > 1}>
                    <ActionMenu
                      label="All open files"
                      icon="list"
                      actions={openTabs().map((tab) => ({
                        label: tab.label,
                        icon: 'file',
                        run: () => void projects.select(tab.id),
                      }))}
                    />
                  </Show>
                </div>
                <div class="editor-actions">
                  <IconButton label="Save" icon="save" onClick={() => void projects.flush()} />
                  <IconButton
                    label="Find / replace"
                    icon="search"
                    onClick={() =>
                      document
                        .querySelector('.cm-editor')
                        ?.dispatchEvent(new CustomEvent('loom:find'))
                    }
                  />
                  <IconButton
                    label="Version history"
                    icon="history"
                    onClick={() => setHistoryOpen(true)}
                  />
                  <IconButton
                    label="Manuscript studio"
                    icon="science"
                    onClick={() => {
                      studio.setOpen(true);
                      studio.setTab('overview');
                    }}
                  />
                  <IconButton label="Project" icon="folder" onClick={() => setDialog('files')} />
                </div>
              </Show>
              <button
                ref={previewToggle}
                class="icon-button preview-toggle"
                aria-label={pdfVisible() ? 'Hide PDF preview' : 'Show PDF preview'}
                title={pdfVisible() ? 'Hide PDF preview' : 'Show PDF preview'}
                aria-pressed={pdfVisible()}
                aria-controls={pdfVisible() ? 'pdf-preview' : undefined}
                onClick={togglePreview}
              >
                <Icon name="preview" />
              </button>
              <Show when={projects.project()}>
                <button
                  class="text-button compile-source"
                  title={pdfLabel()}
                  disabled={buildBusy()}
                  onClick={() => void createPdf()}
                >
                  <Icon name="build" size={16} />
                  {pdfLabel()}
                </button>
                <Show when={latex.running() && !pdfVisible()}>
                  <button class="text-button" onClick={() => void latex.cancel()}>
                    Stop build
                  </button>
                </Show>
              </Show>
              <Show when={projects.project()}>
                <IconButton
                  label="References"
                  icon="bookOpen"
                  onClick={() => setReferencesOpen(true)}
                />
              </Show>
              <IconButton
                label="Open Git repository"
                icon="gitBranch"
                disabled={!projects.project() || example()}
                onClick={() => setGitOpen(true)}
              />
              <IconButton
                label="Scientific tools"
                icon="tools"
                disabled={!projects.project()}
                onClick={() => setDialog('tools')}
              />
            </div>
            <Show when={projects.error()}>
              <div role="alert" class="project-error">
                {projects.error()}
                <RecoveryAction />
              </div>
            </Show>
            <Show when={projects.file()?.conflict && projects.file()?.text !== null}>
              <section class="conflict-panel" aria-label="File conflict">
                <h3>External changes need review</h3>
                <p>Choose which version of {projects.file()?.path} to keep.</p>
                <ConflictComparison
                  local={(() => {
                    projects.editVersion();
                    return (
                      projects.live(projects.active())?.doc.getText('source').toString() ??
                      projects.file()?.text ??
                      ''
                    );
                  })()}
                  disk={projects.file()?.disk ?? null}
                />
                <button onClick={() => void resolveFile('local')}>
                  Keep local text · replace outside version
                </button>
                <button onClick={() => void resolveFile('disk')}>
                  Use disk version · replace your edits
                </button>
              </section>
            </Show>
            <Show when={projects.file()?.conflict && projects.file()?.text === null}>
              <section class="conflict-panel" aria-label="Asset conflict">
                <h3>This asset changed on disk</h3>
                <p>Loom cannot merge binary assets. Use the copy currently on disk to continue.</p>
                <button onClick={() => void resolveFile('disk')}>Reload asset</button>
              </section>
            </Show>
            <Show when={!pdfActivity() && latex.error()}>
              <div class="project-error" role="alert">
                {latex.error()}
                <button onClick={() => setDialog('build')}>PDF help</button>
              </div>
            </Show>
            <Show when={sampleHint()}>
              <div class="sample-writing-hint" role="status">
                <span>
                  <strong>Try a small change</strong> Edit a sentence and pause for the PDF to
                  update, or press {modKey}+Shift+B. Double-click the PDF to find the source.
                </span>
                <button class="text-button" onClick={() => setSampleHint(false)}>
                  Got it
                </button>
              </div>
            </Show>
            <div class="source-content">
              <Show when={reviewChange()}>
                {(change) => (
                  <AgentDiff
                    change={change()}
                    onClose={closeReview}
                    onKeep={() => void keepReview()}
                    onUndo={() => setUndoChanges([reviewSelection()!])}
                    disabled={agent.busy() || !!agent.state()?.running}
                  />
                )}
              </Show>
              <div class="source-editing" hidden={!!reviewChange()}>
                <Show
                  when={projects.project()}
                  fallback={
                    <>
                      <Show
                        when={example()}
                        fallback={
                          <EmptyState icon="file" title="A place for your next paper">
                            <p>Your source, assistant, and PDF, together.</p>
                            <p>Open your paper’s folder, or try an editable sample.</p>
                            <button class="primary-button" onClick={() => setDialog('projects')}>
                              Open or create project
                            </button>
                            <button
                              class="secondary-button"
                              disabled={projects.pending()}
                              onClick={() => void openProject('sample', true)}
                            >
                              {projects.pending() ? 'Opening sample…' : 'Try a sample paper'}
                            </button>
                          </EmptyState>
                        }
                      >
                        <div
                          class="code-view"
                          role="region"
                          aria-label="Read-only LaTeX example"
                          tabIndex={0}
                        >
                          <For each={exampleSource.split('\n')}>
                            {(line, i) => (
                              <div class="code-line" id={`line-${i()}`}>
                                <span class="line-number" aria-hidden="true">
                                  {i() + 1}
                                </span>
                                <code>
                                  <For each={tokenize(line)}>
                                    {(token) => <span class={token.kind}>{token.text}</span>}
                                  </For>
                                  {line === '' ? ' ' : ''}
                                </code>
                              </div>
                            )}
                          </For>
                        </div>
                      </Show>
                    </>
                  }
                >
                  <Show
                    when={projects.file()}
                    fallback={
                      <EmptyState icon="file" title="Your project is ready">
                        <p>Choose the new-file icon in Files to create your first source file.</p>
                        <button class="secondary-button" onClick={() => void projects.newFile()}>
                          New file
                        </button>
                      </EmptyState>
                    }
                  >
                    <Show
                      when={projects.file()?.text !== null}
                      fallback={
                        <EmptyState icon="file" title="Project asset">
                          <p>
                            This asset stays in its original format. Text editing is unavailable.
                          </p>
                        </EmptyState>
                      }
                    >
                      <Show when={projects.loading()}>
                        <p role="status">Loading source and recovery state…</p>
                      </Show>
                      <SourceEditor
                        preferences={appearance.value()}
                        workspace={projects}
                        latex={latex}
                        manuscript={studio}
                        onStats={setDocStats}
                      />
                    </Show>
                  </Show>
                </Show>
              </div>
            </div>
            <div class="editor-statusbar">
              <span class="readonly-label" role="status">
                {projects.project()
                  ? !projects.file()
                    ? 'No file selected'
                    : projects.file()?.text === null
                      ? 'Asset · read only'
                      : projects.saved()
                        ? 'Saved to disk'
                        : projects.file()?.conflict
                          ? 'Conflict · review required'
                          : 'Unsaved · recovery pending'
                  : example()
                    ? 'Example · read only'
                    : 'Open a paper to begin'}
              </span>
              <Show when={projects.file()}>
                <span class="document-path" title={projects.file()?.path}>
                  {projects.file()?.path}
                </span>
              </Show>
              <Show when={docStats()}>
                {(stats) => (
                  <span
                    class="document-stats"
                    title="Approximate prose words; LaTeX commands and comments are excluded"
                  >
                    {stats().selectionCharacters
                      ? `${stats().selectionWords.toLocaleString()} selected`
                      : `${stats().words.toLocaleString()} words · ${stats().readingMinutes || 1} min`}
                  </span>
                )}
              </Show>
              <button
                type="button"
                class="text-button chat-visibility"
                aria-controls="agent-panel"
                aria-expanded={!agent.hidden()}
                onClick={() => agent.setHidden(!agent.hidden())}
              >
                {agent.hidden()
                  ? agent.state()?.permissions.length || agent.state()?.questions.length
                    ? 'Show chat · Reply needed'
                    : agent.state()?.running
                      ? 'Show chat · Working'
                      : 'Show chat'
                  : 'Hide chat'}
              </button>
            </div>
            <Show when={!agent.hidden()}>
              <AgentImagePreview agent={agent} />
            </Show>
            <div
              id="agent-panel"
              hidden={agent.hidden()}
              class="agent-workspace-panel"
              classList={{ expanded: agent.open() }}
              style={{ '--chat-height': `${chatHeight()}%` }}
            >
              <Show when={agent.open()}>
                <button
                  class="agent-panel-grip"
                  aria-label="Resize conversation"
                  title="Drag to resize · Arrow keys to adjust"
                  onKeyDown={(event) => {
                    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
                      event.preventDefault();
                      resizeChat(chatHeight() + (event.key === 'ArrowUp' ? 4 : -4));
                    }
                  }}
                  onClick={(event) => {
                    if (event.detail === 0) resizeChat(chatHeight() + 4);
                  }}
                  onPointerDown={(event) => event.currentTarget.setPointerCapture(event.pointerId)}
                  onPointerMove={(event) => {
                    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
                    const bounds = event.currentTarget
                      .closest('.source-column')!
                      .getBoundingClientRect();
                    resizeChat(((bounds.bottom - event.clientY) / bounds.height) * 100);
                  }}
                  onPointerUp={(event) =>
                    event.currentTarget.releasePointerCapture(event.pointerId)
                  }
                />
              </Show>
              <AgentConversation agent={agent} onNewChat={newChat} />
              <AgentChanges
                agent={agent}
                onPreview={previewChange()}
                onSelect={selectReview}
                onClose={closeReview}
                undo={undoChanges()}
                onUndoChange={setUndoChanges}
              />
              <div class="composer-area">
                <AgentComposer agent={agent} onConnect={agentConnect} onNewChat={newChat} />
              </div>
            </div>
          </main>
        </Show>
        <Show when={sourceVisible() && pdfVisible()}>{separator('pdf')}</Show>
        <Show when={pdfVisible()}>
          <section
            class="pdf-column"
            id="pdf-preview"
            aria-label="PDF preview"
            tabIndex={-1}
            data-focus-region
            ref={pdf}
          >
            <div class="pdf-toolbar">
              <button
                class="build-status"
                onClick={() => (projects.project() ? setDialog('build') : setDialog('projects'))}
              >
                <Icon
                  name={
                    pdfActivity()
                      ? 'refresh'
                      : !issue() && latex.state()?.successful
                        ? 'check'
                        : 'info'
                  }
                  size={17}
                />
                <span>
                  {example()
                    ? 'Example preview'
                    : (pdfActivity() ?? pdfStatus(latex.state(), latex.stale()))}
                </span>
                <Icon name="down" size={14} />
              </button>
              <div class="pdf-actions">
                <Show when={latex.running()}>
                  <button class="pdf-stop" onClick={() => void latex.cancel()}>
                    Stop
                  </button>
                </Show>
                <IconButton
                  label={effectiveMode() === 'pdf' ? 'Return to workspace' : 'Focus PDF'}
                  icon="expand"
                  onClick={() => focusMode(effectiveMode() === 'pdf' ? 'split' : 'pdf')}
                />
                <IconButton
                  label="Download PDF"
                  disabled={!latex.state()?.successful}
                  icon="download"
                  onClick={() => void latex.exportPdf()}
                />
                <IconButton label="Hide PDF panel" icon="close" onClick={togglePreview} />
              </div>
            </div>
            <Show when={visiblePdfIssue()}>
              {(problem) => (
                <BuildFeedback
                  issue={problem()}
                  busy={projects.pending() || latex.busy()}
                  retained={!!latex.state()?.successful}
                  onAction={recoverPdf}
                  onDetails={() => setDialog('build')}
                  onAskAgent={() => {
                    const problem = issue();
                    const instruction =
                      'Fix this error. Use the build diagnostics and source context, explain the likely cause before editing, and preserve unrelated writing.';
                    const previous = agent.draft().trim();
                    const draft = [
                      previous,
                      instruction,
                      problem && `Current build guidance: ${problem.title}. ${problem.detail}`,
                    ]
                      .filter(Boolean)
                      .join('\n\n');
                    if (draft.length > 50000) {
                      setNotice('Shorten your draft before adding a fix request.');
                      return;
                    }
                    agent.setDraft(draft);
                    agent.setFixDraft(true);
                    if (!sourceVisible()) focusMode('source');
                    agent.setOpen(true);
                    setNotice(
                      'Build error added to the assistant draft. Review it before sending.',
                    );
                    afterLayout(() =>
                      document.querySelector<HTMLTextAreaElement>('.agent-prompt')?.focus(),
                    );
                  }}
                  onDismiss={() => {
                    setDismissedPdfIssue(pdfIssueKey());
                    pdf?.querySelector<HTMLButtonElement>('.build-status')?.focus();
                  }}
                />
              )}
            </Show>
            <Show
              when={projects.project() && latex.state()?.successful}
              fallback={
                <>
                  <div class="pdf-scroll">
                    <Show
                      when={example()}
                      fallback={
                        <Show when={!visiblePdfIssue()}>
                          <EmptyState
                            icon="file"
                            title={
                              assistantWorking()
                                ? 'Waiting for the assistant'
                                : pdfActivity()
                                  ? 'Your PDF is on its way'
                                  : 'See your paper as a PDF'
                            }
                          >
                            <p>
                              {assistantWorking()
                                ? 'You can keep writing while the assistant works.'
                                : pdfActivity()
                                  ? 'You can keep writing while Loom prepares your paper.'
                                  : projects.project()
                                    ? 'Your paper is ready. Create its PDF to read, check and share it.'
                                    : 'Open a paper to see its pages here.'}
                            </p>
                            <Show when={!pdfActivity()}>
                              <button
                                class="primary-button"
                                disabled={latex.busy()}
                                onClick={() =>
                                  projects.project() ? void createPdf() : setDialog('projects')
                                }
                              >
                                {projects.project() ? pdfLabel() : 'Open a paper'}
                              </button>
                            </Show>
                          </EmptyState>
                        </Show>
                      }
                    >
                      <div class="paper" aria-label="Static example paper, not a compiled PDF">
                        <div class="paper-title">Untitled</div>
                        <div class="paper-author">Loom Example</div>
                        <div class="paper-date">Reference manuscript</div>
                        <div class="paper-section">1 &nbsp; Introduction</div>
                        <div class="paper-page">1</div>
                      </div>
                      <p class="paper-disclaimer">Static layout reference · not compiled</p>
                    </Show>
                  </div>
                </>
              }
            >
              <Show when={!pdfActivity()}>
                <div class="pdf-build-freshness" role="status">
                  {latex.stale()
                    ? 'Your latest changes are not in this PDF yet'
                    : 'Up to date with your writing'}
                  <Show when={latex.stale()}>
                    <button disabled={latex.busy()} onClick={() => void createPdf()}>
                      {pdfLabel()}
                    </button>
                  </Show>
                </div>
              </Show>
              <PdfViewer
                latex={latex}
                studio={studio}
                position={pdfPosition()}
                savePosition={setPdfPosition}
                onComments={() => {
                  studio.setTab('review');
                }}
                onSource={() => {
                  if (narrow()) focusMode('source');
                }}
              />
            </Show>
          </section>
        </Show>
      </div>
      <footer class="workspace-statusbar">
        <button
          class="status-button palette-hint"
          aria-label="Open command palette"
          onClick={() => {
            setPaletteMode('all');
            setPaletteOpen(true);
          }}
        >
          <Icon name="search" size={13} /> Commands{' '}
          <kbd>{navigator.platform.includes('Mac') ? '⌘ K' : 'Ctrl + K'}</kbd>
        </button>
        <span class="workspace-origin">
          {example()
            ? 'Synthetic example · no files on disk'
            : 'Source stays in your project folder'}
        </span>
        <div class="notice-slot">
          <Show when={notice()}>
            <div
              class="notice"
              role="status"
              title={notice()}
              onPointerEnter={() => setNoticePaused(true)}
              onPointerLeave={() => setNoticePaused(false)}
              onFocusIn={() => setNoticePaused(true)}
              onFocusOut={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget as Node | null))
                  setNoticePaused(false);
              }}
            >
              <span>{notice()}</span>
              <IconButton label="Dismiss notification" icon="close" onClick={() => setNotice('')} />
            </div>
          </Show>
        </div>
        <Show when={projects.project()}>
          <button
            class="status-button save-status"
            classList={{ 'save-error': !!projects.error() }}
            title={projects.error() || 'Saved in your project folder'}
            onClick={() => {
              if (projects.error()) {
                if (projects.recovery()) projects.recovery()?.run();
                else focusMode('source');
              } else setDialog('settings');
            }}
          >
            <Icon
              name={projects.error() ? 'warning' : projects.saved() ? 'check' : 'save'}
              size={14}
            />
            {projects.error()
              ? (projects.recovery()?.label ?? 'Review issue')
              : projects.file()?.conflict
                ? 'Conflict · review'
                : projects.saved()
                  ? 'Saved'
                  : 'Saving…'}
          </button>
        </Show>
        <Show
          when={
            !updates.state()?.skipped &&
            (updates.state()?.phase === 'available' ||
              updates.state()?.phase === 'downloading' ||
              updates.state()?.phase === 'ready')
          }
        >
          <button
            class="status-button update-status"
            onClick={() => setDialog('updates')}
            title="Open update center"
          >
            <Icon name={updates.state()?.phase === 'ready' ? 'check' : 'update'} size={14} />
            {updates.state()?.phase === 'ready'
              ? 'Restart to update'
              : updates.state()?.phase === 'downloading'
                ? `Updating ${Math.round(updates.state()?.progress ?? 0)}%`
                : updates.state()?.skipped
                  ? 'Update available'
                  : `Update ${updates.state()?.latestVersion} available`}
          </button>
        </Show>
        <button class="status-button" onClick={() => setDialog('service')}>
          <span class="status-dot" classList={{ ready: service().state === 'ready' }} />
          {service().state === 'ready'
            ? 'Local service ready'
            : service().state === 'starting'
              ? 'Local service starting'
              : 'Local service unavailable'}
        </button>
        <button
          class="status-button"
          disabled={!projects.project() || example()}
          onClick={() => setGitOpen(true)}
          title={example() ? 'Git is unavailable for the synthetic example.' : undefined}
        >
          <Icon name="gitBranch" size={14} />
          {gitStatus()?.repository
            ? `Git · ${gitStatus()?.branch ?? 'detached'}${gitStatus()?.files.length ? ` · ${gitStatus()?.files.length} changed` : ''}`
            : 'Git'}
        </button>
      </footer>
      <AppearanceDialog
        open={appearanceOpen()}
        onClose={() => setAppearanceOpen(false)}
        appearance={appearance}
      />
      <GitWorkspace
        projectId={() => projects.project()?.id}
        open={gitOpen}
        onClose={() => setGitOpen(false)}
        beforeMutation={async () => Boolean(await projects.flushPending())}
        onCloned={async () => {
          await projects.command({ type: 'current' });
        }}
        onStatus={setGitStatus}
        onPreparePublication={() => {
          const starter =
            'Help adapt this manuscript for the journal or conference instructions I will provide. First inspect the instructions and relevant project files, explain proposed changes, and prepare an editable revision. Preserve scientific claims and source assets; do not send or commit changes automatically. I will review all edits and compile the result.';
          const previous = agent.draft().trim();
          agent.setDraft(previous ? `${previous}\n\n${starter}` : starter);
          agent.setOpen(true);
        }}
        onSelectPath={async (path) => {
          const file = projects
            .project()
            ?.files.find((entry) => entry.path === path && !entry.deleted);
          if (file) {
            await projects.select(file.id);
            await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
            document.querySelector<HTMLElement>('.cm-content')?.focus();
          }
        }}
      />
      <AgentConnections
        agent={agent}
        open={connectionsOpen()}
        onClose={() => {
          setConnectionsOpen(false);
          setNewChatProject(null);
        }}
        onConnected={() => {
          if (newChatProject() !== projects.project()?.id) return;
          setNewChatProject(null);
          setConnectionsOpen(false);
          newChat();
        }}
        onOpenProject={() => {
          setNewChatProject(null);
          setConnectionsOpen(false);
          setDialog('projects');
        }}
      />

      <HistoryDialog
        open={historyOpen()}
        projectId={() => projects.project()?.id}
        onClose={() => setHistoryOpen(false)}
        beforeRestore={() => projects.flushPending()}
        onRestored={async () => {
          const active = projects.active();
          if (active) await projects.reload(active);
          await projects.command({ type: 'refresh' });
        }}
        report={setNotice}
      />
      <References
        open={referencesOpen()}
        onClose={() => setReferencesOpen(false)}
        projects={projects}
        agent={agent}
        report={setNotice}
      />
      <ManuscriptStudio
        studio={studio}
        projects={projects}
        latex={latex}
        onClose={() => studio.setOpen(false)}
        onLocate={(path, line, column) => void latex.locate({ path, line, column })}
        onReferences={() => {
          studio.setOpen(false);
          setReferencesOpen(true);
        }}
        onCreatePdf={() => void createPdf(false)}
        askAgent={(instruction) => {
          const previous = agent.draft().trim();
          agent.setDraft(previous ? `${previous}\n\n${instruction}` : instruction);
          agent.setOpen(true);
          studio.setOpen(false);
          setNotice('Manuscript request added to the assistant draft. Review it before sending.');
        }}
      />
      <BuildDialog
        open={dialog() === 'build'}
        onClose={() => setDialog(null)}
        workspace={projects}
        latex={latex}
        forceMainChoice={chooseMain()}
        onMainChosen={() => setChooseMain(false)}
        onCreatePdf={() => void createPdf(false)}
        onOpenPaperFolder={() => void openProject('main-folder', true)}
        onFiles={() => setDialog('files')}
        onManifest={() => void studio.exportFile('manifest')}
      />
      <Modal
        open={dialog() === 'projects'}
        title="Projects"
        icon="folder"
        onClose={() => setDialog(null)}
      >
        <button class="text-button" onClick={() => void showLibrary()}>
          Your projects
        </button>
        <p class="muted">Open an existing manuscript or start with a clean LaTeX project.</p>
        <Show when={example()}>
          <p>The workspace example is read-only. Open or create a project to edit files.</p>
        </Show>
        <button
          class="sample-paper-entry"
          disabled={projects.pending()}
          onClick={() => void openProject('sample', true)}
        >
          <Icon name="file" size={25} />
          <span>
            <strong>Try a sample paper</strong>
            <small>Edit a sentence and see it in the PDF. No folder selection needed.</small>
          </span>
          <Icon name="chevron" size={18} />
        </button>
        <div class="project-choices">
          <button
            aria-label="Open folder"
            disabled={projects.pending()}
            onClick={() => void openProject('open')}
          >
            <Icon name="folder" size={22} />
            <span>
              Open folder<small>Work with your existing files</small>
            </span>
          </button>
          <button
            aria-label="Create project"
            disabled={projects.pending()}
            onClick={() => void openProject('create')}
          >
            <Icon name="plus" size={22} />
            <span>
              Create project<small>Start with an article template</small>
            </span>
          </button>
          <button
            aria-label="Import folder"
            disabled={projects.pending()}
            onClick={() => void openProject('import-folder')}
          >
            <Icon name="download" size={22} />
            <span>
              Import folder<small>Create a separate copy</small>
            </span>
          </button>
          <button
            aria-label="Import ZIP"
            disabled={projects.pending()}
            onClick={() => void openProject('import-zip')}
          >
            <Icon name="file" size={22} />
            <span>
              Import ZIP<small>Unpack into a new folder</small>
            </span>
          </button>
        </div>
        <div class="project-clone">
          <label class="project-clone-field">
            Clone a Git repository
            <input
              aria-label="Repository URL to clone"
              value={cloneUrl()}
              maxLength={2000}
              placeholder="HTTPS, SSH, or local file URL"
              disabled={cloneBusy()}
              onInput={(event) => setCloneUrl(event.currentTarget.value)}
            />
            <small>Uses your configured Git credential helper or SSH key.</small>
          </label>
          <button
            class="secondary-button"
            aria-label="Clone repository"
            disabled={cloneBusy() || !cloneUrl().trim()}
            onClick={() => void cloneFromChooser()}
          >
            {cloneBusy() ? 'Cloning…' : 'Choose location and clone'}
          </button>
        </div>
        <Show when={cloneError()}>
          <p class="inline-error" role="alert">
            {cloneError()}
          </p>
        </Show>
        <details class="sample-library">
          <summary>More sample papers</summary>
          <div class="project-choices">
            <For
              each={
                [
                  [
                    'sample-multi-file-bibliography',
                    'Multi-file paper with bibliography',
                    'Edit sections and citations, then build with Biber',
                  ],
                  ['sample-biber', 'Paper with references', 'A bibliography using Biber'],
                  ['sample-bibtex', 'Another reference format', 'A bibliography using BibTeX'],
                  [
                    'sample-ambiguous',
                    'Choose between two papers',
                    'Practice choosing a main document',
                  ],
                  ['sample-broken', 'Practice fixing an error', 'See a source-linked explanation'],
                  ['sample-missing-package', 'Missing package example', 'See setup guidance'],
                ] as const
              }
            >
              {([choice, title, detail]) => (
                <button
                  disabled={projects.pending()}
                  onClick={() => void openProject(choice, true)}
                >
                  <Icon name="file" size={22} />
                  <span>
                    {title}
                    <small>{detail}</small>
                  </span>
                </button>
              )}
            </For>
          </div>
          <p class="muted">
            Each sample is your own editable copy. Reopening it keeps your changes.
          </p>
        </details>
        <div class="project-picker-status" role="status">
          {projects.pending()
            ? 'Waiting for project selection…'
            : 'Source and assets stay in ordinary folders.'}
        </div>
        <Show when={projects.error()}>
          <p class="inline-error" role="alert">
            {projects.error()} <RecoveryAction />
          </p>
        </Show>
        <Show when={projects.project()}>
          <div class="project-summary">
            <Icon name="folder" size={21} />
            <div>
              <strong>{projects.project()?.name}</strong>
              <p class="project-root">
                Main document:{' '}
                {projects.project()?.files.find((file) => file.id === projects.project()?.rootId)
                  ?.path ?? 'Choose a main document in PDF settings'}
              </p>
            </div>
            <span>{projects.project()?.files.filter((file) => !file.deleted).length} files</span>
          </div>
          <button class="secondary-button" onClick={() => setDialog('settings')}>
            Editor preferences
          </button>
        </Show>
      </Modal>
      <Modal
        open={dialog() === 'files'}
        title="Project files"
        icon="folder"
        onClose={() => setDialog(null)}
      >
        <div class="navigator-heading">
          <span>{projects.project()?.name}</span>
          <button class="text-button" onClick={() => setDialog('projects')}>
            Project settings
          </button>
        </div>
        <Show when={dialog() === 'files' && projects.project()}>
          <div class="file-navigation">
            <ProjectPanel
              agentWorking={assistantWorking()}
              onAttach={attachProjectFile}
              latex={latex}
              workspace={projects}
              chats={
                <AgentChats
                  agent={agent}
                  onNewChat={() => {
                    setDialog(null);
                    newChat();
                  }}
                  onConnect={() => {
                    setDialog(null);
                    agentConnect();
                  }}
                  onSelect={() => setDialog(null)}
                />
              }
              onNewChat={() => {
                setDialog(null);
                newChat();
              }}
              onUpload={() => {
                setDialog(null);
                void uploadAgentFiles();
              }}
              onNavigate={() => setDialog(null)}
              onSettings={() => setDialog('projects')}
            />
          </div>
        </Show>
      </Modal>
      <Modal
        title={
          dialog() === 'flow'
            ? 'Flow diagram'
            : dialog() === 'tools'
              ? 'Scientific tools'
              : dialog() === 'settings'
                ? 'Workspace settings'
                : dialog() === 'updates'
                  ? 'Updates'
                  : dialog() === 'about'
                    ? 'About Loom'
                    : dialog() === 'service'
                      ? 'Desktop service'
                      : dialog() === 'shortcuts'
                        ? 'Keyboard shortcuts'
                        : availability().title
        }
        open={
          dialog() !== null &&
          dialog() !== 'projects' &&
          dialog() !== 'files' &&
          dialog() !== 'build'
        }
        onClose={() => setDialog(null)}
      >
        <Show when={dialog() === 'flow'}>
          <FlowEditor projects={projects} close={() => setDialog(null)} />
        </Show>
        <Show when={dialog() === 'availability'}>
          <p>{availability().detail}</p>
          <button class="primary-button" onClick={() => setDialog(null)}>
            Back to workspace
          </button>
        </Show>
        <Show when={dialog() === 'updates'}>
          <UpdatesPanel updates={updates} beforeInstall={beforeInstall} />
        </Show>
        <Show when={dialog() === 'about'}>
          <AboutPanel
            updates={updates}
            onUpdates={() => setDialog('updates')}
            onDiagnostics={() => void window.loom?.openDiagnostics()}
          />
        </Show>
        <Show when={dialog() === 'shortcuts'}>
          <dl class="shortcut-list">
            <div>
              <dt>
                <kbd>{modKey}</kbd> <kbd>K</kbd>
              </dt>
              <dd>Command palette</dd>
            </div>
            <div>
              <dt>
                <kbd>{modKey}</kbd> <kbd>P</kbd>
              </dt>
              <dd>Open file</dd>
            </div>
            <div>
              <dt>
                <kbd>{modKey}</kbd> <kbd>S</kbd>
              </dt>
              <dd>Save current file</dd>
            </div>
            <div>
              <dt>
                <kbd>{modKey}</kbd> <kbd>W</kbd>
              </dt>
              <dd>Close current tab</dd>
            </div>
            <div>
              <dt>
                <kbd>{modKey}</kbd> <kbd>B</kbd>
              </dt>
              <dd>Toggle sidebar</dd>
            </div>
            <div>
              <dt>
                <kbd>{modKey}</kbd> <kbd>Shift</kbd> <kbd>B</kbd>
              </dt>
              <dd>Create or update PDF</dd>
            </div>
            <div>
              <dt>
                <kbd>{modKey}</kbd> <kbd>O</kbd>
              </dt>
              <dd>Open project library</dd>
            </div>
            <div>
              <dt>
                <kbd>{modKey}</kbd> <kbd>Shift</kbd> <kbd>G</kbd>
              </dt>
              <dd>Review Git changes</dd>
            </div>
            <div>
              <dt>
                <kbd>{modKey}</kbd> <kbd>Shift</kbd> <kbd>N</kbd>
              </dt>
              <dd>New agent conversation</dd>
            </div>
            <div>
              <dt>
                <kbd>{modKey}</kbd> <kbd>Shift</kbd> <kbd>M</kbd>
              </dt>
              <dd>Manuscript studio</dd>
            </div>
            <div>
              <dt>
                <kbd>{modKey}</kbd> <kbd>Shift</kbd> <kbd>F</kbd>
              </dt>
              <dd>Format the current file</dd>
            </div>
            <div>
              <dt>
                <kbd>{modKey}</kbd> <kbd>Alt</kbd> <kbd>1</kbd> / <kbd>2</kbd> / <kbd>3</kbd>
              </dt>
              <dd>Focus source, PDF or split view</dd>
            </div>
            <div>
              <dt>
                <kbd>F6</kbd> / <kbd>Shift</kbd> <kbd>F6</kbd>
              </dt>
              <dd>Move focus between panels</dd>
            </div>
            <div>
              <dt>
                <kbd>Ctrl</kbd> <kbd>Tab</kbd>
              </dt>
              <dd>Switch to the next open file</dd>
            </div>
            <div>
              <dt>
                <kbd>?</kbd>
              </dt>
              <dd>Open this shortcut sheet</dd>
            </div>
          </dl>
          <p class="help-text">
            On macOS use ⌘ in place of Ctrl. Single-letter shortcuts pause while typing in the
            editor or a field.
          </p>
        </Show>
        <Show when={dialog() === 'tools' && projects.project()}>
          <section class="dialog-section">
            <button class="secondary-button" onClick={() => setDialog('flow')}>
              Create or edit a TikZ flow diagram
            </button>
            <h3>Find citations</h3>
            <p>Search project references, arXiv and your local Zotero library.</p>
            <button
              class="secondary-button"
              onClick={() => {
                setDialog(null);
                setReferencesOpen(true);
              }}
            >
              References
            </button>
          </section>
        </Show>
        <Show when={dialog() === 'tools' && projects.project()}>
          <section class="dialog-section scientific-tools">
            <h3>Draft with the assistant</h3>
            <p>
              Choose a task to start an editable request. Loom includes selected text if no passage
              is attached. Review the draft before sending.
            </p>
            <div class="button-row">
              <button
                class="secondary-button"
                onClick={() =>
                  prepareScientificRequest(
                    'Convert the attached image into editable LaTeX, or TikZ for a suitable diagram. Identify uncertain marks or interpretations and ask me to clarify before inserting them. Ask where to insert it if I have not specified a location. Preserve the original image and existing assets; use project-relative paths. Explain any required packages and labels. A successful build does not establish scientific correctness.',
                    agent.attachments().some((path) => imageMime(path))
                      ? 'Request prepared. Review the draft and attached image before sending.'
                      : 'Request prepared. Attach an image and review the draft before sending.',
                  )
                }
              >
                <strong>Convert image</strong>
                <small>Turn an image into LaTeX or TikZ</small>
              </button>
              <button
                class="secondary-button"
                onClick={() =>
                  prepareScientificRequest(
                    'Help revise the equation or notation in manuscript context. Ask me for the old and new notation and the intended scope if I have not specified them. Preserve unrelated writing and make changes inspectable.',
                    'Notation request added to the assistant draft. Review it before sending.',
                  )
                }
              >
                <strong>Revise notation</strong>
                <small>Update symbols and equations</small>
              </button>
              <button
                class="secondary-button"
                onClick={() =>
                  prepareScientificRequest(
                    'Help create or revise the requested table or figure, caption and label in editable LaTeX. Ask for missing details rather than inventing data. Preserve existing assets and use project-relative paths.',
                    'Table or figure request added to the assistant draft. Review it before sending.',
                  )
                }
              >
                <strong>Table or figure</strong>
                <small>Draft a caption, label and source</small>
              </button>
            </div>
          </section>
        </Show>
        <Show when={dialog() === 'tools' && projects.project()}>
          <div class="settings-section">
            <h3>Source and PDF</h3>
            <div class="button-row">
              <button class="secondary-button" onClick={() => setDialog('build')}>
                PDF settings
              </button>
              <button
                class="secondary-button"
                onClick={() => {
                  setDialog(null);
                  void latex.forward();
                  if (narrow()) focusMode('pdf');
                  else update({ pdfOpen: true });
                }}
              >
                Show in PDF
              </button>
              <button
                class="secondary-button"
                onClick={() => {
                  setDialog(null);
                  requestAnimationFrame(() =>
                    document
                      .querySelector('.cm-editor')
                      ?.dispatchEvent(new CustomEvent('loom:definition')),
                  );
                }}
              >
                Go to definition · F12
              </button>
              <button
                class="secondary-button"
                onClick={() => {
                  setDialog(null);
                  requestAnimationFrame(() =>
                    document
                      .querySelector('.cm-editor')
                      ?.dispatchEvent(new CustomEvent('loom:complete')),
                  );
                }}
              >
                Complete at cursor · Ctrl Space
              </button>
            </div>
            <p class="muted">{latex.languageStatus()}</p>
          </div>
        </Show>
        <Show when={dialog() === 'settings'}>
          <section class="settings-section">
            <h3>Source editor</h3>
            <Show
              when={projects.project()}
              fallback={
                <p class="muted">
                  Open a project to set its font size, line wrapping and PDF build options.
                  <button
                    class="text-button"
                    onClick={() => {
                      setDialog(null);
                      showExample();
                    }}
                  >
                    Load read-only example
                  </button>
                </p>
              }
            >
              <label class="range-row">
                Font size{' '}
                <input
                  aria-label="Editor font size"
                  type="range"
                  min="11"
                  max="24"
                  value={projects.font()}
                  onInput={(event) => projects.setFont(Number(event.currentTarget.value))}
                />
                <output>{projects.font()}px</output>
              </label>
              <label class="check-row">
                <input
                  type="checkbox"
                  checked={projects.wrap()}
                  onChange={(event) => projects.setWrap(event.currentTarget.checked)}
                />
                Wrap source lines
              </label>

              <button class="secondary-button" onClick={() => setDialog('build')}>
                PDF build settings
              </button>
            </Show>
            <For each={['numbers', 'highlight'] as const}>
              {(key) => (
                <label class="check-row">
                  <input
                    type="checkbox"
                    checked={appearance.value()[key]}
                    onChange={(e) => appearance.update({ [key]: e.currentTarget.checked })}
                  />
                  {key === 'numbers' ? 'Show line numbers' : 'Highlight the current line'}
                </label>
              )}
            </For>
            <button
              class="text-button"
              onClick={() => {
                setDialog(null);
                setAppearanceOpen(true);
              }}
            >
              Appearance and typography
            </button>
            <Show when={appearance.error()}>
              <p role="alert">{appearance.error()}</p>
            </Show>
          </section>
          <section class="dialog-section">
            <h3>Agent</h3>
            <p>Use a local agent with this paper.</p>
            <button
              class="secondary-button"
              onClick={() => {
                setDialog(null);
                agentConnect();
              }}
            >
              Manage connections…
            </button>
            <button
              class="text-button"
              onClick={() => {
                setDialog(null);
                openReview();
              }}
              disabled={!pendingChanges(agent).length}
            >
              Merge Changes
            </button>
          </section>
          <div class="settings-section">
            <h3>View</h3>
            <div class="view-buttons">
              <button
                onClick={() => {
                  focusMode('source');
                  setDialog(null);
                }}
              >
                Source <kbd>Ctrl Alt 1</kbd>
              </button>
              <button
                onClick={() => {
                  focusMode('pdf');
                  setDialog(null);
                }}
              >
                PDF <kbd>Ctrl Alt 2</kbd>
              </button>
              <button
                disabled={narrow()}
                title={narrow() ? 'Widen the window to at least 1100px' : 'Show split view'}
                onClick={() => {
                  focusMode('split');
                  setDialog(null);
                }}
              >
                Split <kbd>Ctrl Alt 3</kbd>
              </button>
            </div>
            <Show when={narrow()}>
              <p class="help-text">
                This window uses a focused view. Widen it to 1100px for all three columns.
              </p>
            </Show>
            <Show
              when={!narrow()}
              fallback={
                <button class="secondary-button" onClick={() => setDialog('files')}>
                  Open project files
                </button>
              }
            >
              <label class="check-row">
                <input
                  type="checkbox"
                  checked={layout().sidebarOpen}
                  onChange={(e) => update({ sidebarOpen: e.currentTarget.checked })}
                />
                Show sidebar in split view
              </label>
            </Show>
            <label class="check-row">
              <input
                type="checkbox"
                checked={layout().pdfOpen}
                onChange={(e) => update({ pdfOpen: e.currentTarget.checked })}
              />
              Show PDF in split view
            </label>
          </div>
          <div class="settings-section">
            <h3>Panel widths</h3>
            <label class="range-row">
              Sidebar{' '}
              <input
                aria-label="Sidebar width"
                type="range"
                min="18"
                max="38"
                value={layout().sidebar}
                onInput={(e) => resize('sidebar', Number(e.currentTarget.value) - layout().sidebar)}
              />
              <output>{Math.round(layout().sidebar)}%</output>
            </label>
            <label class="range-row">
              PDF{' '}
              <input
                aria-label="PDF width"
                type="range"
                min="22"
                max="45"
                value={layout().pdf}
                onInput={(e) => resize('pdf', Number(e.currentTarget.value) - layout().pdf)}
              />
              <output>{Math.round(layout().pdf)}%</output>
            </label>
            <p class="help-text">
              Drag dividers, or focus one and press ← / →. Home restores its reference width.
            </p>
          </div>
          <div class="settings-section">
            <button
              class="text-button"
              onClick={() => {
                setLayout({ ...defaultLayout });
                setNotice('Reference layout restored.');
              }}
            >
              Reset layout
            </button>
          </div>
          <div class="settings-section">
            <button class="secondary-button" onClick={() => setDialog('shortcuts')}>
              Keyboard shortcuts
            </button>
          </div>
          <section class="dialog-section">
            <h3>Loom</h3>
            <p class="muted">Version {updates.state()?.currentVersion ?? APP_VERSION}</p>
            <div class="button-row">
              <button class="secondary-button" onClick={() => setDialog('updates')}>
                Updates
              </button>
              <button class="secondary-button" onClick={() => setDialog('about')}>
                About Loom
              </button>
            </div>
          </section>
        </Show>
        <Show when={dialog() === 'service'}>
          <p>Main → restricted preload → utility process</p>
          <dl class="service-details">
            <dt>Connection</dt>
            <dd aria-live="polite">{busy() ? 'Checking…' : service().state}</dd>
            <dt>Utility process PID</dt>
            <dd>{service().pid ?? 'Unavailable'}</dd>
            <dt>Version</dt>
            <dd>{service().version}</dd>
            <dt>Environment</dt>
            <dd>{window.loom ? 'Electron desktop' : 'Browser preview'}</dd>
          </dl>
          <Show when={serviceError()}>
            <p class="inline-error" role="alert">
              {serviceError()}
            </p>
          </Show>
          <div class="button-row">
            <button class="primary-button" disabled={busy()} onClick={() => void checkService()}>
              {busy() ? 'Checking…' : 'Check connection'}
            </button>
            <button
              class="secondary-button"
              disabled={busy() || !window.loom}
              onClick={() => void checkService(true)}
            >
              Restart service
            </button>
            <button
              class="secondary-button"
              disabled={!window.loom}
              onClick={() => void window.loom?.openDiagnostics()}
            >
              Open diagnostics folder
            </button>
          </div>
          <p class="help-text">
            Restarting interrupts Loom-managed builds and agents. Your saved paper and recovery
            records remain; reconnect an agent to continue.
          </p>
        </Show>
      </Modal>
      <CommandPalette
        open={paletteOpen()}
        mode={paletteMode()}
        commands={paletteCommands()}
        files={paletteFiles()}
        onOpenFile={(id) => {
          void projects
            .select(id)
            .then(() =>
              requestAnimationFrame(() =>
                document.querySelector<HTMLElement>('.cm-content')?.focus(),
              ),
            );
        }}
        onClose={() => setPaletteOpen(false)}
      />
    </div>
  );
}
