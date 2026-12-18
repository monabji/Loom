import { afterEach, expect, it, vi } from 'vitest';
import { createRoot } from 'solid-js';
import { Doc } from 'yjs';
import { createManuscriptWorkspace } from '../src/renderer/manuscript/workspace';
import type { ProjectWorkspace } from '../src/renderer/editor/documents';
import type { LatexWorkspace } from '../src/renderer/latex/workspace';

vi.mock('solid-js', () => vi.importActual<typeof import('solid-js')>('solid-js/dist/solid.js'));
afterEach(() => vi.unstubAllGlobals());

it('binds a format preview to one file and reports a failed save without losing the edit', async () => {
  const docs = [new Doc(), new Doc()];
  for (const doc of docs) doc.getText('source').insert(0, 'same');
  let active = 0;
  const flush = vi.fn(async () => ({ ok: false }));
  const report = vi.fn();
  const projects = {
    project: () => ({ id: 'paper' }),
    file: () => ({ id: String(active) }),
    live: (id: string) => ({ doc: docs[Number(id)] }),
    flush,
  } as unknown as ProjectWorkspace;
  vi.stubGlobal('window', {
    loom: {
      manuscript: async () => ({
        ok: true,
        value: { kind: 'format', changed: true, text: 'formatted', tool: 'builtin', message: '' },
      }),
    },
  });
  const { studio, dispose } = createRoot((dispose) => ({
    studio: createManuscriptWorkspace(projects, {} as LatexWorkspace, report),
    dispose,
  }));
  try {
    await studio.formatCurrent();
    active = 1;
    await studio.applyFormat();
    expect(studio.error()).toContain('Format again');
    expect(docs.map((d) => d.getText('source').toString())).toEqual(['same', 'same']);
    expect(flush).not.toHaveBeenCalled();
    await studio.formatCurrent();
    await studio.applyFormat();
    expect(docs.map((d) => d.getText('source').toString())).toEqual(['same', 'formatted']);
    expect(studio.error()).toContain('Saving failed');
    expect(report).not.toHaveBeenCalled();
  } finally {
    dispose();
    docs.forEach((doc) => doc.destroy());
  }
});
