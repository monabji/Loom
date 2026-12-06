import { hoverTooltip, keymap, type EditorView, type Tooltip } from '@codemirror/view';
import { linter, type Diagnostic } from '@codemirror/lint';
import type { Extension } from '@codemirror/state';
import katex from 'katex';
import 'katex/dist/katex.min.css';
import { hoverTarget, type HoverTarget } from '../../domain/prose';
import type { LatexWorkspace } from './workspace';
import type { ProjectWorkspace } from '../editor/documents';
import type { ManuscriptWorkspace } from '../manuscript/workspace';

function offsetAt(view: EditorView, line: number, column: number): number {
  const document = view.state.doc;
  const lineInfo = document.line(Math.max(1, Math.min(document.lines, line)));
  return Math.min(lineInfo.to, lineInfo.from + Math.max(0, column));
}

function tooltipCard(className: string): HTMLDivElement {
  const dom = document.createElement('div');
  dom.className = `loom-hover-card ${className}`;
  return dom;
}

function renderMath(dom: HTMLElement, target: Extract<HoverTarget, { kind: 'math' }>) {
  const title = document.createElement('div');
  title.className = 'loom-hover-label';
  title.textContent = 'Equation';
  dom.appendChild(title);
  const content = document.createElement('div');
  content.className = 'loom-hover-math';
  try {
    content.innerHTML = katex.renderToString(target.tex, {
      displayMode: target.display,
      throwOnError: false,
      strict: 'ignore',
      trust: false,
      output: 'html',
      maxExpand: 1000,
    });
  } catch {
    const fallback = document.createElement('code');
    fallback.textContent = target.tex;
    content.appendChild(fallback);
  }
  dom.appendChild(content);
  const source = document.createElement('code');
  source.className = 'loom-hover-source';
  source.textContent = target.display ? `\\[ ${target.tex} \\]` : `$ ${target.tex} $`;
  dom.appendChild(source);
}

function renderReference(
  dom: HTMLElement,
  target: Extract<HoverTarget, { kind: 'reference' }>,
  value: {
    definition: { path: string; line: number; title: string; kind: string } | null;
  },
) {
  const title = document.createElement('div');
  title.className = 'loom-hover-label';
  title.textContent = `\\${target.command}{${target.key}}`;
  dom.appendChild(title);
  const body = document.createElement('div');
  if (value.definition) {
    const label = document.createElement('strong');
    label.textContent = value.definition.title;
    body.appendChild(label);
    const where = document.createElement('span');
    where.className = 'loom-hover-muted';
    where.textContent = `${value.definition.kind} · ${value.definition.path}:${value.definition.line}`;
    body.appendChild(where);
  } else {
    body.className = 'loom-hover-warning';
    body.textContent = 'No matching \\label in this project. Compile to check the reference.';
  }
  dom.appendChild(body);
}

function renderCitation(
  dom: HTMLElement,
  target: Extract<HoverTarget, { kind: 'citation' }>,
  value: {
    records: Array<{
      key: string;
      title: string;
      authors: string;
      year: string;
      doi: string;
      path: string;
      retracted: boolean;
    }>;
  },
) {
  const title = document.createElement('div');
  title.className = 'loom-hover-label';
  title.textContent = `\\${target.command} · ${target.keys.length} key${target.keys.length === 1 ? '' : 's'}`;
  dom.appendChild(title);
  const list = document.createElement('div');
  list.className = 'loom-hover-citations';
  for (const key of target.keys) {
    const record = value.records.find((entry) => entry.key === key);
    const item = document.createElement('div');
    item.className = 'loom-hover-citation';
    if (!record || (!record.title && !record.authors)) {
      item.classList.add('loom-hover-warning');
      item.textContent = `${key} · not in any project bibliography`;
    } else {
      const heading = document.createElement('strong');
      heading.textContent = record.title || key;
      item.appendChild(heading);
      const meta = document.createElement('span');
      meta.className = 'loom-hover-muted';
      meta.textContent = [record.authors, record.year, record.doi].filter(Boolean).join(' · ');
      item.appendChild(meta);
      if (record.retracted) {
        const warning = document.createElement('span');
        warning.className = 'loom-hover-retracted';
        warning.textContent = 'Retracted source — verify before citing';
        item.appendChild(warning);
      }
    }
    list.appendChild(item);
  }
  dom.appendChild(list);
}

async function manuscriptHover(
  view: EditorView,
  pos: number,
  projects: ProjectWorkspace,
  fileId: string,
): Promise<Tooltip | null> {
  const projectId = projects.project()?.id;
  if (!projectId) return null;
  const text = view.state.doc.toString();
  const target = hoverTarget(text, pos);
  if (!target) return null;
  const dom = tooltipCard(target.kind);
  if (target.kind === 'math') {
    renderMath(dom, target);
    return { pos: target.from, end: target.to, above: true, create: () => ({ dom }) };
  }
  if (!window.loom) return null;
  const result = await window.loom.manuscript({
    type: 'hover',
    projectId,
    fileId,
    text,
    offset: pos,
  });
  if (!result.ok || result.value.kind !== 'hover' || !result.value.hover) return null;
  if (view.state.doc.toString() !== text || projects.project()?.id !== projectId) return null;
  const hover = result.value.hover;
  if (hover.kind === 'reference' && target.kind === 'reference')
    renderReference(dom, target, { definition: hover.definition });
  else if (hover.kind === 'citation' && target.kind === 'citation')
    renderCitation(dom, target, { records: hover.records });
  else return null;
  return { pos: target.from, end: target.to, above: true, create: () => ({ dom }) };
}

export function qualityExtensions(options: {
  workspace: ProjectWorkspace;
  latex: LatexWorkspace;
  manuscript: ManuscriptWorkspace;
  fileId: string;
}): Extension {
  const { workspace, manuscript, fileId } = options;
  return [
    hoverTooltip((view, pos) => manuscriptHover(view, pos, workspace, fileId), { hoverTime: 320 }),
    linter(
      async (view) => {
        const projectId = workspace.project()?.id;
        if (!projectId || !window.loom) return [];
        const text = view.state.doc.toString();
        const result = await window.loom.manuscript({
          type: 'lint',
          projectId,
          fileId,
          text,
        });
        if (
          !result.ok ||
          result.value.kind !== 'lint' ||
          view.state.doc.toString() !== text ||
          workspace.project()?.id !== projectId
        )
          return [];
        const currentPath = workspace.file()?.path;
        return result.value.issues
          .filter(
            (issue) =>
              issue.path === currentPath &&
              issue.severity !== 'info' &&
              issue.rule !== 'unused-bib-entry',
          )
          .slice(0, 200)
          .map((issue): Diagnostic => {
            const from = offsetAt(view, issue.line, issue.column);
            const to = Math.min(view.state.doc.length, from + Math.max(1, issue.length));
            const expected = view.state.doc.sliceString(from, to);
            return {
              from,
              to,
              severity: issue.severity === 'error' ? 'error' : 'warning',
              message: issue.message,
              source: `Loom · ${issue.rule}`,
              actions: issue.suggestion
                ? [
                    {
                      name: 'Apply suggestion',
                      apply: (target) => {
                        if (
                          from > target.state.doc.length ||
                          target.state.doc.sliceString(from, to) !== expected
                        )
                          return;
                        target.dispatch({
                          changes: { from, to, insert: issue.suggestion! },
                        });
                      },
                    },
                  ]
                : undefined,
            };
          });
      },
      { delay: 900 },
    ),
    keymap.of([
      {
        key: 'Mod-Shift-f',
        run: () => {
          manuscript.setOpen(true);
          manuscript.setTab('quality');
          void manuscript.formatCurrent();
          return true;
        },
      },
    ]),
  ];
}
