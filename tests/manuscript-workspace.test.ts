import { createRoot, createSignal } from 'solid-js';
import { afterEach, expect, it, vi } from 'vitest';
import type { ProjectSnapshot } from '../src/contracts/project';
import type { ProjectWorkspace } from '../src/renderer/editor/documents';
import type { LatexWorkspace } from '../src/renderer/latex/workspace';
import { createManuscriptWorkspace } from '../src/renderer/manuscript/workspace';

vi.mock('solid-js', () => vi.importActual<typeof import('solid-js')>('solid-js/dist/solid.js'));

let dispose: () => void;
afterEach(() => {
  dispose?.();
  vi.unstubAllGlobals();
});

it('never applies a venue preview to another project opened during the save', async () => {
  let finishFlush!: (saved: boolean) => void;
  const flushPending = vi.fn(() => new Promise<boolean>((resolve) => (finishFlush = resolve)));
  const manuscript = vi.fn(async () => ({
    ok: true,
    value: {
      kind: 'venue',
      templateId: 'article',
      path: 'main.tex',
      expected: 'initial text',
      next: 'rewritten text',
      notes: [],
    },
  }));
  vi.stubGlobal('window', { loom: { manuscript } });
  const { workspace, setProject } = createRoot((cleanup) => {
    dispose = cleanup;
    const snapshot = (id: string) => ({ id, files: [{ path: 'main.tex' }] }) as ProjectSnapshot;
    const [project, selectProject] = createSignal(snapshot('first'));
    const workspace = createManuscriptWorkspace(
      { project, flushPending } as unknown as ProjectWorkspace,
      {} as LatexWorkspace,
      () => {},
    );
    return { workspace, setProject: (id: string) => selectProject(snapshot(id)) };
  });

  await workspace.previewVenue('article');
  expect(workspace.venue()?.path).toBe('main.tex');
  const applying = workspace.applyVenue();
  expect(flushPending).toHaveBeenCalledOnce();
  setProject('second');
  finishFlush(true);

  await expect(applying).resolves.toBe(false);
  expect(manuscript).toHaveBeenCalledExactlyOnceWith({
    type: 'venue-preview',
    projectId: 'first',
    templateId: 'article',
  });
  expect(workspace.venue()).toBeNull();
});
