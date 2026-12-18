import { cacheCover } from '../projects/thumbnail';
import { createEffect, createMemo, createSignal, onCleanup, onMount, For, Show } from 'solid-js';
import {
  GlobalWorkerOptions,
  getDocument,
  TextLayer,
  type PDFDocumentProxy,
  type PDFPageProxy,
  type RenderTask,
} from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { LatexWorkspace } from './workspace';
import type { ManuscriptWorkspace } from '../manuscript/workspace';
import type { ManuscriptComment } from '../../contracts/manuscript';
GlobalWorkerOptions.workerSrc = workerUrl;
const zoomLevels = [1, 1.25, 1.5, 2, 3];

/** Paginated virtualization: one page/canvas/text layer is mounted at any time. */
export function PdfViewer(props: {
  latex: LatexWorkspace;
  studio: ManuscriptWorkspace;
  onSource: () => void;
  onComments: () => void;
  position: { page: number; zoom: number; scroll: number };
  savePosition: (position: { page: number; zoom: number; scroll: number }) => void;
}) {
  const [pdf, setPdf] = createSignal<PDFDocumentProxy | null>(null);
  const [pageNumber, setPageNumber] = createSignal(props.position.page);
  const [zoom, setZoom] = createSignal(props.position.zoom);
  const [width, setWidth] = createSignal(400);
  const [loading, setLoading] = createSignal(false);
  const [rendering, setRendering] = createSignal(false);
  const [error, setError] = createSignal('');
  const [pageSize, setPageSize] = createSignal({ width: 612, height: 792, scale: 1 });
  const [loadedBuild, setLoadedBuild] = createSignal('');
  const [commentMode, setCommentMode] = createSignal(false);
  const [draft, setDraft] = createSignal<{ page: number; x: number; y: number } | null>(null);
  const [commentBody, setCommentBody] = createSignal('');
  const [commentSeverity, setCommentSeverity] = createSignal<ManuscriptComment['severity']>('note');
  const [activeComment, setActiveComment] = createSignal<string | null>(null);
  const [savingComment, setSavingComment] = createSignal(false);
  const pageComments = createMemo(() =>
    props.studio
      .comments()
      .filter(
        (comment) => comment.page === pageNumber() && comment.x !== null && comment.y !== null,
      ),
  );
  let scroller!: HTMLDivElement,
    canvas!: HTMLCanvasElement,
    text!: HTMLDivElement,
    sheet!: HTMLDivElement;
  let rememberedScroll = props.position.scroll;
  let selectedPoint: { x: number; y: number; page: number } | null = null;
  let generation = 0;
  let cachedBuild = '';
  const canMap = () =>
    !loading() &&
    !rendering() &&
    loadedBuild() === props.latex.state()?.successful?.id &&
    !props.latex.stale();
  const persist = () =>
    props.savePosition({
      page: pageNumber(),
      zoom: zoom(),
      scroll: scroller?.scrollTop ?? rememberedScroll,
    });
  onMount(() => {
    void props.studio.loadReview();
    const observer = new ResizeObserver(() => setWidth(Math.max(180, scroller.clientWidth - 40)));
    observer.observe(scroller);
    onCleanup(() => observer.disconnect());
  });
  const buildKey = createMemo(() => {
    const state = props.latex.state();
    return state?.successful ? `${state.projectId}:${state.successful.id}` : '';
  });
  createEffect(() => {
    const key = buildKey();
    if (!key) return;
    const [projectId, buildId] = key.split(':');
    const current = ++generation;
    let task: ReturnType<typeof getDocument> | undefined;
    setLoading(true);
    setError('');
    void props.latex
      .request({ type: 'pdf', projectId, buildId })
      .then(async (value) => {
        if (current !== generation) return;
        if (value?.kind !== 'pdf') {
          setError('The PDF could not be loaded. Recompile or reconnect and retry.');
          setLoading(false);
          return;
        }
        try {
          const data = Uint8Array.from(atob(value.data), (c) => c.charCodeAt(0));
          task = getDocument({ data, useSystemFonts: true });
          const document = await task.promise;
          if (current !== generation) {
            void task?.destroy();
            return;
          }
          rememberedScroll = scroller.scrollTop || rememberedScroll;
          setPageNumber((n) => Math.max(1, Math.min(n, document.numPages)));
          setPdf(document);
          setLoadedBuild(buildId);
          setLoading(false);
        } catch {
          if (current === generation) {
            setError('PDF.js could not read this PDF. Recompile and check the build log.');
            setLoading(false);
          }
        }
      })
      .catch(() => {
        if (current === generation) {
          setError('The PDF could not be loaded. Recompile or reconnect and retry.');
          setLoading(false);
        }
      });
    onCleanup(() => {
      ++generation;
      void task?.destroy();
    });
  });
  createEffect(() => {
    const document = pdf(),
      number = pageNumber(),
      availableWidth = width(),
      factor = zoom();
    const target = props.latex.target();
    if (!document) return;
    let disposed = false,
      render: RenderTask | undefined,
      layer: TextLayer | undefined,
      page: PDFPageProxy | undefined;
    const surface = window.document.createElement('canvas');
    surface.setAttribute('aria-label', `Rendered PDF page ${number}`);
    canvas.replaceWith(surface);
    canvas = surface;
    const textSurface = window.document.createElement('div');
    textSurface.className = 'textLayer';
    text.replaceWith(textSurface);
    text = textSurface;
    setRendering(true);
    setError('');
    selectedPoint = null;
    let pageRequest: Promise<PDFPageProxy>;
    try {
      pageRequest = document.getPage(number);
    } catch {
      setRendering(false);
      return;
    }
    void pageRequest
      .then(async (p) => {
        page = p;
        if (disposed) return;
        const original = p.getViewport({ scale: 1 });
        const scale = Math.max(0.1, availableWidth / original.width) * factor;
        const viewport = p.getViewport({ scale });
        const ratio = Math.min(
          window.devicePixelRatio || 1,
          Math.sqrt(8_000_000 / (viewport.width * viewport.height)),
        );
        surface.width = Math.max(1, Math.floor(viewport.width * ratio));
        surface.height = Math.max(1, Math.floor(viewport.height * ratio));
        surface.style.width = `${viewport.width}px`;
        surface.style.height = `${viewport.height}px`;
        sheet.style.width = `${viewport.width}px`;
        sheet.style.height = `${viewport.height}px`;
        sheet.style.setProperty('--total-scale-factor', String(scale));
        setPageSize({ width: original.width, height: original.height, scale });
        textSurface.replaceChildren();
        render = p.render({ canvas, viewport, transform: [ratio, 0, 0, ratio, 0, 0] });
        const textContent = await p.getTextContent();
        if (disposed) return;
        layer = new TextLayer({
          textContentSource: textContent,
          viewport,
          container: textSurface,
        });
        await Promise.all([render.promise, layer.render()]);
        if (disposed) return;
        if (
          number === 1 &&
          loadedBuild() &&
          loadedBuild() !== cachedBuild &&
          loadedBuild() === props.latex.state()?.successful?.id
        ) {
          cachedBuild = loadedBuild();
          cacheCover(props.latex.state()!.projectId, surface);
        }
        setRendering(false);
        if (target && target.buildId === loadedBuild() && target.page === number)
          scroller.scrollTop = Math.max(0, target.y * scale - scroller.clientHeight * 0.35);
        else scroller.scrollTop = rememberedScroll;
        persist();
      })
      .catch((e: unknown) => {
        if (!disposed && (e as { name?: string }).name !== 'RenderingCancelledException') {
          setRendering(false);
          setError('This page could not be rendered. Try another page or recompile.');
        }
      });
    onCleanup(() => {
      disposed = true;
      render?.cancel();
      layer?.cancel();
      if (render) void render.promise.catch(() => {}).then(() => page?.cleanup());
      else page?.cleanup();
      surface.width = surface.height = 0;
      textSurface.replaceChildren();
    });
  });
  createEffect(() => {
    const target = props.latex.target();
    if (target?.buildId === loadedBuild()) {
      rememberedScroll = 0;
      setPageNumber(Math.max(1, Math.min(target.page, pdf()?.numPages ?? 1)));
    }
  });
  function navigate(value: number) {
    if (!pdf()) return;
    rememberedScroll = 0;
    setPageNumber(Math.max(1, Math.min(Math.floor(value) || 1, pdf()!.numPages)));
    persist();
  }
  function point(event: MouseEvent | PointerEvent) {
    const rect = sheet.getBoundingClientRect(),
      size = pageSize();
    return {
      page: pageNumber(),
      x: Math.max(0, Math.min(size.width, (event.clientX - rect.left) / size.scale)),
      y: Math.max(0, Math.min(size.height, (event.clientY - rect.top) / size.scale)),
    };
  }
  function normalizedPoint(event: MouseEvent) {
    const rect = sheet.getBoundingClientRect();
    return {
      page: pageNumber(),
      x: Math.max(0, Math.min(1, (event.clientX - rect.left) / Math.max(1, rect.width))),
      y: Math.max(0, Math.min(1, (event.clientY - rect.top) / Math.max(1, rect.height))),
    };
  }
  function beginComment(event?: MouseEvent) {
    if (!commentMode() || !pdf()) return;
    event?.preventDefault();
    event?.stopPropagation();
    if (draft() || savingComment()) return;
    setDraft(event ? normalizedPoint(event) : { page: pageNumber(), x: 0.5, y: 0.5 });
    setActiveComment(null);
    requestAnimationFrame(() =>
      document.querySelector<HTMLTextAreaElement>('.pdf-comment-form textarea')?.focus(),
    );
  }
  async function saveDraft() {
    if (savingComment()) return;
    const at = draft();
    const body = commentBody().trim();
    if (!at || !body) return;
    setSavingComment(true);
    const now = new Date().toISOString();
    const comment: ManuscriptComment = {
      id: crypto.randomUUID(),
      page: at.page,
      x: at.x,
      y: at.y,
      path: null,
      line: null,
      quote: '',
      body,
      author: 'Reviewer',
      createdAt: now,
      updatedAt: now,
      resolved: false,
      severity: commentSeverity(),
    };
    try {
      const saved = await props.studio.saveComment(comment);
      if (!saved) return;
      setDraft(null);
      setCommentBody('');
      setCommentSeverity('note');
    } finally {
      setSavingComment(false);
    }
  }
  async function showSource(location?: { x: number; y: number; page: number }) {
    const rect = sheet.getBoundingClientRect(),
      container = scroller.getBoundingClientRect();
    const center = {
      page: pageNumber(),
      x: pageSize().width / 2,
      y: Math.min(
        pageSize().height,
        Math.max(0, (container.top - rect.top + scroller.clientHeight / 2) / pageSize().scale),
      ),
    };
    const value = location ?? selectedPoint ?? center;
    if (!canMap()) return;
    await props.latex.reverse(value.page, value.x, value.y, loadedBuild());
    props.onSource();
  }
  onCleanup(persist);
  return (
    <div class="pdf-viewer" aria-label="Compiled PDF viewer">
      <div class="pdf-reading-controls">
        <button
          aria-label="Previous PDF page"
          disabled={!pdf() || pageNumber() <= 1}
          onClick={() => navigate(pageNumber() - 1)}
        >
          ‹
        </button>
        <label>
          Page{' '}
          <input
            aria-label="PDF page number"
            type="number"
            min="1"
            max={pdf()?.numPages ?? 1}
            value={pageNumber()}
            onChange={(e) => navigate(Number(e.currentTarget.value))}
            onKeyDown={(e) => {
              if (e.key === 'Enter') navigate(Number(e.currentTarget.value));
            }}
          />
        </label>
        <span>of {pdf()?.numPages ?? '…'}</span>
        <button
          aria-label="Next PDF page"
          disabled={!pdf() || pageNumber() >= pdf()!.numPages}
          onClick={() => navigate(pageNumber() + 1)}
        >
          ›
        </button>
        <label class="pdf-zoom-label">
          Zoom{' '}
          <select
            aria-label="PDF zoom"
            disabled={loading()}
            value={zoom()}
            onChange={(e) => {
              rememberedScroll = scroller.scrollTop;
              setZoom(Number(e.currentTarget.value));
              persist();
            }}
          >
            <For each={zoomLevels}>
              {(level) => (
                <option value={level}>{level === 1 ? 'Fit width' : level * 100 + '%'}</option>
              )}
            </For>
          </select>
        </label>
        <button
          class="pdf-source-action"
          disabled={!pdf() || !canMap()}
          onClick={() => void showSource()}
        >
          Show source
        </button>
        <button
          class="pdf-source-action"
          aria-pressed={commentMode()}
          classList={{ active: commentMode() }}
          disabled={!pdf()}
          onClick={() => {
            setCommentMode((value) => !value);
            setActiveComment(null);
          }}
        >
          {commentMode()
            ? 'Done commenting'
            : `Comment${pageComments().length ? ` · ${pageComments().length}` : ''}`}
        </button>
      </div>
      <Show when={commentMode()}>
        <div class="pdf-comment-drawer" role="region" aria-label="PDF comments">
          <div class="pdf-comment-drawer-head">
            <strong>Comments on page {pageNumber()}</strong>
            <Show when={!draft()}>
              <button class="text-button" onClick={() => beginComment()}>
                Add at page center
              </button>
            </Show>
            <button class="text-button" onClick={() => setCommentMode(false)}>
              Close
            </button>
          </div>
          <Show when={props.studio.error()}>
            <p role="alert">{props.studio.error()}</p>
          </Show>
          <Show when={draft()}>
            <div class="pdf-comment-form">
              <label>
                New comment on page {draft()!.page}
                <textarea
                  disabled={savingComment()}
                  rows="3"
                  maxLength={4000}
                  value={commentBody()}
                  onInput={(event) => setCommentBody(event.currentTarget.value)}
                  placeholder="What should change here?"
                />
              </label>
              <div class="pdf-comment-form-row">
                <select
                  disabled={savingComment()}
                  aria-label="Comment severity"
                  value={commentSeverity()}
                  onChange={(event) =>
                    setCommentSeverity(event.currentTarget.value as ManuscriptComment['severity'])
                  }
                >
                  <option value="note">Note</option>
                  <option value="suggestion">Suggestion</option>
                  <option value="issue">Issue</option>
                </select>
                <button
                  class="primary-button"
                  disabled={!commentBody().trim() || savingComment()}
                  onClick={() => void saveDraft()}
                >
                  {savingComment() ? 'Saving…' : 'Save comment'}
                </button>
                <button
                  class="secondary-button"
                  disabled={savingComment()}
                  onClick={() => {
                    setDraft(null);
                    setCommentBody('');
                    setCommentSeverity('note');
                  }}
                >
                  Cancel
                </button>
              </div>
            </div>
          </Show>
          <Show when={!pageComments().length && !draft()}>
            <p class="pdf-comment-hint">
              Click anywhere on the page to leave a comment. Comments are stored locally and can be
              exported as an annotated PDF.
            </p>
          </Show>
          <ul class="pdf-comment-list">
            <For each={pageComments()}>
              {(comment) => (
                <li
                  classList={{
                    active: activeComment() === comment.id,
                    resolved: comment.resolved,
                    [comment.severity]: true,
                  }}
                >
                  <div>
                    <span class={`pdf-comment-severity ${comment.severity}`}>
                      {comment.severity}
                    </span>
                    <p>{comment.body}</p>
                  </div>
                  <div class="pdf-comment-actions">
                    <button
                      class="text-button"
                      disabled={savingComment()}
                      onClick={() =>
                        void props.studio.saveComment({
                          ...comment,
                          resolved: !comment.resolved,
                          updatedAt: new Date().toISOString(),
                        })
                      }
                    >
                      {comment.resolved ? 'Reopen' : 'Resolve'}
                    </button>
                    <button
                      class="text-button"
                      disabled={savingComment()}
                      onClick={() => void props.studio.deleteComment(comment.id)}
                    >
                      Delete
                    </button>
                  </div>
                </li>
              )}
            </For>
          </ul>
        </div>
      </Show>
      <div class="pdf-load-status" role="status">
        {loading()
          ? 'Loading PDF…'
          : rendering()
            ? 'Rendering page…'
            : `Page ${pageNumber()} · Select text or double-click a passage to show source`}
      </div>
      <Show when={error()}>
        <div class="pdf-inline-error" role="alert">
          {error()}
          <button onClick={() => void props.latex.compile()}>Update PDF</button>
        </div>
      </Show>
      <div
        class="pdf-scroll compiled-scroll"
        ref={scroller}
        tabIndex={0}
        aria-label="PDF pages. Use Page Up and Page Down to change pages, Home or End to jump."
        onScroll={() => {
          rememberedScroll = scroller.scrollTop;
          persist();
        }}
        onKeyDown={(event) => {
          if (event.key === 'PageDown' || event.key === 'ArrowRight') {
            event.preventDefault();
            navigate(pageNumber() + 1);
          } else if (event.key === 'PageUp' || event.key === 'ArrowLeft') {
            event.preventDefault();
            navigate(pageNumber() - 1);
          } else if (event.key === 'Home') {
            event.preventDefault();
            navigate(1);
          } else if (event.key === 'End') {
            event.preventDefault();
            navigate(pdf()?.numPages ?? 1);
          } else if (event.key === '+' || event.key === '=') {
            event.preventDefault();
            rememberedScroll = scroller.scrollTop;
            setZoom((value) => zoomLevels.find((level) => level > value) ?? 3);
            persist();
          } else if (event.key === '-') {
            event.preventDefault();
            rememberedScroll = scroller.scrollTop;
            setZoom((value) => zoomLevels[Math.max(0, zoomLevels.indexOf(value) - 1)]);
            persist();
          } else if (event.key === '0') {
            event.preventDefault();
            rememberedScroll = scroller.scrollTop;
            setZoom(1);
            persist();
          }
        }}
        aria-busy={loading() || rendering()}
      >
        <div
          class="pdf-sheet"
          ref={sheet}
          role="document"
          aria-label={`PDF page ${pageNumber()}`}
          onPointerUp={(event) => {
            selectedPoint = point(event);
            if (commentMode()) beginComment(event);
          }}
          onDblClick={(event) => {
            if (!commentMode()) void showSource(point(event));
          }}
        >
          <canvas ref={canvas} aria-label={`Rendered PDF page ${pageNumber()}`} />
          <div class="textLayer" ref={text} />
          <For each={pageComments()}>
            {(comment) => (
              <button
                class="pdf-comment-marker"
                classList={{ resolved: comment.resolved, [comment.severity]: true }}
                style={{ left: `${(comment.x ?? 0) * 100}%`, top: `${(comment.y ?? 0) * 100}%` }}
                aria-label={`${comment.severity} comment: ${comment.body.slice(0, 80)}`}
                title={comment.body}
                onPointerDown={(event) => event.stopPropagation()}
                onPointerUp={(event) => event.stopPropagation()}
                onClick={(event) => {
                  event.stopPropagation();
                  setCommentMode(true);
                  setActiveComment(comment.id);
                  requestAnimationFrame(() =>
                    document
                      .querySelector<HTMLElement>('.pdf-comment-list li.active button')
                      ?.focus(),
                  );
                }}
              />
            )}
          </For>
          <Show
            when={
              props.latex.target()?.page === pageNumber() &&
              props.latex.target()?.buildId === loadedBuild()
            }
          >
            <div
              class="pdf-source-marker"
              style={{ top: `${(props.latex.target()?.y ?? 0) * pageSize().scale}px` }}
            />
          </Show>
        </div>
      </div>
    </div>
  );
}
