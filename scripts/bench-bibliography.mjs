import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import * as current from '../src/domain/bibliography.ts';

const [base, prior] = process.argv.slice(2);
if (!base)
  throw new Error(
    'Provide a generated Phase 8 fixture directory and optionally a trusted baseline bibliography.ts.',
  );
const paths = [
  'main.tex',
  'references.bib',
  ...readdirSync(join(base, 'sections'))
    .sort()
    .map((name) => 'sections/' + name),
];
const files = paths.map((path) => ({
  path,
  id: path,
  text: readFileSync(join(base, path), 'utf8'),
}));
const versions = new Map([['current', current]]);
if (prior) versions.set('baseline', await import(pathToFileURL(resolve(prior)).href));
const run = (implementation) => [
  implementation.bibliography(files),
  implementation.manuscriptResources(files, 'main.tex'),
];
if (prior) assert.deepEqual(run(versions.get('baseline')), run(current));
const batch = files.length < 100 ? 100 : 1;
const results = {};
const order = [...versions.keys()].reverse();
for (let i = 0; i < 16; i++) {
  for (const label of order) {
    const api = versions.get(label);
    const start = performance.now();
    for (let j = 0; j < batch; j++) run(api);
    const elapsed = (performance.now() - start) / batch;
    if (i >= 3) (results[label] ??= []).push(elapsed);
  }
  order.reverse();
}
for (const [label, samples] of Object.entries(results)) {
  console.log(
    JSON.stringify({
      label,
      batch,
      files: files.length,
      medianMs: samples.sort((a, b) => a - b)[6],
    }),
  );
}
