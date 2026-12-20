import { createSignal, Index, For, Show } from 'solid-js';
import { EditorView } from '@codemirror/view';
import { findFlows, flowError, flowSource } from '../../domain/flowDiagram';
import type { ProjectWorkspace } from './documents';
export function FlowEditor(props: { projects: ProjectWorkspace; close: () => void }) {
  const host = document.querySelector<HTMLElement>('.cm-editor');
  const view = host && EditorView.findFromDOM(host);
  const file = props.projects.file();
  if (!view || !file?.path.endsWith('.tex'))
    return <p>Open a LaTeX source tab to create or edit a flow diagram.</p>;
  const source = view.state.doc.toString(),
    cursor = view.state.selection.main.head;
  const flows = findFlows(source);
  const current = flows.findIndex((f) => cursor >= f.from && cursor <= f.to);
  const initial = {
    steps: ['Collect data', 'Analyze results', 'Report findings'],
    caption: 'Study workflow',
  };
  const [index, choose] = createSignal(current);
  const [flow, setFlow] = createSignal(flows[current]?.flow ?? initial);
  const [error, setError] = createSignal('');
  const hasTikz = /^[^%\n]*\\usepackage(?:\[[^\]]*\])?\{[^}]*\btikz\b[^}]*\}/m.test(source);
  const begin = /^[ \t]*\\begin\{document\}/m.exec(source);
  const end = /^[ \t]*\\end\{document\}/m.exec(source);
  function apply() {
    if (
      !view ||
      !view.dom.isConnected ||
      file?.id !== props.projects.active() ||
      source !== view.state.doc.toString()
    )
      return setError('The document changed. Reopen the diagram editor to use the latest source.');
    const existing = flows[index()];
    const position =
      current >= 0 && !existing
        ? flows[current].to
        : (begin && cursor < begin.index + begin[0].length) || (end && cursor >= end.index)
          ? (end?.index ?? source.length)
          : cursor;
    const changes = existing
      ? { from: existing.from, to: existing.to, insert: flowSource(flow()) }
      : { from: position, insert: '\n' + flowSource(flow()) + '\n' };
    const addPackage =
      !hasTikz && begin ? [{ from: begin.index, insert: '\\usepackage{tikz}\n' }] : [];
    view.dispatch({ changes: [...addPackage, changes], userEvent: 'input' });
    props.close();
    view.focus();
  }
  return (
    <section class="dialog-section flow-editor">
      <p>
        Arrange the steps from top to bottom. Arrows follow the boxes as labels wrap. Only unchanged
        Loom flow templates can reopen here. Edit other TikZ directly in source.
      </p>
      <Show when={flows.length}>
        <select
          aria-label="Choose flow diagram"
          value={index()}
          onChange={(e) => {
            const i = Number(e.currentTarget.value);
            choose(i);
            setFlow(flows[i]?.flow ?? initial);
          }}
        >
          <option value="-1">New flow diagram</option>
          <For each={flows}>{(f, i) => <option value={i()}>{f.flow.caption}</option>}</For>
        </select>
      </Show>
      <Index each={flow().steps}>
        {(step, i) => (
          <div class="flow-step">
            <input
              aria-label={'Step ' + (i + 1)}
              value={step()}
              maxLength={60}
              onInput={(e) => {
                const steps = [...flow().steps];
                steps[i] = e.currentTarget.value;
                setFlow({ ...flow(), steps });
              }}
            />
            <button
              class="text-button"
              aria-label={'Move step ' + (i + 1) + ' up'}
              disabled={!i}
              onClick={() => {
                const steps = [...flow().steps];
                [steps[i - 1], steps[i]] = [steps[i], steps[i - 1]];
                setFlow({ ...flow(), steps });
              }}
            >
              ↑
            </button>
            <button
              class="text-button"
              aria-label={'Remove step ' + (i + 1)}
              disabled={flow().steps.length <= 2}
              onClick={() => setFlow({ ...flow(), steps: flow().steps.filter((_, j) => j !== i) })}
            >
              Remove
            </button>
          </div>
        )}
      </Index>
      <button
        class="secondary-button"
        disabled={flow().steps.length >= 8}
        onClick={() => setFlow({ ...flow(), steps: [...flow().steps, ''] })}
      >
        Add step
      </button>
      <label>
        Figure caption
        <input
          value={flow().caption}
          maxLength={240}
          onInput={(e) => setFlow({ ...flow(), caption: e.currentTarget.value })}
        />
      </label>
      <Show when={!hasTikz}>
        <p>
          {begin
            ? 'Loom will add the TikZ package to this document.'
            : 'Include the TikZ package in your main document.'}
        </p>
      </Show>
      <Show when={error() || flowError(flow())}>
        <p role="alert">{error() || flowError(flow())}</p>
      </Show>
      <button class="primary-button" disabled={!!flowError(flow())} onClick={apply}>
        {index() >= 0 ? 'Update diagram' : 'Insert diagram'}
      </button>
    </section>
  );
}
