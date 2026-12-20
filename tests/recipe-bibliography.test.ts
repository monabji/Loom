import { expect, it } from 'vitest';
import { bibliographySource } from '../src/domain/recipes';

it('only scans reachable inputs, including nested and cyclic references', () => {
  const text = bibliographySource('main.tex', [
    { path: 'main.tex', text: String.raw`\include{chapters/a} % \input{draft}` },
    { path: 'chapters/a.tex', text: String.raw`\input ./refs.tex` },
    { path: 'refs.tex', text: String.raw`\input{main}\bibliography{refs}` },
    { path: 'draft.tex', text: String.raw`\usepackage{biblatex}\addbibresource{draft.bib}` },
  ]);
  expect(text.match(/\\bibliography/g)).toHaveLength(1);
  expect(text).not.toContain('biblatex');
  expect(text).not.toContain('addbibresource');
});

it('starts comments after even backslash runs and preserves escaped percentages', () => {
  const text = bibliographySource('main.tex', [
    {
      path: 'main.tex',
      text: String.raw`\\% \addbibresource{draft.bib}
\% \bibliography{refs}
\\\% \usepackage{biblatex}
\\\\% backend=bibtex`,
    },
  ]);
  expect(text).not.toContain('addbibresource');
  expect(text).not.toContain('backend');
  expect(text).toContain('bibliography');
  expect(text).toContain('biblatex');
});
