import { expect, it } from 'vitest';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { rendererEntry, rendererRecovery } from '../src/main/renderer-policy';

it('uses only the bundled IPC entry point in packaged builds', () => {
  const file = resolve('Loom #1/index.html');
  const override = 'http://localhost:5173/';
  expect(rendererEntry(file, true, override)).toBe(pathToFileURL(file).href);
  expect(rendererEntry(file, false, override)).toBe(override);
  expect(rendererEntry(file, false)).toBe(pathToFileURL(file).href);
});

it('bounds repeated crash recovery without disabling it for the entire session', () => {
  const recover = rendererRecovery();
  expect([0, 1000, 2000, 59999, 60000].map(recover)).toEqual([true, true, false, false, true]);
});
