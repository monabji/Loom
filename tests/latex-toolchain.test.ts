import { expect, it } from 'vitest';
import { mkdtemp, mkdir, writeFile, chmod, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { findLatexExecutable, latexEnvironment, runTool } from '../src/services/latex/tools';

it('finds a persistent user TeX installation from a desktop environment and exposes its engines to latexmk', async () => {
  const home = await mkdtemp(join(tmpdir(), 'loom-tex-discovery-'));
  const bin = join(home, '.TinyTeX/bin/x86_64-linux');
  await mkdir(bin, { recursive: true });
  await writeFile(join(bin, 'pdflatex'), '#!/bin/sh\nprintf "user-local engine\\n"\n');
  await writeFile(join(bin, 'latexmk'), '#!/bin/sh\nexec pdflatex --version\n');
  await chmod(join(bin, 'pdflatex'), 0o755);
  await chmod(join(bin, 'latexmk'), 0o755);
  try {
    const options = { home, path: '/nonexistent-loom-system-bin' };
    expect(await findLatexExecutable('pdflatex', options)).toBe(join(bin, 'pdflatex'));
    const result = await runTool(join(bin, 'latexmk'), [], { env: latexEnvironment(options) });
    expect(result.code).toBe(0);
    expect(result.output).toBe('user-local engine\n');
    // An explicit machine override remains isolatable and never searches the project directory.
    expect(
      await findLatexExecutable('pdflatex', { ...options, override: './:/no-tools' }),
    ).toBeNull();
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

it('finds the bundled toolchain when packaged, with an empty PATH or a machine override', async () => {
  const root = await mkdtemp(join(tmpdir(), 'loom-bundled-'));
  const bin = join(root, 'toolchain', 'TinyTeX', 'bin', 'x86_64-linux');
  await mkdir(bin, { recursive: true });
  for (const name of ['pdflatex', 'latexmk']) {
    await writeFile(join(bin, name), '#!/bin/sh\n');
    await chmod(join(bin, name), 0o755);
  }
  await writeFile(join(root, 'toolchain', 'texlab'), '#!/bin/sh\n');
  await chmod(join(root, 'toolchain', 'texlab'), 0o755);
  const previous = process.env.LOOM_BUNDLED_TOOLS;
  process.env.LOOM_BUNDLED_TOOLS = join(root, 'toolchain');
  try {
    const options = { home: root, path: '' };
    expect(await findLatexExecutable('pdflatex', options)).toBe(join(bin, 'pdflatex'));
    expect(await findLatexExecutable('texlab', options)).toBe(join(root, 'toolchain', 'texlab'));
    // A machine override still isolates PATH and home lookups, but the bundled fallback remains.
    expect(await findLatexExecutable('pdflatex', { ...options, override: '/no-tools' })).toBe(
      join(bin, 'pdflatex'),
    );
  } finally {
    if (previous === undefined) delete process.env.LOOM_BUNDLED_TOOLS;
    else process.env.LOOM_BUNDLED_TOOLS = previous;
    await rm(root, { recursive: true, force: true });
  }
});
