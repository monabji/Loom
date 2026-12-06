import { describe, expect, it } from 'vitest';
import { proseTokens, hoverTarget } from '../src/domain/prose';
import { bibliographyRecords, lintLatex } from '../src/domain/latexLint';
import { templateCompliance } from '../src/services/manuscript/templates';
import { templateMetadata } from '../src/domain/templates';
import { buildBibtex } from '../src/domain/referencesQuality';

describe('manuscript regressions', () => {
  it('parses one-line and parenthesized BibTeX entries', () => {
    const files = [
      {
        path: 'refs.bib',
        text: `@article{one, author={Ada Example}, title={A Title}, journal={J}, year={2026}, doi={10.1000/one}}\n@article(two, author={B Example}, title={T}, journal={J}, year={2025})\n`,
      },
    ];
    const records = bibliographyRecords(files);
    expect(records.map((record) => record.key)).toEqual(['one', 'two']);
    expect(records[0]?.fields.title).toBe('A Title');
    expect(records[1]?.fields.year).toBe('2025');
    const issues = lintLatex(files);
    expect(issues.some((issue) => issue.rule === 'missing-bib-field')).toBe(false);
  });

  it('resolves figures, inputs and bibliography from the project root', () => {
    const files = [
      {
        path: 'main.tex',
        text: '\\documentclass{article}\\begin{document}\\input{sections/intro}\\bibliography{refs}\\end{document}',
      },
      { path: 'sections/intro.tex', text: '\\includegraphics{figures/plot.pdf}\\input{appendix}' },
      { path: 'appendix.tex', text: 'Appendix' },
      { path: 'figures/plot.pdf', text: '' },
      { path: 'refs.bib', text: '@article{x,author={A},title={T},journal={J},year={2026}}' },
    ];
    const issues = lintLatex(files, { root: 'main.tex' });
    expect(issues.some((issue) => issue.rule === 'missing-figure')).toBe(false);
    expect(issues.some((issue) => issue.rule === 'missing-input')).toBe(false);
    expect(issues.some((issue) => issue.rule === 'missing-bibliography')).toBe(false);
  });

  it('does not lint code inside verbatim/listings or comments after a line break', () => {
    const files = [
      {
        path: 'main.tex',
        text: '\\documentclass{article}\n\\begin{document}\n\\begin{lstlisting}\n$ echo price\n\\end{lstlisting}\n\\begin{verbatim}\nfunction() {\n\\end{verbatim}\nText \\\\% comment {\n\\end{document}\n',
      },
    ];
    const issues = lintLatex(files);
    expect(issues.some((issue) => issue.rule === 'unclosed-math')).toBe(false);
    expect(issues.some((issue) => issue.rule === 'unbalanced-brace')).toBe(false);
  });

  it('does not treat typographic punctuation as part of words or fake math', () => {
    const tokens = proseTokens('The “result” is here.');
    expect(tokens.map((token) => token.word)).toEqual(['The', 'result', 'is', 'here']);
    expect(hoverTarget('The values $a$ and $b$ are known.', 15)).toBeNull();
  });

  it('escapes BibTeX fields and joins authors', () => {
    const bib = buildBibtex({
      type: 'article',
      key: 'x',
      title: 'Q&A',
      authors: 'A One, B Two, C Three',
      year: '2026',
      container: 'J',
      doi: '10.1000/x',
      url: '',
    });
    expect(bib).toContain('author = {A One and B Two and C Three}');
    expect(bib).toContain('title = {Q\\&A}');
  });

  it('checks every template figure and accepts structured author blocks', () => {
    const template = templateMetadata().find((entry) => entry.id === 'accessible-article')!;
    const source = `\\DocumentMetadata{lang=en-US,pdfstandard=ua-2,tagging=on,testphase={phase-III,math}}
\\documentclass{article}
\\title{T}
\\author*[1]{\\fnm{Ada}\\sur{Example}}
\\begin{document}
\\includegraphics[alt={A chart}]{a.pdf}
\\includegraphics{b.pdf}
\\bibliography{refs}
\\end{document}`;
    const checks = templateCompliance(template, source);
    expect(checks.find((check) => check.id === 'alt-text')?.status).toBe('warn');
    expect(checks.find((check) => check.id === 'title-author')?.status).toBe('pass');
    expect(checks.find((check) => check.id === 'document-class')?.status).toBe('pass');
  });
});
