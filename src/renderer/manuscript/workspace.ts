import { createEffect, createMemo, createSignal, onCleanup, untrack } from 'solid-js';
import type {
  AccessibilityReport,
  BuildManifest,
  ManuscriptCommand,
  ManuscriptExportRequest,
  ManuscriptComment,
  ManuscriptOverview,
  ManuscriptTemplate,
  ManuscriptValue,
  QualityIssue,
  ReferenceRecord,
  RevisionReport,
  SubmissionReport,
} from '../../contracts/manuscript';
import type { Reference } from '../../contracts/research';
import type { HistoryCheckpoint } from '../../contracts/history';
import type { ProjectWorkspace } from '../editor/documents';
import type { LatexWorkspace } from '../latex/workspace';

export type StudioTab =
  'overview' | 'quality' | 'templates' | 'submission' | 'review' | 'references' | 'privacy';
export type FormatPreview = {
  text: string;
  expected: string;
  tool: 'latexindent' | 'builtin';
  message: string;
};
export type LookupResult = {
  records: Reference[];
  destination: string;
  message: string;
};
type VenueBlocked = Extract<ManuscriptValue, { kind: 'venue-blocked' }>;

export function createManuscriptWorkspace(
  projects: ProjectWorkspace,
  latex: LatexWorkspace,
  report: (message: string) => void,
) {
  const [open, setOpen] = createSignal(false);
  const [tab, setTab] = createSignal<StudioTab>('overview');
  const [overview, setOverview] = createSignal<ManuscriptOverview | null>(null);
  const [issues, setIssues] = createSignal<QualityIssue[]>([]);
  const [linted, setLinted] = createSignal(false);
  const [lintTarget, setLintTarget] = createSignal<{ fileId: string; text: string } | null>(null);
  const [formatPreview, setFormatPreview] = createSignal<FormatPreview | null>(null);
  const [templates, setTemplates] = createSignal<ManuscriptTemplate[]>([]);
  const [templateChecks, setTemplateChecks] = createSignal<{
    templateId: string;
    checks: Array<{
      id: string;
      label: string;
      status: 'pass' | 'warn' | 'fail' | 'info';
      detail: string;
    }>;
  } | null>(null);
  const [submission, setSubmission] = createSignal<SubmissionReport | null>(null);
  const [accessibility, setAccessibility] = createSignal<AccessibilityReport | null>(null);
  const [comments, setComments] = createSignal<ManuscriptComment[]>([]);
  const [revision, setRevision] = createSignal<RevisionReport | null>(null);
  const [checkpoints, setCheckpoints] = createSignal<HistoryCheckpoint[]>([]);
  const [references, setReferences] = createSignal<{
    records: ReferenceRecord[];
    summary: ManuscriptOverview['references'];
  } | null>(null);
  const [lookup, setLookup] = createSignal<LookupResult | null>(null);
  const [manifest, setManifest] = createSignal<BuildManifest | null>(null);
  const [venue, setVenue] = createSignal<{
    templateId: string;
    path: string;
    expected: string;
    next: string;
    notes: string[];
  } | null>(null);
  const [venueBlock, setVenueBlock] = createSignal<VenueBlocked | null>(null);
  const [busy, setBusy] = createSignal('');
  const [pendingBusy, setPendingBusy] = createSignal(0);
  const [error, setError] = createSignal('');
  let generation = 0;

  const projectId = () => projects.project()?.id ?? '';
  function startBusy(label: string) {
    setPendingBusy((value) => value + 1);
    setBusy(label);
  }
  function endBusy() {
    setPendingBusy((value) => {
      const next = Math.max(0, value - 1);
      if (next === 0) setBusy('');
      return next;
    });
  }
  const stale = (epoch: number, id: string) =>
    epoch !== generation || projects.project()?.id !== id;
  async function request(
    command: ManuscriptCommand,
    label: string,
  ): Promise<ManuscriptValue | undefined> {
    const id = projectId();
    if (!id || !window.loom) {
      setError('Open a paper in the Loom desktop app.');
      return;
    }
    const epoch = generation;
    startBusy(label);
    setError('');
    try {
      const result = await window.loom.manuscript(command);
      if (stale(epoch, id)) return;
      if (!result.ok) {
        setError(result.error.message);
        return;
      }
      return result.value;
    } catch {
      if (!stale(epoch, id)) setError('The manuscript tool was interrupted. Retry.');
    } finally {
      if (!stale(epoch, id)) endBusy();
    }
  }
  async function loadOverview() {
    const value = await request({ type: 'overview', projectId: projectId() }, 'Analyzing paper…');
    if (value?.kind === 'overview') setOverview(value);
  }
  async function runLint() {
    const file = projects.file();
    const text = file ? projects.live(file.id)?.doc.getText('source').toString() : undefined;
    if (!file || text === undefined) {
      setError('Open a text file to check spelling, grammar and LaTeX.');
      return;
    }
    const value = await request(
      { type: 'lint', projectId: projectId(), fileId: file.id, text },
      'Checking prose and LaTeX…',
    );
    if (value?.kind === 'lint') {
      setIssues(value.issues);
      setLinted(true);
      setLintTarget({ fileId: file.id, text });
    }
  }
  async function applyIssue(issue: QualityIssue) {
    if (!issue.path || issue.suggestion === null) return;
    const file = projects
      .project()
      ?.files.find((entry) => entry.path === issue.path && !entry.deleted);
    if (!file) {
      setError('The file for this suggestion is no longer in the project.');
      return;
    }
    if (projects.active() !== file.id) await projects.select(file.id);
    await projects.live(file.id)?.ready;
    const live = projects.live(file.id);
    if (!live) return;
    const target = live.doc.getText('source');
    const current = target.toString();
    const reviewed = lintTarget();
    if (!reviewed || reviewed.fileId !== file.id || reviewed.text !== current) {
      setError(
        'The source changed after the check. Run the check again before applying a suggestion.',
      );
      setLintTarget(null);
      return;
    }
    const lines = current.split('\n');
    if (issue.line < 1 || issue.line > lines.length) return;
    const offset =
      lines.slice(0, issue.line - 1).reduce((total, line) => total + line.length + 1, 0) +
      Math.min(issue.column, lines[issue.line - 1]!.length);
    const length = Math.max(0, Math.min(issue.length, current.length - offset));
    live.doc.transact(() => {
      target.delete(offset, length);
      target.insert(offset, issue.suggestion ?? '');
    }, 'quality');
    setIssues((old) => old.filter((entry) => entry.id !== issue.id));
    setLintTarget(null);
    await projects.flush(file.id);
    report(`Applied “${issue.suggestion}”. Undo is available.`);
  }
  async function formatCurrent(mode: 'auto' | 'builtin' = 'auto') {
    const file = projects.file();
    const text = file ? projects.live(file.id)?.doc.getText('source').toString() : undefined;
    if (!file || text === undefined) {
      setError('Open a text file to format.');
      return;
    }
    const value = await request(
      { type: 'format', projectId: projectId(), fileId: file.id, text, mode },
      'Formatting…',
    );
    if (value?.kind === 'format') {
      setFormatPreview({
        text: value.text,
        expected: text,
        tool: value.tool,
        message: value.message,
      });
      if (!value.changed) report('This file is already formatted.');
    }
  }
  async function applyFormat() {
    const preview = formatPreview();
    const file = projects.file();
    if (!preview || !file) return;
    const live = projects.live(file.id);
    if (!live) return;
    const target = live.doc.getText('source');
    if (target.toString() !== preview.expected) {
      setError('The document changed after the preview. Format again.');
      return;
    }
    live.doc.transact(() => {
      target.delete(0, target.length);
      target.insert(0, preview.text);
    }, 'format');
    setFormatPreview(null);
    await projects.flush(file.id);
    report(
      `Formatted with ${preview.tool === 'latexindent' ? 'latexindent' : 'Loom’s formatter'}. Undo is available.`,
    );
  }
  async function loadTemplates() {
    if (templates().length || !window.loom) return;
    const value = await request({ type: 'templates' }, 'Loading templates…');
    if (value?.kind === 'templates') setTemplates(value.templates);
  }
  async function checkTemplate(templateId: string) {
    const value = await request(
      { type: 'template-check', projectId: projectId(), templateId },
      'Checking venue compliance…',
    );
    if (value?.kind === 'template-check')
      setTemplateChecks({ templateId: value.templateId, checks: value.checks });
  }
  async function createFromTemplate(templateId: string) {
    if (!window.loom) return;
    startBusy('Creating project…');
    setError('');
    try {
      const result = await window.loom.chooseTemplate(templateId);
      if (!result.ok) {
        setError(result.error.message);
        return;
      }
      if (!result.value) return;
      setOpen(false);
      setOverview(null);
      report(`Created ${result.value.name}.`);
      await projects.command({ type: 'current' });
    } catch {
      setError('The template project could not be created.');
    } finally {
      endBusy();
    }
  }
  async function previewVenue(templateId: string) {
    const id = projectId();
    const epoch = generation;
    const value = await request(
      { type: 'venue-preview', projectId: id, templateId },
      'Preparing venue switch…',
    );
    if (stale(epoch, id)) return;
    if (value?.kind === 'venue') {
      setVenueBlock(null);
      setVenue(value);
    }
    if (value?.kind === 'venue-blocked') {
      setVenue(null);
      setVenueBlock(value);
    }
  }
  async function applyVenue(): Promise<boolean> {
    const preview = venue();
    if (!preview) return false;
    const id = projectId();
    const epoch = generation;
    const template = templates().find((entry) => entry.id === preview.templateId);
    const applied = await applyRevision(preview.path, preview.expected, preview.next, true);
    if (!applied || stale(epoch, id)) return false;
    setVenue(null);
    setVenueBlock(null);
    if (template && latex.state()) {
      await latex.configure({
        ...latex.state()!.settings,
        engine: template.engine,
        bibliography: template.bibliography === 'none' ? 'none' : template.bibliography,
      });
    }
    report('Venue switch applied. Review the author block and venue checklist, then compile.');
    return true;
  }
  async function loadSubmission() {
    const id = projectId();
    if (!(await projects.flushPending()) || id !== projectId()) {
      setError('Save all changes before checking the submission.');
      return;
    }
    const value = await request(
      {
        type: 'submission',
        projectId: projectId(),
        ...(latex.state()?.successful?.id ? { buildId: latex.state()!.successful!.id } : {}),
      },
      'Preparing submission preflight…',
    );
    if (value?.kind === 'submission') setSubmission(value);
  }
  async function loadAccessibility() {
    const value = await request(
      {
        type: 'accessibility',
        projectId: projectId(),
        ...(latex.state()?.successful?.id ? { buildId: latex.state()!.successful!.id } : {}),
      },
      'Checking accessibility…',
    );
    if (value?.kind === 'accessibility') setAccessibility(value);
  }
  async function loadReview() {
    const id = projectId();
    if (!id) return;
    const epoch = generation;
    const [commentsResult, historyResult] = await Promise.all([
      request({ type: 'review-list', projectId: id }, 'Loading comments…'),
      window.loom?.history({ type: 'list', projectId: id }),
    ]);
    if (stale(epoch, id)) return;
    if (commentsResult?.kind === 'review') setComments(commentsResult.comments);
    if (historyResult?.ok && historyResult.value.kind === 'list')
      setCheckpoints(historyResult.value.checkpoints);
    else if (historyResult && !historyResult.ok) setError(historyResult.error.message);
  }
  async function saveComment(comment: ManuscriptComment) {
    const value = await request(
      { type: 'review-save', projectId: projectId(), comment },
      'Saving comment…',
    );
    if (value?.kind === 'review') {
      setComments(value.comments);
      return true;
    }
    return false;
  }
  async function deleteComment(commentId: string) {
    const value = await request(
      { type: 'review-delete', projectId: projectId(), commentId },
      'Deleting comment…',
    );
    if (value?.kind === 'review') setComments(value.comments);
  }
  async function loadRevision(checkpointId: string) {
    const value = await request(
      { type: 'revision', projectId: projectId(), checkpointId },
      'Comparing versions…',
    );
    if (value?.kind === 'revision') setRevision(value);
  }
  async function revisionText(path: string): Promise<string | null> {
    const value = await request(
      { type: 'revision-text', projectId: projectId(), path },
      'Loading current text…',
    );
    return value?.kind === 'revision-text' ? value.text : null;
  }
  async function applyRevision(
    path: string,
    expectedText: string,
    nextText: string,
    venue = false,
  ) {
    const id = projectId();
    const epoch = generation;
    if (!id) return false;
    const flushed = await projects.flushPending();
    if (stale(epoch, id)) return false;
    if (!flushed) {
      setError('Save all writing before applying a review.');
      return false;
    }
    const value = await request(
      {
        type: 'apply-review',
        venue,
        projectId: id,
        path,
        expectedText,
        nextText,
      },
      'Applying review…',
    );
    if (!stale(epoch, id) && value?.kind === 'applied') {
      const open = projects.project()?.files.find((file) => file.path === path);
      if (open) await projects.reload(open.id);
      else await projects.command({ type: 'current' });
      if (stale(epoch, id)) return false;
      setRevision(null);
      report(`Updated ${path} from review. A checkpoint can restore the previous version.`);
      return true;
    }
    return false;
  }
  async function loadReferences() {
    const value = await request(
      { type: 'references', projectId: projectId() },
      'Auditing references…',
    );
    if (value?.kind === 'references')
      setReferences({ records: value.records, summary: value.summary });
  }
  async function lookupReference(
    provider: 'crossref' | 'openalex' | 'doi' | 'betterbibtex',
    query: string,
  ) {
    const id = projectId();
    if (!window.loom || !id) return;
    const epoch = generation;
    startBusy('Looking up metadata…');
    setError('');
    try {
      const result = await window.loom.manuscript({
        type: 'lookup',
        projectId: id,
        provider,
        query,
      });
      if (stale(epoch, id)) return;
      if (!result.ok) {
        setError(result.error.message);
        return;
      }
      if (result.value.kind === 'lookup')
        setLookup({
          records: result.value.records,
          destination: result.value.destination,
          message: result.value.message,
        });
    } finally {
      if (!stale(epoch, id)) endBusy();
    }
  }
  async function loadManifest() {
    const value = await request(
      {
        type: 'manifest',
        projectId: projectId(),
        ...(latex.state()?.successful?.id ? { buildId: latex.state()!.successful!.id } : {}),
      },
      'Recording build manifest…',
    );
    if (value?.kind === 'manifest') setManifest(value.manifest);
  }
  async function exportFile(
    kind: 'submission' | 'review' | 'manifest' | 'portable' | 'revision',
    checkpointId?: string,
  ) {
    const id = projectId();
    if (!window.loom || !id) return;
    startBusy('Opening export dialog…');
    setError('');
    try {
      let request: ManuscriptExportRequest;
      const buildId = latex.state()?.successful?.id;
      if (kind === 'revision') {
        if (!checkpointId) {
          setError('Choose a checkpoint before exporting a revision.');
          return;
        }
        request = { kind, projectId: id, checkpointId };
      } else if (kind === 'review') {
        if (!buildId) {
          setError('Compile the PDF before exporting review comments.');
          return;
        }
        request = { kind, projectId: id, buildId };
      } else if (kind === 'submission') {
        const checked = submission();
        if (!checked || checked.projectId !== id) {
          setError('Refresh the submission preflight before exporting.');
          return;
        }
        if (!(await projects.flushPending()) || id !== projectId()) {
          setError('Save all changes before exporting.');
          return;
        }
        request = {
          kind,
          projectId: id,
          archiveId: checked.archiveId,
          ...(buildId ? { buildId } : {}),
        };
      } else if (kind === 'manifest') {
        request = { kind, projectId: id, ...(buildId ? { buildId } : {}) };
      } else {
        request = { kind, projectId: id };
      }
      const result = await window.loom.exportManuscript(request);
      if (!result.ok) setError(result.error.message);
      else if (!result.value.cancelled) report('Export saved.');
    } catch {
      setError('The export was interrupted.');
    } finally {
      endBusy();
    }
  }
  const projectIdentity = createMemo(() => projects.project()?.id ?? '');
  let lastProjectId = '';
  createEffect(() => {
    const id = projectIdentity();
    if (!id || id === lastProjectId) return;
    lastProjectId = id;
    untrack(() => {
      ++generation;
      setOverview(null);
      setIssues([]);
      setLinted(false);
      setLintTarget(null);
      setFormatPreview(null);
      setSubmission(null);
      setAccessibility(null);
      setComments([]);
      setRevision(null);
      setCheckpoints([]);
      setReferences(null);
      setLookup(null);
      setManifest(null);
      setVenue(null);
      setVenueBlock(null);
      setTemplateChecks(null);
      setPendingBusy(0);
      setBusy('');
      setError('');
    });
  });
  createEffect(() => {
    if (!open()) return;
    const tabValue = tab();
    untrack(() => {
      if (tabValue === 'overview') void loadOverview();
      if (tabValue === 'templates') void loadTemplates();
      if (tabValue === 'submission' && !submission()) void loadSubmission();
      if (tabValue === 'review') void loadReview();
      if (tabValue === 'references' && !references()) void loadReferences();
      if (tabValue === 'privacy' && projectId()) void loadManifest();
    });
  });
  onCleanup(() => {
    ++generation;
  });
  return {
    open,
    setOpen,
    tab,
    setTab,
    overview,
    issues,
    linted,
    formatPreview,
    setFormatPreview,
    templates,
    templateChecks,
    submission,
    accessibility,
    comments,
    revision,
    setRevision,
    checkpoints,
    references,
    lookup,
    manifest,
    venue,
    setVenue,
    venueBlock,
    setVenueBlock,
    busy,
    error,
    setError,
    loadOverview,
    runLint,
    applyIssue,
    formatCurrent,
    applyFormat,
    loadTemplates,
    checkTemplate,
    createFromTemplate,
    previewVenue,
    applyVenue,
    loadSubmission,
    loadAccessibility,
    loadReview,
    saveComment,
    deleteComment,
    loadRevision,
    applyRevision,
    revisionText,
    loadReferences,
    lookupReference,
    loadManifest,
    exportFile,
  };
}
export type ManuscriptWorkspace = ReturnType<typeof createManuscriptWorkspace>;
