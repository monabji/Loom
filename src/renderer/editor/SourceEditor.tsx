import { languageExtensions } from '../latex/editor';
import { qualityExtensions } from '../latex/quality';
import type { ManuscriptWorkspace } from '../manuscript/workspace';
import type { LatexWorkspace } from '../latex/workspace';
import { createEffect, createMemo, createSignal, onCleanup } from 'solid-js';
import { EditorView, keymap, lineNumbers, highlightActiveLine } from '@codemirror/view';
import { EditorState, EditorSelection, Compartment, Prec } from '@codemirror/state';
import { defaultKeymap, indentWithTab } from '@codemirror/commands';
import {
  searchKeymap,
  highlightSelectionMatches,
  search,
  openSearchPanel,
} from '@codemirror/search';
import { StreamLanguage, syntaxHighlighting, HighlightStyle } from '@codemirror/language';
import { tags } from '@lezer/highlight';
import { stex } from '@codemirror/legacy-modes/mode/stex';
import { yCollab, yUndoManagerKeymap } from 'y-codemirror.next';
import type { ProjectWorkspace } from './documents';
import { projectSearchHighlights } from './searchHighlights';
import { proseStats, sectionCounts } from '../../domain/prose';
// Stock CodeMirror colors target light surfaces. Resolve every colored role through Loom's dark tokens.
const sourceHighlight = HighlightStyle.define([
  {
    tag: [
      tags.keyword,
      tags.tagName,
      tags.meta,
      tags.processingInstruction,
      tags.standard(tags.variableName),
    ],
    color: 'var(--syntax-command)',
  },
  { tag: tags.bracket, color: 'var(--syntax-brace)' },
  {
    tag: [tags.atom, tags.number, tags.string, tags.special(tags.variableName)],
    color: 'var(--syntax-option)',
  },
  { tag: tags.comment, color: 'var(--syntax-comment)' },
  { tag: tags.link, color: 'var(--accent-text)' },
  { tag: tags.invalid, color: 'var(--error)' },
]);
export type DocumentStats = {
  words: number;
  characters: number;
  selectionWords: number;
  selectionCharacters: number;
  readingMinutes: number;
  sections: Array<{ title: string; words: number }>;
};
/** Approximate prose statistics: comments and LaTeX control words are excluded. */
export function latexStats(text: string): { words: number; characters: number } {
  const stats = proseStats(text);
  return { words: stats.words, characters: text.length };
}
export function SourceEditor(props: {
  workspace: ProjectWorkspace;
  preferences?: import('../appearance/preferences').Appearance;
  latex: LatexWorkspace;
  manuscript: ManuscriptWorkspace;
  onStats?: (stats: DocumentStats) => void;
}) {
  let host!: HTMLDivElement;
  let view: EditorView | undefined;
  let statsTimer: ReturnType<typeof setTimeout> | undefined;
  const [editor, setEditor] = createSignal<EditorView>();
  function reportStats(target: EditorView) {
    if (!props.onStats) return;
    const text = target.state.doc.toString();
    const selected = target.state.selection.main;
    const all = proseStats(text);
    const selection = selected.empty
      ? { words: 0, characters: 0 }
      : proseStats(target.state.sliceDoc(selected.from, selected.to));
    props.onStats({
      words: all.words,
      characters: text.length,
      selectionWords: selection.words,
      selectionCharacters: target.state.sliceDoc(selected.from, selected.to).length,
      readingMinutes: all.readingMinutes,
      sections: sectionCounts(text)
        .slice(0, 40)
        .map((section) => ({ title: section.title, words: section.words })),
    });
  }
  const presentation = new Compartment();
  const presentationExtensions = () => [
    props.preferences?.numbers === false ? [] : lineNumbers(),
    props.preferences?.highlight === false ? [] : highlightActiveLine(),
    EditorView.theme({
      '.cm-scroller': { lineHeight: String((props.preferences?.leading ?? 14) / 10) },
    }),
  ];
  const wrap = new Compartment();
  const font = new Compartment();
  const projectSearch = new Compartment();
  const document = createMemo(() => {
    props.workspace.version();
    return props.workspace.live(props.workspace.active());
  });
  createEffect(() => {
    const w = props.workspace;
    const d = document();
    if (!d) return;
    const id = w.active();
    let cancelled = false;
    void d.ready.then(() => {
      if (cancelled || !d.initialized) return;
      const caret = w.caret(id);
      view = new EditorView({
        parent: host,
        state: EditorState.create({
          doc: d.doc.getText('source').toString(),
          selection: EditorSelection.single(
            Math.min(caret?.anchor ?? 0, d.doc.getText('source').length),
            Math.min(caret?.head ?? 0, d.doc.getText('source').length),
          ),
          extensions: [
            languageExtensions(w, props.latex, id),
            qualityExtensions({
              workspace: w,
              latex: props.latex,
              manuscript: props.manuscript,
              fileId: id,
            }),
            search({ top: true }),
            projectSearch.of(projectSearchHighlights(w.search.highlightQuery())),
            EditorView.updateListener.of((update) => {
              if (update.selectionSet || update.docChanged) {
                const selection = update.state.selection.main;
                w.saveCaret(id, {
                  anchor: selection.anchor,
                  head: selection.head,
                  scroll: update.view.scrollDOM.scrollTop,
                });
                if (props.onStats) {
                  clearTimeout(statsTimer);
                  statsTimer = setTimeout(() => {
                    if (!view || view !== update.view) return;
                    reportStats(update.view);
                  }, 160);
                }
              }
            }),
            presentation.of([]),
            highlightSelectionMatches(),
            StreamLanguage.define(stex),
            syntaxHighlighting(sourceHighlight),
            Prec.highest(
              EditorView.domEventHandlers({
                keydown(event) {
                  if (
                    !event.isComposing &&
                    (event.ctrlKey || event.metaKey) &&
                    !event.altKey &&
                    event.shiftKey &&
                    event.key.toLowerCase() === 'z'
                  ) {
                    event.preventDefault();
                    d.undo.redo();
                    return true;
                  }
                  return false;
                },
              }),
            ),
            keymap.of([
              ...yUndoManagerKeymap,
              ...searchKeymap,
              ...defaultKeymap,
              indentWithTab,
              {
                key: 'Mod-s',
                run: () => {
                  void w.flush();
                  return true;
                },
              },
            ]),
            yCollab(d.doc.getText('source'), undefined, { undoManager: d.undo }),
            wrap.of(w.wrap() ? EditorView.lineWrapping : []),
            font.of(EditorView.theme({ '&': { fontSize: `${w.font()}px` } })),
            EditorView.theme(
              {
                '&': {
                  height: '100%',
                  backgroundColor: 'var(--surface-editor)',
                  color: 'var(--text-primary)',
                },
                '.cm-scroller': { overflow: 'auto', fontFamily: 'var(--font-source)' },
                '.cm-content': { caretColor: 'var(--text-primary)' },
                '.cm-gutters': {
                  background: 'var(--surface-editor)',
                  color: 'var(--text-muted)',
                  border: 'none',
                },
                '.cm-activeLine': {
                  background: 'color-mix(in srgb, var(--focus) 9%, transparent)',
                },
                '&.cm-focused': { outline: 'none' },
                '.cm-cursor': { borderLeftColor: 'var(--text-primary)' },
              },
              { dark: true },
            ),
            EditorView.contentAttributes.of({
              'aria-label': 'LaTeX source editor',
              spellcheck: 'false',
            }),
          ],
        }),
      });
      setEditor(view);
      const initialView = view;
      requestAnimationFrame(() => {
        if (view === initialView) reportStats(initialView);
      });
      if (caret) view.scrollDOM.scrollTop = caret.scroll;
      view.dom.addEventListener('loom:find', () => openSearchPanel(view!));
      const locate = (event: Event) => {
        const target = (event as CustomEvent<{ offset: number; length: number }>).detail;
        const offset = Math.max(0, Math.min(target.offset, view!.state.doc.length));
        view!.dispatch({
          selection: {
            anchor: offset,
            head: Math.min(offset + target.length, view!.state.doc.length),
          },
          scrollIntoView: true,
        });
        view!.focus();
      };
      view.dom.addEventListener('loom:locate', locate);
    });
    onCleanup(() => {
      cancelled = true;
      clearTimeout(statsTimer);
      if (view) {
        const selection = view.state.selection.main;
        w.saveCaret(id, {
          anchor: selection.anchor,
          head: selection.head,
          scroll: view.scrollDOM.scrollTop,
        });
      }
      view?.destroy();
      view = undefined;
      setEditor(undefined);
    });
  });
  createEffect(() => {
    const current = editor(),
      query = props.workspace.search.highlightQuery();
    current?.dispatch({ effects: projectSearch.reconfigure(projectSearchHighlights(query)) });
  });
  createEffect(() => {
    const current = editor();
    current?.dispatch({ effects: presentation.reconfigure(presentationExtensions()) });
  });
  // Font and wrapping changes are handled by the editor's compartments.
  createEffect(() => {
    const wrapping = props.workspace.wrap(),
      size = props.workspace.font();
    view?.dispatch({
      effects: [
        wrap.reconfigure(wrapping ? EditorView.lineWrapping : []),
        font.reconfigure(EditorView.theme({ '&': { fontSize: `${size}px` } })),
      ],
    });
  });
  return <div class="live-editor" ref={host} />;
}
