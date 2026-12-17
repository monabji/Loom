import { diffLines } from 'diff';
import { createMemo, For } from 'solid-js';

export function ConflictComparison(props: { local: string; disk: string | null }) {
  const parts = createMemo(() =>
    diffLines(props.local, props.disk ?? '', { timeout: 20, maxEditLength: 1000 }),
  );
  return (
    <div class="conflict-comparison">
      <For each={['Your edits', 'Changes from outside Loom']}>
        {(title, index) => (
          <div>
            <h4>{title}</h4>
            <pre>
              {parts()?.map((part) => {
                if (index() ? part.removed : part.added) return null;
                return part.added || part.removed ? <mark>{part.value}</mark> : part.value;
              }) ?? (index() ? props.disk : props.local)}
              {index() === 1 && props.disk === null ? '(deleted or no longer text)' : null}
            </pre>
          </div>
        )}
      </For>
    </div>
  );
}
