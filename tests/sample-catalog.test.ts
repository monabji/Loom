import { access, readdir, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { projectChoiceSchema } from '../src/contracts/project';
import { sampleCatalog, sampleChoices, sampleForChoice } from '../src/contracts/samples';

const phase3 = resolve('examples/phase-3');

describe('built-in sample catalog', () => {
  it('maps every sample choice to a valid project choice and built-in folder', async () => {
    expect(sampleChoices).toHaveLength(Object.keys(sampleCatalog).length);
    for (const choice of sampleChoices) {
      expect(projectChoiceSchema.safeParse(choice).success).toBe(true);
      const entry = sampleForChoice(choice);
      expect(entry).toEqual(sampleCatalog[choice]);
      await expect(access(join(phase3, entry!.folder))).resolves.toBeUndefined();
      const files = await readdir(join(phase3, entry!.folder), { recursive: true });
      expect(files.some((file) => file.endsWith('.tex'))).toBe(true);
    }
    expect(sampleForChoice('open')).toBeUndefined();
    expect(sampleForChoice('toString')).toBeUndefined();
  });

  it('packages every built-in sample folder with the app', async () => {
    const pkg = JSON.parse(await readFile(resolve('package.json'), 'utf8'));
    const resources = pkg.build.extraResources as Array<{ from: string; to: string }>;
    for (const entry of Object.values(sampleCatalog)) {
      expect(resources).toContainEqual({
        from: `examples/phase-3/${entry.folder}`,
        to: `examples/phase-3/${entry.folder}`,
      });
    }
  });

  it('includes a discoverable combined multi-file paper and bibliography tutorial', async () => {
    expect(sampleCatalog['sample-multi-file-bibliography']).toEqual({
      folder: 'multi-file-bibliography',
      title: 'Multi-file paper with bibliography',
    });
    const root = join(phase3, 'multi-file-bibliography');
    const main = await readFile(join(root, 'main.tex'), 'utf8');
    expect(main).toContain('\\addbibresource{references.bib}');
    expect(main).toContain('\\input{sections/introduction}');
    expect(main).toContain('\\input{sections/methods}');
    expect(main).toContain('\\printbibliography');

    const introduction = await readFile(join(root, 'sections/introduction.tex'), 'utf8');
    const methods = await readFile(join(root, 'sections/methods.tex'), 'utf8');
    const bibliography = await readFile(join(root, 'references.bib'), 'utf8');
    expect(introduction).toContain('\\autocite{loom2026}');
    expect(methods).toContain('\\autocite{workflow2026}');
    expect(bibliography).toContain('@article{loom2026,');
    expect(bibliography).toContain('@incollection{workflow2026,');

    const build = JSON.parse(await readFile(join(root, 'loom.build.json'), 'utf8'));
    expect(build).toMatchObject({
      version: 1,
      root: 'main.tex',
      settings: { engine: 'pdflatex', bibliography: 'biber', recipe: 'latexmk' },
    });

    const readme = await readFile(join(root, 'README.md'), 'utf8');
    expect(readme).toContain('sections/introduction.tex');
    expect(readme).toContain('references.bib');
    expect(readme).toContain('Undo');
  });
});
