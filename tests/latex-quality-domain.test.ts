import { describe, expect, it } from 'vitest';
import { lintLatex } from '../src/domain/latexLint';
import {
  buildBibtex,
  detectIdentifier,
  normalizeDoi,
  parseCrossref,
  parseOpenAlex,
  referenceSummary,
  stableCitationKey,
  validDoi,
} from '../src/domain/referencesQuality';
import { magicComments, resolveRecipe, type ResolveInput } from '../src/domain/recipes';
import { templateById } from '../src/domain/templates';
import { switchVenue, venueSwitchPlan } from '../src/domain/venue';

function document(body: string): string {
  return `\\documentclass{article}\n\\begin{document}\n${body}\n\\end{document}\n`;
}

function recipeFor(
  root: string,
  files: Array<{ path: string; text: string }>,
  settings: Partial<ResolveInput['settings']> = {},
) {
  return resolveRecipe({
    root,
    files,
    settings: { engine: 'pdflatex', bibliography: 'bibtex', ...settings },
  });
}

describe('recipe magic comments', () => {
  it('parses TEX, TS-program and BIB directives with line numbers', () => {
    const files = [
      {
        path: 'paper.tex',
        text: [
          '% !TEX root = main.tex',
          '% !TEX program = xelatex',
          '% !TEX TS-program = lualatex',
          '% !BIB program = biber',
          '% !TEX options = -shell-escape -halt-on-error',
          '\\documentclass{article}',
        ].join('\n'),
      },
    ];

    expect(magicComments(files)).toEqual([
      { path: 'paper.tex', line: 1, key: 'root', value: 'main.tex' },
      { path: 'paper.tex', line: 2, key: 'program', value: 'xelatex' },
      { path: 'paper.tex', line: 3, key: 'program', value: 'lualatex' },
      { path: 'paper.tex', line: 4, key: 'bib', value: 'biber' },
      {
        path: 'paper.tex',
        line: 5,
        key: 'options',
        value: '-shell-escape -halt-on-error',
      },
    ]);
  });

  it('unquotes values, skips non-TeX files and ignores directives after line 30', () => {
    const files = [
      { path: 'paper.tex', text: '% !TEX root = "chapters/main.tex"\n' },
      { path: 'notes.txt', text: '% !TEX program = xelatex\n' },
      {
        path: 'late.tex',
        text: `${Array.from({ length: 30 }, () => 'filler').join('\n')}\n% !TEX program = xelatex\n`,
      },
    ];

    expect(magicComments(files)).toEqual([
      { path: 'paper.tex', line: 1, key: 'root', value: 'chapters/main.tex' },
    ]);
  });
});

describe('resolveRecipe', () => {
  it('lets root-file magic comments win over stored settings and filters dangerous options', () => {
    const text = [
      '% !TEX program = xelatex',
      '% !TEX options = -shell-escape -halt-on-error',
      '% !BIB program = biber',
      '\\documentclass{article}',
      '\\begin{document}',
      'Body',
      '\\end{document}',
    ].join('\n');

    const recipe = recipeFor('main.tex', [{ path: 'main.tex', text }]);

    expect(recipe).toMatchObject({
      root: 'main.tex',
      engine: 'xelatex',
      bibliography: 'biber',
      options: ['-halt-on-error'],
      magic: true,
      source: {
        root: null,
        program: 'xelatex',
        bib: 'biber',
        options: '-shell-escape -halt-on-error',
      },
    });
    expect(recipe.notes).toEqual([
      'Ignored build option(s) -shell-escape: Loom controls output, shell escape and job names.',
    ]);
  });

  it('resolves a magic root and takes the build program from that root file', () => {
    const chapter = {
      path: 'sections/intro.tex',
      text: '% !TEX root = ../main.tex\nChapter text.\n',
    };
    const main = {
      path: 'main.tex',
      text: [
        '% !TEX program = lualatex',
        '\\documentclass{article}',
        '\\begin{document}',
        'Body',
        '\\end{document}',
      ].join('\n'),
    };

    const recipe = recipeFor('sections/intro.tex', [chapter, main]);

    expect(recipe.root).toBe('main.tex');
    expect(recipe.engine).toBe('lualatex');
    expect(recipe.magic).toBe(true);
    expect(recipe.notes).toEqual(['Magic comment builds main.tex.']);
    expect(recipe.source).toMatchObject({ root: '../main.tex', program: 'lualatex' });
  });

  it('keeps the input root and explains an unresolvable magic root', () => {
    const main = {
      path: 'main.tex',
      text: [
        '% !TEX root = missing.tex',
        '\\documentclass{article}',
        '\\begin{document}',
        'Body',
        '\\end{document}',
      ].join('\n'),
    };

    const recipe = recipeFor('main.tex', [main]);

    expect(recipe.root).toBe('main.tex');
    expect(recipe.magic).toBe(true);
    expect(recipe.notes).toEqual([
      'Magic root “missing.tex” does not resolve inside this project.',
    ]);
  });

  it('ignores magic comments entirely when magic is disabled', () => {
    const text = [
      '% !TEX program = xelatex',
      '% !BIB program = biber',
      '% !TEX options = -halt-on-error',
      '\\documentclass{article}',
      '\\begin{document}',
      'Body',
      '\\end{document}',
    ].join('\n');

    const recipe = recipeFor('main.tex', [{ path: 'main.tex', text }], {
      engine: 'lualatex',
      bibliography: 'none',
      magic: false,
    });

    expect(recipe).toMatchObject({
      root: 'main.tex',
      engine: 'lualatex',
      bibliography: 'none',
      options: [],
      magic: false,
    });
    expect(recipe.notes).toEqual([]);
  });

  it('notes an unsupported magic program and falls back to the stored engine', () => {
    const text = [
      '% !TEX program = tectonic',
      '\\documentclass{article}',
      '\\begin{document}',
      'Body',
      '\\end{document}',
    ].join('\n');

    const recipe = recipeFor('main.tex', [{ path: 'main.tex', text }]);

    expect(recipe.engine).toBe('pdflatex');
    expect(recipe.magic).toBe(true);
    expect(recipe.source.program).toBe('tectonic');
    expect(recipe.notes).toEqual(['Unsupported magic program “tectonic”; using pdflatex.']);
  });
});

describe('lintLatex structure rules', () => {
  it('reports duplicate labels once, on the later definition', () => {
    const issues = lintLatex([
      {
        path: 'main.tex',
        text: document(
          '\\section{First}\\label{sec:duplicate}\n\\section{Second}\\label{sec:duplicate}',
        ),
      },
    ]);
    const duplicates = issues.filter((issue) => issue.rule === 'duplicate-label');

    expect(duplicates).toHaveLength(1);
    expect(duplicates[0]).toMatchObject({ path: 'main.tex', line: 4, severity: 'warning' });
    expect(duplicates[0]!.message).toContain('sec:duplicate');
  });

  it('reports undefined references but not defined ones', () => {
    const issues = lintLatex([
      {
        path: 'main.tex',
        text: document('See \\ref{sec:missing} and \\eqref{eq:known}.\n\\label{eq:known}'),
      },
    ]);
    const undefinedReferences = issues.filter((issue) => issue.rule === 'undefined-reference');

    expect(undefinedReferences).toHaveLength(1);
    expect(undefinedReferences[0]).toMatchObject({ line: 3, severity: 'error' });
    expect(undefinedReferences[0]!.message).toContain('sec:missing');
  });

  it('reports unbalanced opening and stray closing braces', () => {
    const opening = lintLatex([{ path: 'main.tex', text: document('{unclosed') }]).filter(
      (issue) => issue.rule === 'unbalanced-brace',
    );
    const closing = lintLatex([{ path: 'main.tex', text: document('stray }') }]).filter(
      (issue) => issue.rule === 'unbalanced-brace',
    );

    expect(opening).toHaveLength(1);
    expect(opening[0]).toMatchObject({ line: 3, severity: 'error' });
    expect(closing).toHaveLength(1);
    expect(closing[0]).toMatchObject({ line: 3, severity: 'error' });
  });

  it('reports mismatched environments', () => {
    const issues = lintLatex([
      {
        path: 'main.tex',
        text: document('\\begin{figure}\n\\caption{Example}\n\\end{table}'),
      },
    ]);
    const mismatched = issues.filter((issue) => issue.rule === 'mismatched-environment');

    expect(mismatched).toHaveLength(1);
    expect(mismatched[0]).toMatchObject({ line: 5, severity: 'error' });
    expect(mismatched[0]!.message).toContain('Expected \\end{figure} before \\end{table}.');
  });

  it('reports missing figures but accepts files that exist in the project', () => {
    const main = {
      path: 'main.tex',
      text: document('\\includegraphics[width=0.8\\linewidth]{figures/plot}'),
    };

    const missing = lintLatex([main]).filter((issue) => issue.rule === 'missing-figure');
    expect(missing).toHaveLength(1);
    expect(missing[0]).toMatchObject({ line: 3, severity: 'warning' });
    expect(missing[0]!.message).toContain('figures/plot');

    const present = lintLatex([main, { path: 'figures/plot.pdf', text: '' }]).filter(
      (issue) => issue.rule === 'missing-figure',
    );
    expect(present).toHaveLength(0);
  });
});

describe('lintLatex citation and bibliography rules', () => {
  it('reports citations that are absent from a project bibliography', () => {
    const issues = lintLatex([
      { path: 'main.tex', text: document('See \\cite{ghost2024}.') },
      { path: 'references.bib', text: '@misc{real2024,\n  title = {Real}\n}\n' },
    ]);
    const missing = issues.filter((issue) => issue.rule === 'missing-citation');

    expect(missing).toHaveLength(1);
    expect(missing[0]).toMatchObject({ line: 3, severity: 'error' });
    expect(missing[0]!.message).toContain('ghost2024');
    expect(issues.some((issue) => issue.rule === 'unused-bib-entry')).toBe(true);
  });

  it('warns when the paper cites sources but the project has no .bib file', () => {
    const issues = lintLatex([{ path: 'main.tex', text: document('See \\cite{ghost2024}.') }]);
    const warnings = issues.filter((issue) => issue.rule === 'missing-bibliography');

    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatchObject({ severity: 'warning' });
    expect(warnings[0]!.message).toContain('no .bib file');
  });

  it('reports duplicate bibliography keys across files', () => {
    const issues = lintLatex([
      { path: 'main.tex', text: document('Text.') },
      { path: 'refs-a.bib', text: '@misc{shared2024,\n  title = {First}\n}\n' },
      { path: 'refs-b.bib', text: '@misc{shared2024,\n  title = {Second}\n}\n' },
    ]);
    const duplicates = issues.filter((issue) => issue.rule === 'duplicate-bib-key');

    expect(duplicates).toHaveLength(1);
    expect(duplicates[0]).toMatchObject({ path: 'refs-b.bib', severity: 'error' });
    expect(duplicates[0]!.message).toContain('refs-a.bib');
  });

  it('reports every missing required field on a bibliography entry', () => {
    const issues = lintLatex([
      { path: 'main.tex', text: document('Text.') },
      {
        path: 'references.bib',
        text: '@article{partial2024,\n  title = {Only a Title}\n}\n',
      },
    ]);
    const missing = issues.filter((issue) => issue.rule === 'missing-bib-field');

    expect(missing).toHaveLength(3);
    expect(missing.every((issue) => issue.severity === 'warning')).toBe(true);
    for (const field of ['author', 'journal', 'year'])
      expect(missing.some((issue) => issue.message.includes(`missing ${field}.`))).toBe(true);
  });

  it('reports invalid DOIs and accepts normalized DOI URLs', () => {
    const issues = lintLatex([
      { path: 'main.tex', text: document('Text.') },
      {
        path: 'references.bib',
        text: [
          '@misc{good_doi,',
          '  title = {Good},',
          '  doi = {https://doi.org/10.1234/good.1}',
          '}',
          '@misc{bad_doi,',
          '  title = {Bad},',
          '  doi = {10.12/bad}',
          '}',
          '',
        ].join('\n'),
      },
    ]);
    const invalid = issues.filter((issue) => issue.rule === 'invalid-doi');

    expect(invalid).toHaveLength(1);
    expect(invalid[0]).toMatchObject({ severity: 'warning' });
    expect(invalid[0]!.message).toContain('bad_doi');
  });

  it('reports retracted entries from a flag or from the note field', () => {
    const issues = lintLatex([
      { path: 'main.tex', text: document('Text.') },
      {
        path: 'references.bib',
        text: [
          '@misc{flagged2024,',
          '  title = {Flagged},',
          '  retracted = {yes}',
          '}',
          '@misc{noted2024,',
          '  title = {Noted},',
          '  note = {This article was retracted in 2025.}',
          '}',
          '',
        ].join('\n'),
      },
    ]);
    const retracted = issues.filter((issue) => issue.rule === 'retracted-reference');

    expect(retracted).toHaveLength(2);
    expect(retracted.every((issue) => issue.severity === 'error')).toBe(true);
    expect(retracted.some((issue) => issue.message.includes('flagged2024'))).toBe(true);
    expect(retracted.some((issue) => issue.message.includes('noted2024'))).toBe(true);
  });

  it('reports uncited bibliography entries once as information', () => {
    const issues = lintLatex([
      { path: 'main.tex', text: document('\\cite{cited2024}') },
      {
        path: 'references.bib',
        text: [
          '@misc{cited2024,',
          '  title = {Cited}',
          '}',
          '@misc{unused2024,',
          '  title = {Unused}',
          '}',
          '',
        ].join('\n'),
      },
    ]);
    const unused = issues.filter((issue) => issue.rule === 'unused-bib-entry');

    expect(unused).toHaveLength(1);
    expect(unused[0]).toMatchObject({ severity: 'info' });
    expect(unused[0]!.message).toBe('1 bibliography entry is not cited (first: “unused2024”).');
  });
});

describe('lintLatex accessibility', () => {
  const figure = { path: 'figures/plot.pdf', text: '' };
  const altIssues = (files: Array<{ path: string; text: string }>) =>
    lintLatex(files, { accessibility: true }).filter((issue) => issue.rule === 'missing-alt-text');

  it('requires alt text only when accessibility checks are enabled', () => {
    const files = [
      {
        path: 'main.tex',
        text: document('\\includegraphics[width=0.6\\linewidth]{figures/plot.pdf}'),
      },
      figure,
    ];

    expect(lintLatex(files).some((issue) => issue.rule === 'missing-alt-text')).toBe(false);

    const missingAlt = altIssues(files);
    expect(missingAlt).toHaveLength(1);
    expect(missingAlt[0]).toMatchObject({ line: 3, severity: 'warning' });
    expect(missingAlt[0]!.message).toContain('figures/plot.pdf');
  });

  it('accepts an alt option and a preceding \\Description', () => {
    const withAlt = {
      path: 'main.tex',
      text: document(
        '\\includegraphics[alt={A bar chart of results},width=0.6\\linewidth]{figures/plot.pdf}',
      ),
    };
    const withDescription = {
      path: 'main.tex',
      text: document(
        '\\Description{A line chart of results.}\n\\includegraphics[width=0.6\\linewidth]{figures/plot.pdf}',
      ),
    };

    expect(altIssues([withAlt, figure])).toHaveLength(0);
    expect(altIssues([withDescription, figure])).toHaveLength(0);
  });
});

describe('reference quality helpers', () => {
  it('normalizes and validates DOIs', () => {
    expect(normalizeDoi('  https://dx.doi.org/10.1000/ABC  ')).toBe('10.1000/ABC');
    expect(normalizeDoi('doi: 10.1000/ABC')).toBe('10.1000/ABC');
    expect(normalizeDoi('https://doi.org/10.1000/ABC')).toBe('10.1000/ABC');

    expect(validDoi('10.1000/ABC')).toBe(true);
    expect(validDoi('https://doi.org/10.1000/ABC')).toBe(true);
    expect(validDoi('10.12/ABC')).toBe(false);
    expect(validDoi('not a doi')).toBe(false);
  });

  it('detects DOIs, arXiv identifiers, URLs and titles', () => {
    expect(detectIdentifier('https://doi.org/10.1234/paper')).toEqual({
      kind: 'doi',
      value: '10.1234/paper',
    });
    expect(detectIdentifier('doi:10.1234/paper')).toEqual({
      kind: 'doi',
      value: '10.1234/paper',
    });
    expect(detectIdentifier('https://arxiv.org/abs/2401.12345v2')).toEqual({
      kind: 'arxiv',
      value: '2401.12345',
    });
    expect(detectIdentifier('arXiv:2401.12345v2')).toEqual({
      kind: 'arxiv',
      value: '2401.12345',
    });
    expect(detectIdentifier('https://example.org/paper')).toEqual({
      kind: 'url',
      value: 'https://example.org/paper',
    });
    expect(detectIdentifier('A Study of Widgets')).toEqual({
      kind: 'title',
      value: 'A Study of Widgets',
    });
  });

  it('builds stable citation keys from the first author, year and title word', () => {
    expect(stableCitationKey('The Science of Testing', '2024', 'Ada Lovelace, Grace Hopper')).toBe(
      'AdaLovelace2024science',
    );
    expect(stableCitationKey('The', '', '')).toBe('workuntitled');
  });
});

describe('fetch metadata parsing', () => {
  it('maps a Crossref message into a reference lookup and BibTeX entry', () => {
    const lookup = parseCrossref({
      message: {
        title: ['A Crossref Paper'],
        author: [
          { given: 'Ada', family: 'Lovelace' },
          { given: 'Grace', family: 'Hopper' },
        ],
        issued: { 'date-parts': [[2024, 5, 1]] },
        'container-title': ['Journal of Tests'],
        DOI: 'https://doi.org/10.1234/crossref.1',
        type: 'journal-article',
        abstract: '<jats:p>A <b>useful</b> abstract.</jats:p>',
        relation: { 'is-retracted-by': [{ id: 'retraction-1' }] },
      },
    });

    expect(lookup).not.toBeNull();
    expect(lookup).toMatchObject({
      source: 'crossref',
      key: 'AdaLovelace2024crossref',
      doi: '10.1234/crossref.1',
      title: 'A Crossref Paper',
      authors: 'Ada Lovelace, Grace Hopper',
      year: '2024',
      container: 'Journal of Tests',
      type: 'journal-article',
      url: 'https://doi.org/10.1234/crossref.1',
      abstract: 'A useful abstract.',
      retracted: true,
    });
    expect(lookup!.bibtex).toContain('@article{AdaLovelace2024crossref,');
    expect(lookup!.bibtex).toContain('author = {Ada Lovelace and Grace Hopper}');
    expect(lookup!.bibtex).toContain('journal = {Journal of Tests}');
    expect(lookup!.issues[1]).toContain('retracted');
  });

  it('rejects Crossref payloads without a usable title or message', () => {
    expect(parseCrossref(null)).toBeNull();
    expect(parseCrossref({})).toBeNull();
    expect(parseCrossref({ message: { title: [] } })).toBeNull();
  });

  it('maps OpenAlex metadata, inverts its abstract and flags retractions', () => {
    const lookup = parseOpenAlex({
      title: 'An OpenAlex Work',
      authorships: [
        { author: { display_name: 'Ada Lovelace' } },
        { author: { display_name: 'Grace Hopper' } },
      ],
      publication_year: 2023,
      doi: 'https://doi.org/10.5678/openalex.2',
      primary_location: { source: { display_name: 'Journal of Open Tests' } },
      abstract_inverted_index: { world: [1], Hello: [0], again: [2] },
      is_retracted: true,
      type: 'article',
      id: 'https://openalex.org/W123',
    });

    expect(lookup).not.toBeNull();
    expect(lookup).toMatchObject({
      source: 'openalex',
      key: 'AdaLovelace2023openalex',
      doi: '10.5678/openalex.2',
      title: 'An OpenAlex Work',
      authors: 'Ada Lovelace, Grace Hopper',
      year: '2023',
      container: 'Journal of Open Tests',
      url: 'https://doi.org/10.5678/openalex.2',
      abstract: 'Hello world again',
      retracted: true,
    });
    expect(lookup!.bibtex).toContain('@article{AdaLovelace2023openalex,');
    expect(lookup!.issues[1]).toContain('retracted');

    expect(parseOpenAlex({ display_name: 'Fallback Work', publication_year: 2020 })).toMatchObject({
      title: 'Fallback Work',
      year: '2020',
      authors: '',
      retracted: false,
    });
    expect(parseOpenAlex({})).toBeNull();
  });
});

describe('BibTeX generation', () => {
  it('maps Crossref-style types, moves the last author separator and escapes fields', () => {
    expect(
      buildBibtex({
        type: 'journal-article',
        key: 'Ada2024tests',
        title: 'The {Science} of  Tests',
        authors: 'Ada Lovelace, Grace Hopper',
        year: '2024',
        container: 'Journal of Tests',
        doi: '10.1234/jt.1',
        url: 'https://doi.org/10.1234/jt.1',
      }),
    ).toBe(
      [
        '@article{Ada2024tests,',
        '  author = {Ada Lovelace and Grace Hopper},',
        '  title = {The Science of Tests},',
        '  journal = {Journal of Tests},',
        '  year = {2024},',
        '  doi = {10.1234/jt.1},',
        '  url = {https://doi.org/10.1234/jt.1}',
        '}',
        '',
      ].join('\n'),
    );

    const proceedings = buildBibtex({
      type: 'conference-paper',
      key: 'Grace2025testing',
      title: 'Testing Conference Papers',
      authors: 'Grace Hopper',
      year: '2025',
      container: 'Proceedings of Testing',
      doi: '',
      url: '',
    });
    expect(proceedings).toContain('@inproceedings{Grace2025testing,');
    expect(proceedings).toContain('booktitle = {Proceedings of Testing}');
    expect(proceedings).not.toContain('journal =');
  });
});

describe('referenceSummary', () => {
  it('counts entries, DOIs, duplicates, missing fields, retractions and years', () => {
    const summary = referenceSummary([
      {
        path: 'references.bib',
        text: [
          '@article{alpha2024,',
          '  author = {Ada Lovelace},',
          '  title = {Alpha},',
          '  journal = {J},',
          '  year = {2024},',
          '  doi = {10.1234/alpha}',
          '}',
          '@article{beta2024,',
          '  author = {Grace Hopper},',
          '  title = {Beta},',
          '  journal = {J},',
          '  year = {2024},',
          '  doi = {10.1234/alpha}',
          '}',
          '@misc{gamma,',
          '  title = {Gamma}',
          '}',
          '@book{delta2024,',
          '  title = {Delta},',
          '  doi = {not-a-doi}',
          '}',
          '@misc{epsilon2023,',
          '  title = {Epsilon},',
          '  year = {2023},',
          '  retracted = {true}',
          '}',
          '',
        ].join('\n'),
      },
    ]);

    expect(summary).toEqual({
      entries: 5,
      files: 1,
      withDoi: 3,
      missingDoi: 3,
      duplicates: 1,
      missingFields: 2,
      retracted: 1,
      years: [
        { year: 2023, count: 1 },
        { year: 2024, count: 2 },
      ],
    });
  });
});

describe('switchVenue', () => {
  const articleFiles = () => templateById('article')!.files.map((file) => ({ ...file }));
  const body = (text: string) =>
    text.slice(text.indexOf('\\begin{document}'), text.indexOf('\\end{document}'));

  it('changes the class, adds missing packages and preserves the body', () => {
    const files = articleFiles();
    const expected = files[0]!.text;
    const result = switchVenue(files, 'ieee-conference');

    expect(result.path).toBe('main.tex');
    expect(result.expected).toBe(expected);
    expect(result.next).toContain('\\documentclass[conference]{IEEEtran}');
    expect(result.next).not.toContain('\\documentclass[11pt]{article}');
    expect(result.next).toContain('\\usepackage{cite}');
    expect(body(result.next)).toBe(body(expected));
    expect(result.notes).toEqual([
      'Document class changed to \\documentclass[conference]{IEEEtran}.',
      'Added 1 package line(s): {cite}',
      'Review the IEEE compliance checklist before submission.',
    ]);
  });

  it('inserts the compliance checklist after the class and before the body', () => {
    const result = switchVenue(articleFiles(), 'ieee-conference');
    const classAt = result.next.indexOf('\\documentclass[conference]{IEEEtran}');
    const checklistAt = result.next.indexOf('% Loom venue switch:');
    const packageAt = result.next.indexOf('\\usepackage{cite}');
    const bodyAt = result.next.indexOf('\\begin{document}');

    expect(classAt).toBeGreaterThan(-1);
    expect(checklistAt).toBeGreaterThan(classAt);
    expect(packageAt).toBeGreaterThan(checklistAt);
    expect(bodyAt).toBeGreaterThan(packageAt);
    expect(result.next).toContain('% Loom venue switch: IEEE conference (IEEE)');
    expect(result.next).toContain('% - IEEEtran class installed');
    expect(result.next).toContain('% The body was preserved.');
  });

  it('does not add packages that are already in the article preamble', () => {
    const result = switchVenue(articleFiles(), 'acm-sigconf');

    expect(result.next).toContain('\\documentclass[sigconf,nonacm]{acmart}');
    expect(result.next).not.toContain('\\documentclass[11pt]{article}');
    expect(result.notes).toEqual([
      'Document class changed to \\documentclass[sigconf,nonacm]{acmart}.',
      'Review the ACM compliance checklist before submission.',
    ]);
    expect(result.notes.some((note) => note.startsWith('Added '))).toBe(false);
  });

  it('works on the article template itself without changing its class', () => {
    const files = articleFiles();
    const expected = files[0]!.text;
    const result = switchVenue(files, 'article');

    expect(result.next).toContain('\\documentclass[11pt]{article}');
    expect(body(result.next)).toBe(body(expected));
    expect(result.notes).toEqual(['Review the General compliance checklist before submission.']);
    expect(result.next).toContain('% Loom venue switch: Clean article (General)');
  });

  it('adds all missing template packages to a minimal main file', () => {
    const files = [
      {
        path: 'paper.tex',
        text: '\\documentclass{article}\n\n\\begin{document}\nKeep this body exactly.\n\\end{document}\n',
      },
    ];
    const result = switchVenue(files, 'ieee-conference');

    expect(result.path).toBe('paper.tex');
    expect(result.next).toContain('\\documentclass[conference]{IEEEtran}');
    expect(result.next).toContain('\\usepackage{amsmath,amssymb}');
    expect(result.next).toContain('\\usepackage{graphicx}');
    expect(result.next).toContain('\\usepackage{booktabs}');
    expect(result.next).toContain('\\usepackage{cite}');
    expect(result.next).toContain('Keep this body exactly.');
    expect(result.notes[1]).toBe(
      'Added 4 package line(s): {amsmath,amssymb} {graphicx} {booktabs} {cite}',
    );
  });

  it('replaces only the declaration and preserves adjacent commands, comments and body', () => {
    const header = '% \\documentclass{ignored}\r\n% \\begin{document}\r\n  ';
    const title = '\\title{100\\% Science}\\author{Ada} % keep this note\r\n';
    const body = '\\begin{document}Keep this.\\end{document}';
    const text = header + '\\documentclass[\r\n  12pt,\r\n  twocolumn\r\n]{article}' + title + body;
    const files = [{ path: 'paper.tex', text }];
    expect(venueSwitchPlan(files, 'ieee-conference').blockers).toEqual([]);
    const result = switchVenue(files, 'ieee-conference');
    expect(result.expected).toBe(text);
    expect(result.next.startsWith(header + '\\documentclass[conference]{IEEEtran}' + title)).toBe(
      true,
    );
    expect(result.next.endsWith(body)).toBe(true);
    expect(result.next).not.toMatch(/(?<!\r)\n/);
  });

  it('preserves the body even when it starts on the document class line', () => {
    const body = '\\begin{document}Body text.\\end{document}';
    const text = '\\documentclass{article}' + body;
    const { next } = switchVenue([{ path: 'main.tex', text }], 'ieee-conference');
    expect(next.endsWith('\n' + body)).toBe(true);
  });

  it.each([
    '\\documentclass{article}\n\\documentclass{book}',
    '\\documentclass[11pt\n{article}',
    '\\documentclass[11pt, % preserve comment\n twocolumn]{article}',
    '\\documentclass{\\myClass}',
    '\\documentclass{article}[2025/01/01]',
    '\\newcommand{\\myclass}{\n\\documentclass{article}\n}',
    '\\iffalse\n\\documentclass{article}\n\\fi',
    '% \\documentclass{article}',
  ])('blocks a nonliteral or ambiguous class: %s', (declaration) => {
    const files = [
      { path: 'main.tex', text: declaration + '\n\\begin{document}Text.\\end{document}' },
    ];
    expect(venueSwitchPlan(files, 'article').blockers.map((b) => b.id)).toContain('documentclass');
    expect(() => switchVenue(files, 'article')).toThrow('Cannot safely');
  });

  it('does not mistake comments or macro arguments for the start of the document', () => {
    const files = [
      {
        path: 'main.tex',
        text: '\\documentclass{article}\n% \\begin{document}\n\\newcommand{\\example}{\\begin{document}}\n',
      },
    ];
    expect(venueSwitchPlan(files, 'article').blockers.map((b) => b.id)).toEqual(['document']);
    expect(() => switchVenue(files, 'article')).toThrow();
  });

  it('rejects unknown venues and projects without a main .tex', () => {
    expect(() => switchVenue(articleFiles(), 'not-a-venue')).toThrow('not available');
    expect(() => switchVenue([{ path: 'notes.txt', text: 'x' }], 'article')).toThrow('main .tex');
  });
});

describe('venueSwitchPlan', () => {
  const articleFiles = () => templateById('article')!.files.map((file) => ({ ...file }));

  it('accepts a manuscript that already has a document class and body', () => {
    const plan = venueSwitchPlan(articleFiles(), 'acm-sigconf');
    expect(plan.path).toBe('main.tex');
    expect(plan.blockers).toEqual([]);
    expect(plan.brief).toContain('Complete the venue switch to ACM SIGCONF (ACM)');
  });

  it('explains missing structure and prepares an assistant brief', () => {
    const plan = venueSwitchPlan(
      [{ path: 'main.tex', text: '\\section{Introduction}\nDraft text.\n' }],
      'ieee-conference',
    );
    expect(plan.blockers.map((blocker) => blocker.id)).toEqual(['documentclass', 'document']);
    expect(plan.brief).toContain('No document class');
    expect(plan.brief).toContain('No document body');
    expect(plan.brief).toContain('\\documentclass[conference]{IEEEtran}');
    expect(plan.brief).toContain('\\usepackage{cite}');
    expect(plan.brief).toContain('Index Terms present');
    expect(plan.brief).toContain('Do not invent authors');
    expect(plan.brief).toContain('% TODO:');
  });

  it('reports a project without a main .tex and still builds a brief', () => {
    const plan = venueSwitchPlan([{ path: 'notes.txt', text: 'x' }], 'article');
    expect(plan.path).toBeNull();
    expect(plan.blockers.map((blocker) => blocker.id)).toEqual(['source']);
    expect(plan.brief).toContain('No main .tex file was found');
    expect(plan.brief).toContain('Create one or choose the manuscript entry point');
  });

  it('rejects an unknown venue before proposing anything', () => {
    expect(() => venueSwitchPlan(articleFiles(), 'not-a-venue')).toThrow('not available');
  });
});
