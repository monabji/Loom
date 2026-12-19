import { createEffect, createMemo, createSignal, For, Match, Show, Switch } from 'solid-js';
import { diffLines } from 'diff';
import type {
  AccessibilityReport,
  ManuscriptComment,
  ManuscriptOverview,
  ManuscriptTemplate,
  QualityIssue,
  ReferenceRecord,
  RevisionReport,
  SubmissionReport,
} from '../../contracts/manuscript';
import type { HistoryCheckpoint } from '../../contracts/history';
import { Modal } from '../ui/primitives';
import { Icon, type IconName } from '../ui/Icon';
import type { ManuscriptWorkspace, StudioTab } from './workspace';
import type { ProjectWorkspace } from '../editor/documents';
import type { LatexWorkspace } from '../latex/workspace';
import { parseHunks, revertHunks } from './diff';
import './manuscript.css';

const tabs: Array<{ id: StudioTab; label: string; icon: IconName }> = [
  { id: 'overview', label: 'Overview', icon: 'section' },
  { id: 'quality', label: 'Quality', icon: 'check' },
  { id: 'templates', label: 'Templates', icon: 'filePlus' },
  { id: 'submission', label: 'Submission', icon: 'download' },
  { id: 'review', label: 'Review', icon: 'chat' },
  { id: 'references', label: 'References', icon: 'bookOpen' },
  { id: 'privacy', label: 'Privacy', icon: 'shieldCheck' },
];

type TemplateCheck = {
  id: string;
  label: string;
  status: 'pass' | 'warn' | 'fail' | 'info';
  detail: string;
};

function venueFinishBrief(template: ManuscriptTemplate, notes: string[]): string {
  return [
    `Finish the venue-specific details after Loom applied the ${template.name} (${template.venue}) switch.`,
    notes.length ? `Loom notes:\n${notes.map((note) => `- ${note}`).join('\n')}` : '',
    `Venue requirements:\n${template.compliance.map((item) => `- ${item}`).join('\n')}`,
    `Inspect the current manuscript and complete the title and author block, abstract, keywords or index terms, declarations and bibliography style required by ${template.venue}.`,
    'Use only data already present in the manuscript. Do not invent authors, affiliations, results, references or acknowledgements; mark genuine gaps with a "% TODO:" comment for me to fill.',
    'Preserve all scientific content and section files, fix any compile errors, build the PDF, and explain every change.',
  ]
    .filter(Boolean)
    .join('\n\n');
}

function venueComplianceBrief(template: ManuscriptTemplate, checks: TemplateCheck[]): string {
  const missing = checks.filter((check) => check.status === 'fail' || check.status === 'warn');
  return [
    `Complete the ${template.name} (${template.venue}) requirements for this manuscript.`,
    `Loom's compliance check reported:\n${missing
      .map((check) => `- ${check.label} (${check.status}): ${check.detail}`)
      .join('\n')}`,
    `Venue requirements:\n${template.compliance.map((item) => `- ${item}`).join('\n')}`,
    'Inspect the manuscript and add only the missing pieces. Use data already in the project; do not invent authors, affiliations, results, references or acknowledgements. Mark genuine gaps with a "% TODO:" comment for me to fill.',
    'Fix any compile errors caused by the change, build the PDF, and explain every edit.',
  ].join('\n\n');
}

export function ManuscriptStudio(props: {
  studio: ManuscriptWorkspace;
  projects: ProjectWorkspace;
  latex: LatexWorkspace;
  onClose: () => void;
  onLocate: (path: string, line: number, column: number) => void;
  onReferences: () => void;
  onCreatePdf: () => void;
  askAgent: (instruction: string) => void;
}) {
  const [severity, setSeverity] = createSignal<'all' | 'error' | 'warning' | 'info'>('all');
  const [checkpoint, setCheckpoint] = createSignal('');
  const [revisionText, setRevisionText] = createSignal<{ path: string; text: string } | null>(null);
  const [selectedHunks, setSelectedHunks] = createSignal<Set<number>>(new Set());
  const [applyingRevision, setApplyingRevision] = createSignal(false);
  let revisionRequest = 0;
  createEffect(() => {
    props.studio.revision();
    setRevisionText(null);
    setSelectedHunks(new Set<number>());
  });
  const [commentBody, setCommentBody] = createSignal('');
  const [commentAuthor, setCommentAuthor] = createSignal('Reviewer');
  const [savingComment, setSavingComment] = createSignal(false);
  const [lookupProvider, setLookupProvider] = createSignal<
    'crossref' | 'openalex' | 'doi' | 'betterbibtex'
  >('crossref');
  const [lookupQuery, setLookupQuery] = createSignal('');
  const [formatView, setFormatView] = createSignal<'preview' | 'diff'>('diff');
  const filteredIssues = createMemo(() =>
    severity() === 'all'
      ? props.studio.issues()
      : props.studio.issues().filter((issue) => issue.severity === severity()),
  );
  const formatDiff = createMemo(() => {
    const preview = props.studio.formatPreview();
    if (!preview) return [];
    return diffLines(preview.expected, preview.text).slice(0, 2000);
  });
  const checkpointList = createMemo(() =>
    [...props.studio.checkpoints()].sort((a, b) => b.createdAt - a.createdAt),
  );
  function switchTab(id: StudioTab) {
    props.studio.setTab(id);
    requestAnimationFrame(() =>
      document.querySelector<HTMLButtonElement>(`[data-studio-tab="${id}"]`)?.focus(),
    );
  }
  function tabKey(event: KeyboardEvent) {
    const focused = document.activeElement?.closest<HTMLElement>('[data-studio-tab]');
    const current = Math.max(
      0,
      tabs.findIndex((tab) => tab.id === (focused?.dataset.studioTab ?? props.studio.tab())),
    );
    if (
      event.key !== 'ArrowRight' &&
      event.key !== 'ArrowLeft' &&
      event.key !== 'Home' &&
      event.key !== 'End'
    )
      return;
    event.preventDefault();
    const next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? tabs.length - 1
          : (current + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
    switchTab(tabs[next]!.id);
  }
  async function applyVenueAndAsk() {
    const preview = props.studio.venue();
    if (!preview) return;
    const template = props.studio.templates().find((entry) => entry.id === preview.templateId);
    const applied = await props.studio.applyVenue();
    if (applied && template) props.askAgent(venueFinishBrief(template, preview.notes));
  }
  createEffect(() => {
    const id = props.studio.tab();
    requestAnimationFrame(() =>
      document
        .querySelector<HTMLElement>(`[data-studio-tab="${id}"]`)
        ?.scrollIntoView({ block: 'nearest', inline: 'nearest' }),
    );
  });
  createEffect(() => {
    const visible =
      props.studio.tab() === 'templates' &&
      (props.studio.venueBlock() !== null || props.studio.venue() !== null);
    if (!visible) return;
    requestAnimationFrame(() =>
      document
        .querySelector<HTMLElement>('.studio-venue-block, [data-venue-preview]')
        ?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }),
    );
  });
  async function prepareRevision(path: string) {
    const text = await props.studio.revisionText(path);
    if (text === null) return;
    setRevisionText({ path, text });
    setSelectedHunks(new Set<number>());
  }
  function toggleHunk(index: number) {
    setSelectedHunks((old) => {
      const next = new Set<number>(old);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });
  }
  async function applySelected() {
    const current = revisionText();
    const report = props.studio.revision();
    if (!current || !report) return;
    const file = report.files.find((entry) => entry.path === current.path);
    if (!file) return;
    try {
      const result = revertHunks(current.text, file.patch, [...selectedHunks()]);
      if (!result.changed) return;
      const applied = await props.studio.applyRevision(current.path, current.text, result.text);
      if (!applied) return;
      setRevisionText(null);
      setRevisionReportRefresh();
      setSelectedHunks(new Set<number>());
    } catch (error) {
      props.studio.setError(error instanceof Error ? error.message : 'Could not apply the review.');
    }
  }
  function setRevisionReportRefresh() {
    const current = checkpoint();
    if (current) void props.studio.loadRevision(current);
  }
  async function addComment() {
    if (savingComment()) return;
    const body = commentBody().trim();
    const projectId = props.projects.project()?.id;
    if (!body || !projectId) return;
    setSavingComment(true);
    const now = new Date().toISOString();
    const active = props.projects.file();
    const text = active
      ? props.projects.live(active.id)?.doc.getText('source').toString()
      : undefined;
    const caret = active ? props.projects.caret(active.id) : undefined;
    const line = text !== undefined && caret ? text.slice(0, caret.head).split('\n').length : null;
    const quote =
      text !== undefined && caret && caret.anchor !== caret.head
        ? text
            .slice(Math.min(caret.anchor, caret.head), Math.max(caret.anchor, caret.head))
            .slice(0, 500)
        : '';
    const comment: ManuscriptComment = {
      id: crypto.randomUUID(),
      page: null,
      x: null,
      y: null,
      path: active?.path ?? null,
      line,
      quote,
      body,
      author: commentAuthor().trim().slice(0, 100) || 'Reviewer',
      createdAt: now,
      updatedAt: now,
      resolved: false,
      severity: 'note',
    };
    try {
      if (await props.studio.saveComment(comment)) setCommentBody('');
    } finally {
      setSavingComment(false);
    }
  }
  async function toggleResolved(comment: ManuscriptComment) {
    await props.studio.saveComment({
      ...comment,
      resolved: !comment.resolved,
      updatedAt: new Date().toISOString(),
    });
  }
  const buildId = () => props.latex.state()?.successful?.id ?? '';
  return (
    <Modal
      title="Manuscript studio"
      icon="science"
      wide
      open={props.studio.open()}
      onClose={props.onClose}
      initialFocus='[data-studio-tab][aria-selected="true"]'
    >
      <div class="studio">
        <div class="studio-hero">
          <div>
            <p class="studio-eyebrow">Current project</p>
            <h3>{props.projects.project()?.name ?? 'Open a paper'}</h3>
          </div>
          <div class="studio-hero-actions">
            <button
              class="secondary-button"
              disabled={!props.projects.project() || props.studio.busy() !== ''}
              onClick={() => {
                props.studio.setTab('quality');
                void props.studio.formatCurrent();
              }}
            >
              <Icon name="fileCode" size={15} /> Format
            </button>
            <button
              class="secondary-button"
              disabled={!props.projects.project() || props.studio.busy() !== ''}
              onClick={() => {
                props.studio.setTab('quality');
                void props.studio.runLint();
              }}
            >
              <Icon name="check" size={15} /> Check
            </button>
            <button
              class="primary-button"
              disabled={!props.projects.project() || props.studio.busy() !== ''}
              onClick={() => void props.studio.exportFile('portable')}
            >
              <Icon name="download" size={15} /> Export everything
            </button>
          </div>
        </div>
        <nav
          class="studio-tabs"
          role="tablist"
          aria-label="Manuscript studio sections"
          onKeyDown={tabKey}
        >
          <For each={tabs}>
            {(tab) => (
              <button
                role="tab"
                data-studio-tab={tab.id}
                id={`studio-tab-${tab.id}`}
                aria-selected={props.studio.tab() === tab.id}
                aria-controls={props.studio.tab() === tab.id ? `studio-panel-${tab.id}` : undefined}
                tabIndex={props.studio.tab() === tab.id ? 0 : -1}
                classList={{ selected: props.studio.tab() === tab.id }}
                onClick={() => props.studio.setTab(tab.id)}
              >
                <Icon name={tab.icon} size={15} />
                {tab.label}
              </button>
            )}
          </For>
        </nav>
        <div class="studio-body">
          <Show when={props.studio.error()}>
            <div class="studio-alert" role="alert">
              <Icon name="warning" size={16} />
              <span>{props.studio.error()}</span>
              <button class="text-button" onClick={() => props.studio.setError('')}>
                Dismiss
              </button>
            </div>
          </Show>
          <Show when={props.studio.busy()}>
            <div class="studio-progress" role="status">
              <span class="studio-spinner" aria-hidden="true" /> {props.studio.busy()}
            </div>
          </Show>
          <section
            role="tabpanel"
            id={`studio-panel-${props.studio.tab()}`}
            aria-labelledby={`studio-tab-${props.studio.tab()}`}
            tabIndex={0}
          >
            <Switch>
              <Match when={props.studio.tab() === 'overview'}>
                <OverviewPanel
                  overview={props.studio.overview()}
                  onLocate={(path, line) => {
                    props.onClose();
                    props.onLocate(path, line, 0);
                  }}
                  onQuality={() => {
                    props.studio.setTab('quality');
                    void props.studio.runLint();
                  }}
                  onSubmission={() => props.studio.setTab('submission')}
                  onAnalyze={() => void props.studio.loadOverview()}
                  buildReady={!!buildId()}
                  stale={props.latex.stale()}
                />
              </Match>
              <Match when={props.studio.tab() === 'quality'}>
                <section class="studio-section">
                  <div class="studio-section-head">
                    <div>
                      <h3>Prose and LaTeX quality</h3>
                      <p class="muted">
                        Check spelling, grammar and LaTeX locally. Loom also runs chktex and lacheck
                        when installed.
                      </p>
                    </div>
                    <div class="studio-inline-actions">
                      <button
                        class="primary-button"
                        disabled={props.studio.busy() !== ''}
                        onClick={() => void props.studio.runLint()}
                      >
                        Check this file
                      </button>
                      <Show when={props.studio.formatPreview()}>
                        <button
                          class="secondary-button"
                          onClick={() => {
                            props.studio.setFormatPreview(null);
                          }}
                        >
                          Discard format preview
                        </button>
                      </Show>
                    </div>
                  </div>
                  <Show when={props.studio.formatPreview()}>
                    {(preview) => (
                      <div class="studio-format-preview">
                        <div class="studio-preview-head">
                          <div>
                            <strong>
                              {preview().tool === 'latexindent'
                                ? 'latexindent preview'
                                : 'Built-in formatter preview'}
                            </strong>
                            <p class="muted">{preview().message}</p>
                          </div>
                          <div class="studio-segmented" role="group" aria-label="Preview mode">
                            <button
                              aria-pressed={formatView() === 'diff'}
                              onClick={() => setFormatView('diff')}
                            >
                              Changes
                            </button>
                            <button
                              aria-pressed={formatView() === 'preview'}
                              onClick={() => setFormatView('preview')}
                            >
                              Result
                            </button>
                          </div>
                        </div>
                        <Show
                          when={formatView() === 'diff'}
                          fallback={
                            <pre class="studio-format-text" tabIndex={0}>
                              {preview().text.slice(0, 100_000)}
                            </pre>
                          }
                        >
                          <pre class="studio-diff" tabIndex={0}>
                            <For each={formatDiff()}>
                              {(part) => (
                                <span
                                  classList={{
                                    added: part.added,
                                    removed: part.removed,
                                  }}
                                >
                                  {part.value}
                                </span>
                              )}
                            </For>
                          </pre>
                        </Show>
                        <div class="studio-inline-actions">
                          <button
                            class="primary-button"
                            onClick={() => void props.studio.applyFormat()}
                          >
                            Apply formatting
                          </button>
                          <button
                            class="secondary-button"
                            onClick={() => void props.studio.formatCurrent('builtin')}
                          >
                            Use built-in formatter
                          </button>
                        </div>
                      </div>
                    )}
                  </Show>
                  <Show
                    when={props.studio.linted()}
                    fallback={<QualityEmpty onRun={() => void props.studio.runLint()} />}
                  >
                    <div class="studio-filter-row">
                      <div class="studio-segmented" role="group" aria-label="Filter by severity">
                        <For each={['all', 'error', 'warning', 'info'] as const}>
                          {(value) => (
                            <button
                              aria-pressed={severity() === value}
                              onClick={() => setSeverity(value)}
                            >
                              {value === 'all'
                                ? `All ${props.studio.issues().length}`
                                : `${value} ${props.studio.issues().filter((issue) => issue.severity === value).length}`}
                            </button>
                          )}
                        </For>
                      </div>
                      <span class="muted">
                        {filteredIssues().length} finding{filteredIssues().length === 1 ? '' : 's'}
                      </span>
                    </div>
                    <Show
                      when={filteredIssues().length}
                      fallback={
                        <div class="studio-success">
                          <Icon name="check" size={18} />
                          <span>
                            {' '}
                            {props.studio.issues().length
                              ? 'No findings match this filter.'
                              : 'No findings in this file. Keep writing.'}
                          </span>
                        </div>
                      }
                    >
                      <ul class="studio-issues">
                        <For each={filteredIssues().slice(0, 300)}>
                          {(issue) => (
                            <li>
                              <div class="studio-issue-main">
                                <div class="studio-issue-meta">
                                  <span class={`studio-issue-kind ${issue.severity}`}>
                                    <Icon
                                      name={issue.severity === 'info' ? 'info' : 'warning'}
                                      size={14}
                                    />
                                    {issue.severity}
                                  </span>
                                  <Show when={issue.path}>
                                    <button
                                      class="text-button"
                                      title={issue.path ?? undefined}
                                      onClick={() => {
                                        props.onClose();
                                        props.onLocate(issue.path!, issue.line, issue.column);
                                      }}
                                    >
                                      {issue.path?.split(/[\/]/).pop()} · Line {issue.line}
                                    </button>
                                  </Show>
                                </div>
                                <div>
                                  <p>{issue.message}</p>
                                  <Show when={issue.excerpt}>
                                    <code>{issue.excerpt}</code>
                                  </Show>
                                  <Show when={issue.suggestion}>
                                    <p class="studio-suggestion">
                                      Suggestion: <strong>{issue.suggestion}</strong>
                                    </p>
                                  </Show>
                                </div>
                              </div>
                              <Show when={issue.suggestion !== null}>
                                <button
                                  class="secondary-button studio-apply"
                                  onClick={() => void props.studio.applyIssue(issue)}
                                >
                                  Apply fix
                                </button>
                              </Show>
                            </li>
                          )}
                        </For>
                      </ul>
                      <Show when={filteredIssues().length > 300}>
                        <p class="muted">
                          Showing the first 300 findings. Fix these, then check again.
                        </p>
                      </Show>
                    </Show>
                  </Show>
                </section>
              </Match>
              <Match when={props.studio.tab() === 'templates'}>
                <Show when={props.studio.venueBlock()}>
                  {(blocked) => (
                    <section
                      class="studio-venue-block"
                      role="alert"
                      aria-label="Venue switch needs attention"
                    >
                      <div class="studio-preview-head">
                        <div>
                          <strong>Venue switch needs a few pieces</strong>
                          <p class="muted">
                            Loom stopped before editing anything. The assistant can fill the gaps
                            and finish the switch to {blocked().templateName}.
                          </p>
                        </div>
                        <span class="studio-chip">{blocked().venue}</span>
                      </div>
                      <ul class="studio-checks compact">
                        <For each={blocked().blockers}>
                          {(blocker) => (
                            <li class="warn">
                              <Icon name="warning" size={14} />
                              <div>
                                <strong>{blocker.label}</strong>
                                <p>{blocker.detail}</p>
                              </div>
                            </li>
                          )}
                        </For>
                      </ul>
                      <div class="studio-inline-actions">
                        <button
                          class="primary-button"
                          onClick={() => props.askAgent(blocked().brief)}
                        >
                          Complete with assistant
                        </button>
                        <button
                          class="secondary-button"
                          disabled={props.studio.busy() !== ''}
                          onClick={() => void props.studio.previewVenue(blocked().templateId)}
                        >
                          Retry switch
                        </button>
                        <button
                          class="secondary-button"
                          onClick={() => props.studio.setVenueBlock(null)}
                        >
                          Dismiss
                        </button>
                      </div>
                    </section>
                  )}
                </Show>
                <Show when={props.studio.venue()}>
                  {(preview) => (
                    <div class="studio-format-preview" data-venue-preview>
                      <div class="studio-preview-head">
                        <div>
                          <strong>Venue switch preview</strong>
                          <p class="muted">
                            {preview().path} will change. The body is preserved; review the notes.
                          </p>
                        </div>
                      </div>
                      <pre class="studio-diff" tabIndex={0}>
                        <For each={diffLines(preview().expected, preview().next)}>
                          {(part) => (
                            <span classList={{ added: part.added, removed: part.removed }}>
                              {part.value}
                            </span>
                          )}
                        </For>
                      </pre>
                      <ul class="studio-inline-list">
                        <For each={preview().notes}>{(note) => <li>{note}</li>}</For>
                      </ul>
                      <div class="studio-inline-actions">
                        <button
                          class="primary-button"
                          onClick={() => void props.studio.applyVenue()}
                        >
                          Apply venue switch
                        </button>
                        <button class="secondary-button" onClick={() => void applyVenueAndAsk()}>
                          Apply and finish with assistant
                        </button>
                        <button
                          class="secondary-button"
                          onClick={() => props.studio.setVenue(null)}
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                </Show>
                <TemplatesPanel
                  templates={props.studio.templates()}
                  busy={props.studio.busy() !== ''}
                  canSwitch={!!props.projects.project()}
                  checks={props.studio.templateChecks()}
                  onCreate={(id) => void props.studio.createFromTemplate(id)}
                  onSwitch={(id) => void props.studio.previewVenue(id)}
                  onCheck={(id) => void props.studio.checkTemplate(id)}
                  onAskAgent={props.askAgent}
                />
              </Match>
              <Match when={props.studio.tab() === 'submission'}>
                <Show when={props.latex.stale()}>
                  <p class="studio-alert" role="alert">
                    The ZIP uses your last successful build. Update the PDF to include newer edits.
                  </p>
                </Show>
                <SubmissionPanel
                  report={props.studio.submission()}
                  accessibility={props.studio.accessibility()}
                  manifest={props.studio.manifest()}
                  busy={props.studio.busy() !== ''}
                  buildReady={!!buildId()}
                  onRefresh={() => void props.studio.loadSubmission()}
                  onAccessibility={() => {
                    void props.studio.loadAccessibility();
                  }}
                  onExport={() => void props.studio.exportFile('submission')}
                  onManifest={() => {
                    void props.studio.loadManifest();
                    void props.studio.exportFile('manifest');
                  }}
                  onPortable={() => void props.studio.exportFile('portable')}
                  onCreatePdf={props.onCreatePdf}
                  onLocate={(path, line) => {
                    props.onClose();
                    props.onLocate(path, line, 0);
                  }}
                  onAskAgent={() =>
                    props.askAgent(
                      'Prepare this manuscript for submission. Inspect the venue requirements and the submission preflight, fix missing references, figures or metadata, and compile. Explain every change and do not invent data.',
                    )
                  }
                />
              </Match>
              <Match when={props.studio.tab() === 'review'}>
                <section class="studio-section">
                  <div class="studio-section-head">
                    <div>
                      <h3>Review and track changes</h3>
                      <p class="muted">
                        Comments are stored locally. PDF comments can be exported as an annotated
                        PDF; checkpoint comparisons show prose-level changes.
                      </p>
                    </div>
                    <div class="studio-inline-actions">
                      <button
                        class="secondary-button"
                        disabled={!buildId() || props.studio.busy() !== ''}
                        onClick={() => void props.studio.exportFile('review')}
                      >
                        Export annotated PDF
                      </button>
                    </div>
                  </div>
                  <div class="studio-review-grid">
                    <div>
                      <h4>Comments ({props.studio.comments().length})</h4>
                      <Show
                        when={props.studio.comments().length}
                        fallback={
                          <p class="muted">
                            No comments yet. Add one below, or comment on a PDF page.
                          </p>
                        }
                      >
                        <ul class="studio-comments">
                          <For each={props.studio.comments()}>
                            {(comment) => (
                              <li classList={{ resolved: comment.resolved }}>
                                <div class="studio-comment-head">
                                  <span class={`studio-severity ${comment.severity}`}>
                                    {comment.severity}
                                  </span>
                                  <strong>{comment.author || 'Reviewer'}</strong>
                                  <span class="muted">
                                    {comment.page
                                      ? `Page ${comment.page}`
                                      : comment.path
                                        ? `${comment.path}${comment.line ? `:${comment.line}` : ''}`
                                        : 'General'}
                                  </span>
                                </div>
                                <p>{comment.body}</p>
                                <Show when={comment.quote}>
                                  <blockquote>{comment.quote}</blockquote>
                                </Show>
                                <div class="studio-inline-actions">
                                  <Show when={comment.path}>
                                    <button
                                      class="text-button"
                                      onClick={() => {
                                        props.onClose();
                                        props.onLocate(comment.path!, comment.line ?? 1, 0);
                                      }}
                                    >
                                      Show
                                    </button>
                                  </Show>
                                  <button
                                    class="text-button"
                                    onClick={() => void toggleResolved(comment)}
                                  >
                                    {comment.resolved ? 'Reopen' : 'Resolve'}
                                  </button>
                                  <button
                                    class="text-button"
                                    onClick={() => void props.studio.deleteComment(comment.id)}
                                  >
                                    Delete
                                  </button>
                                </div>
                              </li>
                            )}
                          </For>
                        </ul>
                      </Show>
                      <div class="studio-comment-form">
                        <label class="form-field">
                          Add a review note
                          <textarea
                            rows="3"
                            maxLength={4000}
                            value={commentBody()}
                            onInput={(event) => setCommentBody(event.currentTarget.value)}
                            placeholder="What should change, and why?"
                          />
                        </label>
                        <label class="form-field">
                          Reviewer
                          <input
                            value={commentAuthor()}
                            maxLength={100}
                            onInput={(event) => setCommentAuthor(event.currentTarget.value)}
                          />
                        </label>
                        <button
                          class="secondary-button"
                          disabled={!commentBody().trim() || savingComment()}
                          onClick={() => void addComment()}
                        >
                          {savingComment() ? 'Saving…' : 'Add comment'}
                        </button>
                      </div>
                    </div>
                    <div>
                      <h4>Track changes</h4>
                      <p class="muted">
                        Compare a saved checkpoint with the current text. Select hunks to restore,
                        then apply. Loom writes a checkpoint before the change.
                      </p>
                      <div class="studio-inline-actions">
                        <select
                          aria-label="Checkpoint to compare"
                          value={checkpoint()}
                          onChange={(event) => setCheckpoint(event.currentTarget.value)}
                        >
                          <option value="">Choose a checkpoint</option>
                          <For each={checkpointList()}>
                            {(entry: HistoryCheckpoint) => (
                              <option value={entry.id}>
                                {entry.label} · {new Date(entry.createdAt).toLocaleString()}
                              </option>
                            )}
                          </For>
                        </select>
                        <button
                          class="secondary-button"
                          disabled={!checkpoint() || props.studio.busy() !== ''}
                          onClick={() => void props.studio.loadRevision(checkpoint())}
                        >
                          Compare
                        </button>
                        <button
                          class="text-button"
                          disabled={!props.studio.revision()}
                          onClick={() => {
                            if (checkpoint())
                              void props.studio.exportFile('revision', checkpoint());
                          }}
                        >
                          Export diff
                        </button>
                      </div>
                      <Show when={props.studio.revision()}>
                        {(report) => (
                          <RevisionPanel
                            report={report()}
                            text={revisionText()}
                            selected={selectedHunks()}
                            onSelect={prepareRevision}
                            onToggle={toggleHunk}
                            onApply={() => void applySelected()}
                            applying={applyingRevision()}
                            onLocate={(path, line) => {
                              props.onClose();
                              props.onLocate(path, line, 0);
                            }}
                          />
                        )}
                      </Show>
                    </div>
                  </div>
                </section>
              </Match>
              <Match when={props.studio.tab() === 'references'}>
                <section class="studio-section">
                  <div class="studio-section-head">
                    <div>
                      <h3>Reference intelligence</h3>
                      <p class="muted">
                        Duplicate keys, missing fields, DOI checks, retractions and orphan citations
                        from your local bibliography. Lookups name the service before sending a
                        query.
                      </p>
                    </div>
                    <button class="secondary-button" onClick={props.onReferences}>
                      Open reference search
                    </button>
                    <Show when={props.studio.references()}>
                      {(value) => (
                        <button
                          class="secondary-button"
                          onClick={() =>
                            void navigator.clipboard.writeText(cslJson(value().records)).then(
                              () => props.studio.setError(''),
                              () =>
                                props.studio.setError(
                                  'Clipboard unavailable. Select a record and copy its BibTeX instead.',
                                ),
                            )
                          }
                        >
                          Copy CSL-JSON for Better BibTeX
                        </button>
                      )}
                    </Show>
                  </div>
                  <Show
                    when={props.studio.references()}
                    fallback={
                      <div class="studio-empty">
                        <Icon name="bookOpen" size={24} />
                        <h3>No reference audit yet</h3>
                        <p class="muted">
                          Check duplicate keys, missing fields, DOIs, retractions and orphan
                          citations in the project bibliography.
                        </p>
                        <button
                          class="secondary-button"
                          disabled={props.studio.busy() !== ''}
                          onClick={() => void props.studio.loadReferences()}
                        >
                          Audit references
                        </button>
                      </div>
                    }
                  >
                    {(value) => (
                      <>
                        <div class="studio-kpis compact">
                          <Kpi label="Entries" value={value().summary.entries} />
                          <Kpi label="With DOI" value={value().summary.withDoi} />
                          <Kpi label="Missing DOI" value={value().summary.missingDoi} tone="warn" />
                          <Kpi
                            label="Missing fields"
                            value={value().summary.missingFields}
                            tone="warn"
                          />
                          <Kpi label="Duplicates" value={value().summary.duplicates} tone="warn" />
                          <Kpi label="Retracted" value={value().summary.retracted} tone="bad" />
                        </div>
                        <ul class="studio-reference-list">
                          <For each={value().records.slice(0, 300)}>
                            {(record: ReferenceRecord) => (
                              <li>
                                <div>
                                  <strong>{record.title || record.key}</strong>
                                  <p class="muted">
                                    {record.authors || 'Author not provided'} ·{' '}
                                    {record.year || 'Year not provided'} · {record.type} ·{' '}
                                    {record.doi || 'no DOI'} · {record.path}
                                  </p>
                                  <Show when={record.missingFields.length}>
                                    <span class="studio-chip warn">
                                      missing {record.missingFields.join(', ')}
                                    </span>
                                  </Show>
                                  <Show when={record.retracted}>
                                    <span class="studio-chip bad">retracted</span>
                                  </Show>
                                </div>
                                <code>{record.key}</code>
                              </li>
                            )}
                          </For>
                        </ul>
                      </>
                    )}
                  </Show>
                  <div class="studio-lookup">
                    <h4>Look up a DOI or paper</h4>
                    <p class="muted">
                      The query is sent to the selected service. Project files and writing are never
                      uploaded. Use the returned BibTeX in your bibliography.
                    </p>
                    <div class="studio-lookup-form">
                      <select
                        aria-label="Metadata service"
                        value={lookupProvider()}
                        onChange={(event) =>
                          setLookupProvider(
                            event.currentTarget.value as
                              'crossref' | 'openalex' | 'doi' | 'betterbibtex',
                          )
                        }
                      >
                        <option value="crossref">Crossref</option>
                        <option value="openalex">OpenAlex</option>
                        <option value="doi">DOI (Crossref)</option>
                        <option value="betterbibtex">Better BibTeX (local Zotero)</option>
                      </select>
                      <input
                        aria-label="DOI, arXiv ID or title"
                        placeholder="10.1000/example or paper title"
                        maxLength={500}
                        value={lookupQuery()}
                        onInput={(event) => setLookupQuery(event.currentTarget.value)}
                      />
                      <button
                        class="primary-button"
                        disabled={!lookupQuery().trim() || props.studio.busy() !== ''}
                        onClick={() =>
                          void props.studio.lookupReference(lookupProvider(), lookupQuery())
                        }
                      >
                        Look up
                      </button>
                    </div>
                    <Show when={props.studio.lookup()}>
                      {(result) => (
                        <div class="studio-lookup-results">
                          <p class="muted">
                            {result().message} Destination: <code>{result().destination}</code>
                          </p>
                          <For each={result().records}>
                            {(record) => (
                              <article>
                                <strong>{record.title}</strong>
                                <p class="muted">
                                  {record.authors || 'Author not provided'} · {record.year} ·{' '}
                                  {record.doi || 'No DOI'}
                                </p>
                                <Show when={record.issues.length}>
                                  <ul class="studio-inline-list">
                                    <For each={record.issues}>{(issue) => <li>{issue}</li>}</For>
                                  </ul>
                                </Show>
                                <details>
                                  <summary>BibTeX</summary>
                                  <pre>{record.bibtex}</pre>
                                </details>
                                <button
                                  class="text-button"
                                  onClick={() =>
                                    void navigator.clipboard.writeText(record.bibtex).then(
                                      () => props.studio.setError(''),
                                      () =>
                                        props.studio.setError(
                                          'Clipboard unavailable. Select the BibTeX to copy it.',
                                        ),
                                    )
                                  }
                                >
                                  Copy BibTeX
                                </button>
                              </article>
                            )}
                          </For>
                        </div>
                      )}
                    </Show>
                  </div>
                </section>
              </Match>
              <Match when={props.studio.tab() === 'privacy'}>
                <PrivacyPanel
                  manifest={props.studio.manifest()}
                  onManifest={() => {
                    void props.studio.loadManifest();
                    void props.studio.exportFile('manifest');
                  }}
                  onPortable={() => void props.studio.exportFile('portable')}
                />
              </Match>
            </Switch>
          </section>
        </div>
      </div>
    </Modal>
  );
}

function Kpi(props: {
  label: string;
  value: string | number;
  tone?: 'good' | 'warn' | 'bad';
  detail?: string;
}) {
  return (
    <div class="studio-kpi" classList={{ [props.tone ?? 'neutral']: !!props.tone }}>
      <strong>{props.value}</strong>
      <span>{props.label}</span>
      <Show when={props.detail}>
        <small>{props.detail}</small>
      </Show>
    </div>
  );
}

function OverviewPanel(props: {
  overview: ManuscriptOverview | null;
  onLocate: (path: string, line: number) => void;
  onQuality: () => void;
  onSubmission: () => void;
  onAnalyze: () => void;
  buildReady: boolean;
  stale: boolean;
}) {
  const longestSection = createMemo(
    () => props.overview?.sections.reduce((max, section) => Math.max(max, section.words), 1) ?? 1,
  );
  return (
    <section class="studio-section">
      <Show
        when={props.overview}
        fallback={
          <div class="studio-empty">
            <Icon name="section" size={24} />
            <h3>Measure the whole paper</h3>
            <p class="muted">See word counts, section lengths and submission checks.</p>
            <button class="secondary-button" onClick={props.onAnalyze}>
              Analyze manuscript
            </button>
          </div>
        }
      >
        {(value) => (
          <>
            <div class="studio-kpis">
              <Kpi label="Words" value={value().words.toLocaleString()} />
              <Kpi label="Reading time" value={`${value().readingMinutes || 0} min`} />
              <Kpi label="Sections" value={value().sections.length} />
              <Kpi label="Citations" value={value().citations} />
              <Kpi label="References" value={value().references.entries} />
              <Kpi
                label="Findings"
                value={value().issueCounts.errors + value().issueCounts.warnings}
                tone={
                  value().issueCounts.errors
                    ? 'bad'
                    : value().issueCounts.warnings
                      ? 'warn'
                      : 'good'
                }
                detail={`${value().issueCounts.errors} errors · ${value().issueCounts.warnings} warnings`}
              />
            </div>
            <div class="studio-overview-grid">
              <div>
                <div class="studio-section-head">
                  <div>
                    <h3>Section balance</h3>
                    <p class="muted">Words per section, excluding math and citations.</p>
                  </div>
                  <button class="text-button" onClick={props.onQuality}>
                    Check quality
                  </button>
                </div>
                <Show
                  when={value().sections.length}
                  fallback={
                    <p class="muted">No section headings yet. Add \section to see the balance.</p>
                  }
                >
                  <ul class="studio-sections">
                    <For each={value().sections.slice(0, 200)}>
                      {(section) => (
                        <li>
                          <button onClick={() => props.onLocate(section.path, section.line)}>
                            <span>{section.title}</span>
                            <small>{section.path.replace(/\.tex$/, '')}</small>
                          </button>
                          <span aria-hidden="true" class="studio-length">
                            <span
                              style={{ width: `${(100 * section.words) / longestSection()}%` }}
                            />
                          </span>
                          <strong>{section.words.toLocaleString()} words</strong>
                        </li>
                      )}
                    </For>
                  </ul>
                </Show>
              </div>
              <aside class="studio-insights">
                <h3>Submission readiness</h3>
                <ul>
                  <li>
                    <Icon name={props.buildReady ? 'check' : 'info'} size={15} />
                    {props.buildReady
                      ? props.stale
                        ? 'The PDF is older than the source.'
                        : 'A successful PDF matches the source.'
                      : 'No successful PDF yet.'}
                  </li>
                  <li>
                    <Icon name={value().references.retracted ? 'warning' : 'check'} size={15} />
                    {value().references.retracted
                      ? `${value().references.retracted} retracted reference(s) need review.`
                      : 'No retracted references detected.'}
                  </li>
                  <li>
                    <Icon name={value().references.missingFields ? 'warning' : 'check'} size={15} />
                    {value().references.missingFields
                      ? `${value().references.missingFields} required reference fields missing.`
                      : 'Reference metadata looks complete.'}
                  </li>
                  <li>
                    <Icon name="lock" size={15} /> No account, timer or quota. This analysis ran
                    locally.
                  </li>
                </ul>
                <button class="secondary-button" onClick={props.onSubmission}>
                  Open submission preflight
                </button>
              </aside>
            </div>
          </>
        )}
      </Show>
    </section>
  );
}

function QualityEmpty(props: { onRun: () => void }) {
  return (
    <div class="studio-empty">
      <Icon name="check" size={24} />
      <h3>No quality check yet</h3>
      <p class="muted">Spell, grammar, labels, references, figures and environment balance.</p>
      <button class="primary-button" onClick={props.onRun}>
        Check the current file
      </button>
    </div>
  );
}

function TemplatesPanel(props: {
  templates: ManuscriptTemplate[];
  busy: boolean;
  canSwitch: boolean;
  checks: {
    templateId: string;
    checks: TemplateCheck[];
  } | null;
  onCreate: (id: string) => void;
  onSwitch: (id: string) => void;
  onCheck: (id: string) => void;
  onAskAgent: (instruction: string) => void;
}) {
  function fixChecks(template: ManuscriptTemplate) {
    const checks = props.checks;
    if (!checks || checks.templateId !== template.id) return;
    const missing = checks.checks.filter(
      (check) => check.status === 'fail' || check.status === 'warn',
    );
    if (missing.length) props.onAskAgent(venueComplianceBrief(template, missing));
  }
  return (
    <section class="studio-section">
      <div class="studio-section-head">
        <div>
          <h3>Start from a venue template</h3>
          <p class="muted">
            Publisher classes are never bundled. Loom checks whether the class is installed and
            shows what the venue requires before you submit.
          </p>
        </div>
      </div>
      <Show
        when={props.templates.length}
        fallback={
          <p class="muted">
            Loading the gallery… If this stays empty, leave and reopen the Templates tab.
          </p>
        }
      >
        <div class="studio-template-grid">
          <For each={props.templates}>
            {(template) => (
              <article class="studio-template-card">
                <div class="studio-template-top">
                  <span class="studio-chip">{template.venue}</span>
                  <Show when={template.accessibility}>
                    <span class="studio-chip good">PDF/UA-2 preset</span>
                  </Show>
                </div>
                <h4>{template.name}</h4>
                <p>{template.description}</p>
                <dl class="studio-template-meta">
                  <div>
                    <dt>Engine</dt>
                    <dd>{template.engine}</dd>
                  </div>
                  <div>
                    <dt>References</dt>
                    <dd>{template.bibliography}</dd>
                  </div>
                  <div>
                    <dt>Files</dt>
                    <dd>{template.fileCount}</dd>
                  </div>
                  <Show when={template.classFile}>
                    <div>
                      <dt>Class</dt>
                      <dd>{template.classFile}</dd>
                    </div>
                  </Show>
                </dl>
                <details>
                  <summary>Compliance checklist</summary>
                  <ul>
                    <For each={template.compliance}>{(item) => <li>{item}</li>}</For>
                  </ul>
                </details>
                <button
                  class="primary-button"
                  disabled={props.busy}
                  onClick={() => props.onCreate(template.id)}
                >
                  Create project
                </button>
                <Show when={props.canSwitch}>
                  <div class="studio-inline-actions">
                    <button
                      class="secondary-button"
                      disabled={props.busy}
                      onClick={() => props.onSwitch(template.id)}
                    >
                      Switch this paper
                    </button>
                    <button
                      class="text-button"
                      disabled={props.busy}
                      onClick={() => props.onCheck(template.id)}
                    >
                      Check compliance
                    </button>
                  </div>
                  <Show when={props.checks?.templateId === template.id}>
                    <ul class="studio-checks compact">
                      <For each={props.checks!.checks}>
                        {(check) => (
                          <li classList={{ [check.status]: true }}>
                            <Icon
                              name={
                                check.status === 'pass'
                                  ? 'check'
                                  : check.status === 'fail'
                                    ? 'warning'
                                    : 'info'
                              }
                              size={14}
                            />
                            <div>
                              <strong>{check.label}</strong>
                              <p>{check.detail}</p>
                            </div>
                          </li>
                        )}
                      </For>
                    </ul>
                    <Show
                      when={props.checks!.checks.some(
                        (check) => check.status === 'fail' || check.status === 'warn',
                      )}
                    >
                      <button
                        class="text-button"
                        disabled={props.busy}
                        onClick={() => fixChecks(template)}
                      >
                        Fix missing requirements with assistant
                      </button>
                    </Show>
                  </Show>
                </Show>
              </article>
            )}
          </For>
        </div>
      </Show>
    </section>
  );
}

function SubmissionPanel(props: {
  report: SubmissionReport | null;
  accessibility: AccessibilityReport | null;
  manifest: unknown;
  busy: boolean;
  buildReady: boolean;
  onRefresh: () => void;
  onAccessibility: () => void;
  onExport: () => void;
  onManifest: () => void;
  onPortable: () => void;
  onCreatePdf: () => void;
  onLocate: (path: string, line: number) => void;
  onAskAgent: () => void;
}) {
  return (
    <section class="studio-section">
      <div class="studio-section-head">
        <div>
          <h3>Submission preflight</h3>
          <p class="muted">
            Check the files for your arXiv ZIP. Save exports outside the project folder. Nothing is
            uploaded.
          </p>
        </div>
        <div class="studio-inline-actions">
          <button class="secondary-button" disabled={props.busy} onClick={props.onRefresh}>
            Refresh checks
          </button>
          <button class="secondary-button" disabled={props.busy} onClick={props.onAccessibility}>
            Accessibility check
          </button>
        </div>
      </div>
      <Show
        when={props.report}
        fallback={<p class="muted">Run Refresh checks to prepare the bundle.</p>}
      >
        {(report) => (
          <>
            <div class="studio-kpis compact">
              <Kpi label="Figures" value={report().figures} />
              <Kpi label="Citations" value={report().citations} />
              <Kpi
                label="Source size"
                value={`${(report().sourceBytes / 1024 / 1024).toFixed(1)} MB`}
              />
              <Kpi
                label=".bbl"
                value={report().bblAvailable ? 'included' : 'missing'}
                tone={report().bblAvailable ? 'good' : 'warn'}
              />
            </div>
            <ul class="studio-checks">
              <For each={report().checks}>
                {(check) => (
                  <li classList={{ [check.status]: true }}>
                    <Icon
                      name={
                        check.status === 'pass'
                          ? 'check'
                          : check.status === 'fail'
                            ? 'warning'
                            : 'info'
                      }
                      size={16}
                    />
                    <div>
                      <strong>{check.label}</strong>
                      <p>{check.detail}</p>
                    </div>
                  </li>
                )}
              </For>
            </ul>
            <div class="studio-inline-actions">
              <button class="primary-button" disabled={props.busy} onClick={props.onExport}>
                Export arXiv ZIP
              </button>
              <button class="secondary-button" disabled={props.busy} onClick={props.onManifest}>
                Export build manifest
              </button>
              <button class="secondary-button" disabled={props.busy} onClick={props.onPortable}>
                Export portable archive
              </button>
              <Show when={!props.buildReady}>
                <button class="secondary-button" onClick={props.onCreatePdf}>
                  Compile first
                </button>
              </Show>
            </div>
            <details class="studio-details">
              <summary>Included files ({report().included.length})</summary>
              <ul class="studio-file-list">
                <For each={report().included}>{(path) => <li>{path}</li>}</For>
              </ul>
            </details>
            <Show when={report().excluded.length}>
              <details class="studio-details">
                <summary>Excluded files ({report().excluded.length})</summary>
                <ul class="studio-file-list">
                  <For each={report().excluded}>
                    {(entry) => (
                      <li>
                        {entry.path} · {entry.reason}
                      </li>
                    )}
                  </For>
                </ul>
              </details>
            </Show>
            <Show when={report().warnings.length}>
              <details class="studio-details" open>
                <summary>Warnings</summary>
                <ul>
                  <For each={report().warnings}>{(warning) => <li>{warning}</li>}</For>
                </ul>
              </details>
            </Show>
          </>
        )}
      </Show>
      <Show when={props.accessibility}>
        {(report) => (
          <div class="studio-accessibility">
            <h4>Accessible PDF · {report().engine}</h4>
            <ul class="studio-checks">
              <For each={report().checks}>
                {(check) => (
                  <li classList={{ [check.status]: true }}>
                    <Icon
                      name={
                        check.status === 'pass'
                          ? 'check'
                          : check.status === 'fail'
                            ? 'warning'
                            : 'info'
                      }
                      size={16}
                    />
                    <div>
                      <strong>{check.label}</strong>
                      <p>{check.detail}</p>
                    </div>
                  </li>
                )}
              </For>
            </ul>
            <Show when={report().veraPdf}>
              {(vera) => <p class={vera().passed ? 'studio-success' : 'muted'}>{vera().message}</p>}
            </Show>
            <Show when={report().figures.length}>
              <h4>Figure alt text</h4>
              <ul class="studio-alt-list">
                <For each={report().figures}>
                  {(figure) => (
                    <li>
                      <button
                        class="text-button"
                        onClick={() => props.onLocate(figure.path, figure.line)}
                      >
                        {figure.path}:{figure.line}
                      </button>
                      <span classList={{ missing: !figure.alt }}>
                        {figure.alt ??
                          'Missing alt text — describe the information the figure conveys.'}
                      </span>
                    </li>
                  )}
                </For>
              </ul>
            </Show>
          </div>
        )}
      </Show>
      <p class="muted">
        The agent can prepare missing metadata and fix preflight findings, but it cannot certify
        publisher acceptance or scientific correctness.
      </p>
      <button class="text-button" onClick={props.onAskAgent}>
        Ask the agent to prepare this submission
      </button>
    </section>
  );
}

function RevisionPanel(props: {
  report: RevisionReport;
  text: { path: string; text: string } | null;
  selected: Set<number>;
  onSelect: (path: string) => void;
  onToggle: (index: number) => void;
  onApply: () => void;
  applying: boolean;
  onLocate: (path: string, line: number) => void;
}) {
  const active = createMemo(() =>
    props.report.files.find((file) => file.path === props.text?.path),
  );
  const hunks = createMemo(() => (active() ? parseHunks(active()!.patch) : []));
  return (
    <div class="studio-revision">
      <ul class="studio-revision-files">
        <For each={props.report.files}>
          {(file) => (
            <li classList={{ active: props.text?.path === file.path }}>
              <button class="studio-revision-file" onClick={() => props.onSelect(file.path)}>
                <span class="studio-chip">{file.status}</span>
                <span>{file.path}</span>
                <small>
                  +{file.additions} −{file.deletions}
                </small>
              </button>
              <button
                class="text-button"
                disabled={file.status === 'removed'}
                onClick={() => props.onLocate(file.path, 1)}
              >
                Open
              </button>
            </li>
          )}
        </For>
      </ul>
      <Show
        when={props.text && active()}
        fallback={<p class="muted">Choose a file to inspect its prose changes.</p>}
      >
        <div class="studio-hunks">
          <div class="studio-inline-actions">
            <button class="primary-button" disabled={!props.selected.size} onClick={props.onApply}>
              Restore selected hunks
            </button>
            <span class="muted">
              {props.selected.size} of {hunks().length} hunks selected
            </span>
          </div>
          <For each={hunks()}>
            {(hunk, index) => (
              <label class="studio-hunk">
                <input
                  type="checkbox"
                  checked={props.selected.has(index())}
                  onChange={() => props.onToggle(index())}
                />
                <div>
                  <code class="studio-hunk-heading">{hunk.header}</code>
                  <pre>
                    <For each={hunk.oldLines}>
                      {(line) => <div class="studio-hunk-line removed">− {line || ' '}</div>}
                    </For>
                    <For each={hunk.newLines}>
                      {(line) => <div class="studio-hunk-line added">+ {line || ' '}</div>}
                    </For>
                  </pre>
                </div>
              </label>
            )}
          </For>
        </div>
      </Show>
      <p class="muted">{props.report.latexdiff.message}</p>
    </div>
  );
}

function PrivacyPanel(props: {
  manifest: unknown;
  onManifest: () => void;
  onPortable: () => void;
}) {
  return (
    <section class="studio-section studio-privacy">
      <div class="studio-section-head">
        <div>
          <h3>Private by default</h3>
          <p class="muted">
            Loom has no analytics, no crash upload and no account. This page is the complete
            data-flow list.
          </p>
        </div>
        <span class="studio-chip good">0 telemetry endpoints</span>
      </div>
      <div class="studio-privacy-grid">
        <article>
          <h4>
            <Icon name="lock" size={17} /> Stays on this computer
          </h4>
          <ul>
            <li>Every .tex, .bib, figure and build setting in your project folder.</li>
            <li>Checkpoints, review comments, build logs, tool versions and the crash log.</li>
            <li>Your editor recovery journal and the local search index.</li>
          </ul>
        </article>
        <article>
          <h4>
            <Icon name="plug" size={17} /> Leaves only when you ask
          </h4>
          <ul>
            <li>
              <strong>GitHub Releases</strong> receives a version check, the app version and an
              anonymous updater identifier when you press Check for updates.
            </li>
            <li>
              <strong>arXiv</strong> receives your search text when you search arXiv.
            </li>
            <li>
              <strong>Crossref or OpenAlex</strong> receives the DOI/title when you press Look up.
            </li>
            <li>
              <strong>Your agent provider</strong> receives the prompt and selected files according
              to that program’s own settings. Loom never proxies or stores credentials.
            </li>
          </ul>
        </article>
        <article>
          <h4>
            <Icon name="file" size={17} /> Portable exit
          </h4>
          <p>
            Export everything writes one ZIP with the paper, review comments, checkpoints, build
            settings and a reproducibility manifest. Any LaTeX editor can open the paper folder.
          </p>
          <div class="studio-inline-actions">
            <button class="secondary-button" onClick={props.onPortable}>
              Export portable archive
            </button>
            <button class="secondary-button" onClick={props.onManifest}>
              Export manifest
            </button>
          </div>
        </article>
        <article>
          <h4>
            <Icon name="shieldCheck" size={17} /> Release integrity
          </h4>
          <ul>
            <li>SHA-256 checksums published beside every AppImage.</li>
            <li>SBOM generated from the locked dependency graph.</li>
            <li>Source is GPL-3.0-or-later; no feature paywall on compile, offline or AI.</li>
            <li>Build manifest records engine, TeX distribution, packages and source hashes.</li>
          </ul>
        </article>
      </div>
      <Show when={props.manifest}>
        <details class="studio-details">
          <summary>Current build manifest</summary>
          <pre>{JSON.stringify(props.manifest, null, 2).slice(0, 100_000)}</pre>
        </details>
      </Show>
    </section>
  );
}

/**
 * Better BibTeX accepts CSL-JSON for import and sync. Keep the mapping small,
 * deterministic and free of local paths.
 */
export function cslType(type: string): string {
  const value = type.toLowerCase();
  if (value.includes('article') || value.includes('journal')) return 'article-journal';
  if (value.includes('proceedings') || value.includes('conference')) return 'paper-conference';
  if (value.includes('book')) return 'book';
  if (value.includes('thesis') || value.includes('dissertation')) return 'thesis';
  if (value.includes('report')) return 'report';
  return 'article-journal';
}

function cslJson(records: ReferenceRecord[]): string {
  return JSON.stringify(
    records.map((record) => ({
      id: record.key,
      type: cslType(record.type),
      title: record.title,
      author: record.authors
        ? record.authors.split(/,| and /).map((name) => ({ literal: name.trim() }))
        : [],
      issued: record.year ? { 'date-parts': [[Number(record.year) || record.year]] } : undefined,
      DOI: record.doi || undefined,
    })),
    null,
    2,
  );
}
