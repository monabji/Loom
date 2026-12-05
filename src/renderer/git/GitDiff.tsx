import { createMemo, For, Show } from 'solid-js';
import './git.css';

type DiffRow = {
  kind: 'add' | 'del' | 'context' | 'hunk' | 'meta';
  oldLine?: number;
  newLine?: number;
  text: string;
};

const MAX_ROWS = 4000;

function parseDiff(text: string): { rows: DiffRow[]; truncated: boolean } {
  const rows: DiffRow[] = [];
  let oldLine = 0;
  let newLine = 0;
  let truncated = false;
  for (const line of text.split('\n')) {
    if (rows.length >= MAX_ROWS) {
      truncated = true;
      break;
    }
    if (line.startsWith('@@')) {
      const match = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line);
      if (match) {
        oldLine = Number(match[1]);
        newLine = Number(match[2]);
      }
      rows.push({ kind: 'hunk', text: line });
      continue;
    }
    if (
      line.startsWith('diff ') ||
      line.startsWith('index ') ||
      line.startsWith('--- ') ||
      line.startsWith('+++ ') ||
      line.startsWith('\\ No newline')
    ) {
      rows.push({ kind: 'meta', text: line });
      continue;
    }
    if (line.startsWith('+')) {
      rows.push({ kind: 'add', newLine: newLine++, text: line.slice(1) });
      continue;
    }
    if (line.startsWith('-')) {
      rows.push({ kind: 'del', oldLine: oldLine++, text: line.slice(1) });
      continue;
    }
    rows.push({ kind: 'context', oldLine: oldLine++, newLine: newLine++, text: line });
  }
  return { rows, truncated };
}

export function GitDiff(props: { path: string; text: string }) {
  const parsed = createMemo(() => parseDiff(props.text));
  return (
    <div class="git-diff-lines" role="region" aria-label={`Diff for ${props.path}`}>
      <For each={parsed().rows}>
        {(row) => (
          <div class={`git-diff-line ${row.kind}`}>
            <span class="git-diff-number" aria-hidden="true">
              {row.oldLine ?? ''}
            </span>
            <span class="git-diff-number" aria-hidden="true">
              {row.newLine ?? ''}
            </span>
            <code>
              {row.kind === 'add' ? '+' : row.kind === 'del' ? '−' : ' '}
              {row.text || ' '}
            </code>
          </div>
        )}
      </For>
      <Show when={parsed().truncated}>
        <p class="muted git-diff-truncated">
          Diff is very large. The first {MAX_ROWS.toLocaleString()} lines are shown.
        </p>
      </Show>
    </div>
  );
}
