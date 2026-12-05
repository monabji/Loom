import {
  createEffect,
  createMemo,
  createSignal,
  createUniqueId,
  For,
  onCleanup,
  Show,
} from 'solid-js';
import { Icon, type IconName } from './Icon';
import './command-palette.css';

export type PaletteCommand = {
  id: string;
  label: string;
  group: string;
  icon: IconName;
  shortcut?: string;
  detail?: string;
  disabled?: boolean;
  run: () => void | Promise<void>;
};

export type PaletteFile = { id: string; path: string; label: string };

type Result =
  | { kind: 'command'; key: string; score: number; command: PaletteCommand }
  | { kind: 'file'; key: string; score: number; file: PaletteFile };

function fuzzyScore(text: string, query: string): number {
  if (!query) return 0;
  const haystack = text.toLocaleLowerCase();
  const needle = query.toLocaleLowerCase();
  const direct = haystack.indexOf(needle);
  if (direct >= 0) {
    const boundary =
      direct === 0 ||
      ['/', ' ', '-', '_', '.'].includes(haystack[direct - 1] ?? '') ||
      text[direct] === text[direct]?.toUpperCase();
    return (boundary ? 0 : 8) + direct + (haystack.length - needle.length) * 0.01;
  }
  // Subsequence match: keyboard-friendly abbreviations such as "opnprj".
  let cursor = 0;
  let score = 0;
  let streak = 0;
  for (const char of needle) {
    const found = haystack.indexOf(char, cursor);
    if (found < 0) return Number.POSITIVE_INFINITY;
    score += found - cursor;
    streak = found === cursor ? streak + 1 : 0;
    score -= streak * 0.75;
    cursor = found + 1;
  }
  return 100 + score + (haystack.length - needle.length) * 0.01;
}

export function CommandPalette(props: {
  open: boolean;
  mode: 'all' | 'files';
  commands: PaletteCommand[];
  files: PaletteFile[];
  onOpenFile: (id: string) => void;
  onClose: () => void;
}) {
  const titleId = createUniqueId();
  const listId = createUniqueId();
  const [query, setQuery] = createSignal('');
  const [active, setActive] = createSignal(0);
  let dialog!: HTMLDialogElement;
  let input!: HTMLInputElement;
  let list!: HTMLDivElement;
  let previous: HTMLElement | null = null;
  createEffect(() => {
    if (props.open && !dialog.open) {
      previous = document.activeElement as HTMLElement | null;
      setQuery('');
      setActive(0);
      dialog.showModal();
      requestAnimationFrame(() => input?.focus());
    } else if (!props.open && dialog.open) {
      dialog.close();
      previous?.focus?.();
    }
  });
  onCleanup(() => {
    if (dialog.open) dialog.close();
  });
  const results = createMemo<Result[]>(() => {
    const q = query().trim();
    if (!q) {
      // Preserve the authored action order; an empty palette should open on the
      // commands a researcher is most likely to want.
      const commands: Result[] =
        props.mode === 'files'
          ? []
          : props.commands.map((command) => ({
              kind: 'command',
              key: `command:${command.id}`,
              score: 0,
              command,
            }));
      const files: Result[] =
        props.mode === 'files'
          ? props.files
              .slice(0, 60)
              .map((file) => ({ kind: 'file', key: `file:${file.id}`, score: 0, file }))
          : props.files.slice(0, 6).map((file) => ({
              kind: 'file',
              key: `file:${file.id}`,
              score: 0,
              file,
            }));
      return [...commands, ...files];
    }
    const commands: Result[] =
      props.mode === 'files' && !q.startsWith('>')
        ? []
        : props.commands.flatMap((command): Result[] => {
            const score = fuzzyScore(`${command.label} ${command.group}`, q.replace(/^>/, ''));
            return Number.isFinite(score)
              ? [{ kind: 'command', key: `command:${command.id}`, score, command }]
              : [];
          });
    const files: Result[] = q.startsWith('>')
      ? []
      : props.files.flatMap((file): Result[] => {
          const score = fuzzyScore(`${file.label} ${file.path}`, q);
          return Number.isFinite(score)
            ? [{ kind: 'file', key: `file:${file.id}`, score, file }]
            : [];
        });
    return [...commands, ...files]
      .sort((a, b) => a.score - b.score || a.key.localeCompare(b.key))
      .slice(0, 60);
  });
  createEffect(() => {
    results();
    setActive(0);
  });
  function closePalette() {
    if (dialog.open) dialog.close();
    previous?.focus?.();
    props.onClose();
  }
  const optionId = (index: number) => `loom-palette-option-${index}`;
  createEffect(() => {
    const index = active();
    list?.querySelector<HTMLElement>(`#${optionId(index)}`)?.scrollIntoView({ block: 'nearest' });
  });
  function choose(index = active()) {
    const result = results()[index];
    if (!result || (result.kind === 'command' && result.command.disabled)) return;
    closePalette();
    if (result.kind === 'file') requestAnimationFrame(() => props.onOpenFile(result.file.id));
    else requestAnimationFrame(() => void result.command.run());
  }
  function move(delta: number) {
    const count = results().length;
    if (!count) return;
    setActive((index) => (index + delta + count) % count);
  }
  return (
    <dialog
      ref={dialog}
      class="command-palette"
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        closePalette();
      }}
      onClick={(event) => {
        if (event.target === dialog) closePalette();
      }}
    >
      <div class="command-palette-panel">
        <h2 id={titleId} class="command-palette-title">
          {props.mode === 'files' ? 'Open file' : 'Command palette'}
        </h2>
        <div class="command-palette-input">
          <Icon name="search" size={18} />
          <input
            ref={input}
            type="text"
            role="combobox"
            aria-expanded="true"
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={results().length ? optionId(active()) : undefined}
            aria-label={
              props.mode === 'files' ? 'Search project files' : 'Search commands and files'
            }
            placeholder={
              props.mode === 'files'
                ? 'Type a file name…'
                : 'Type a command or file name…  (try “build”, “git”, “settings”)'
            }
            value={query()}
            spellcheck={false}
            onInput={(event) => setQuery(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === 'ArrowDown') {
                event.preventDefault();
                move(1);
              } else if (event.key === 'ArrowUp') {
                event.preventDefault();
                move(-1);
              } else if (event.key === 'Home') {
                event.preventDefault();
                setActive(0);
              } else if (event.key === 'End') {
                event.preventDefault();
                setActive(Math.max(0, results().length - 1));
              } else if (event.key === 'Enter') {
                event.preventDefault();
                choose();
              } else if (event.key === 'Escape') {
                event.preventDefault();
                closePalette();
              }
            }}
          />
          <kbd>Esc</kbd>
        </div>
        <div
          ref={list}
          id={listId}
          class="command-palette-results"
          role="listbox"
          aria-label="Results"
        >
          <Show
            when={results().length}
            fallback={<p class="command-palette-empty">No matching commands or files.</p>}
          >
            <For each={results()}>
              {(result, index) => (
                <button
                  id={optionId(index())}
                  type="button"
                  role="option"
                  aria-selected={active() === index()}
                  class="command-palette-option"
                  classList={{
                    active: active() === index(),
                    disabled: result.kind === 'command' && !!result.command.disabled,
                  }}
                  disabled={result.kind === 'command' && result.command.disabled}
                  onPointerMove={() => setActive(index())}
                  onClick={() => choose(index())}
                >
                  <Icon
                    name={result.kind === 'file' ? 'fileText' : result.command.icon}
                    size={16}
                  />
                  <span class="command-palette-label">
                    {result.kind === 'file' ? result.file.label : result.command.label}
                    <Show when={result.kind === 'file' && result.file.label !== result.file.path}>
                      <small>{result.kind === 'file' ? result.file.path : ''}</small>
                    </Show>
                    <Show when={result.kind === 'command' && result.command.detail}>
                      <small>{result.kind === 'command' ? result.command.detail : ''}</small>
                    </Show>
                  </span>
                  <span class="command-palette-meta">
                    {result.kind === 'file' ? 'File' : result.command.group}
                    <Show when={result.kind === 'command' && result.command.shortcut}>
                      <kbd>{result.kind === 'command' ? result.command.shortcut : ''}</kbd>
                    </Show>
                  </span>
                </button>
              )}
            </For>
          </Show>
        </div>
        <footer class="command-palette-footer">
          <span>
            <kbd>↑</kbd>
            <kbd>↓</kbd> navigate
          </span>
          <span>
            <kbd>↵</kbd> run
          </span>
          <span>
            <kbd>Esc</kbd> close
          </span>
        </footer>
      </div>
    </dialog>
  );
}
