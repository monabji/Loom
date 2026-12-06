import { describe, expect, it } from 'vitest';
import {
  countWords,
  grammarIssues,
  hoverTarget,
  proseMask,
  proseStats,
  proseTokens,
  sectionCounts,
  spellingIssues,
} from '../src/domain/prose';

describe('proseMask', () => {
  it('preserves length and masks commands, comments, references and math', () => {
    const source = String.raw`\documentclass{article}
\usepackage{amsmath}
% A comment with $math$ and \cite{noise}
\begin{document}
Hello \textbf{world}, see \citep[see][p.~3]{smith2020} and \ref{fig:one}.
Inline $x^2 + y^2$ and display:
\[
  E = mc^2
\]
$$ a+b $$
\begin{equation}
  \alpha = \beta
\end{equation}
\end{document}
`;
    const { masked, math } = proseMask(source);

    expect(masked).toHaveLength(source.length);
    expect(masked).toContain('Hello');
    expect(masked).toContain('world');
    expect(masked).not.toContain('documentclass');
    expect(masked).not.toContain('usepackage');
    expect(masked).not.toContain('amsmath');
    expect(masked).not.toContain('comment');
    expect(masked).not.toContain('noise');
    expect(masked).not.toContain('smith2020');
    expect(masked).not.toContain('fig:one');
    expect(masked).not.toContain('x^2');
    expect(masked).not.toContain('mc^2');
    expect(masked).not.toContain('alpha');
    expect(masked).not.toContain('a+b');
    // Inline $...$, \[...\], $$...$$ and the equation environment.
    expect(math).toBe(4);
  });

  it('masks comments to end of line but keeps the newline and the next line', () => {
    const source =
      'Visible % hidden $x$ \\cite{smith}\nVisible \\textbf{again} \\ref{fig:a} \\% kept';
    const { masked } = proseMask(source);

    expect(masked).toHaveLength(source.length);
    expect(masked.split('\n')).toHaveLength(2);
    expect(masked.split('\n')[0]).toBe(
      'Visible' + ' '.repeat(source.split('\n')[0]!.length - 'Visible'.length),
    );
    expect(masked.split('\n')[1]).toContain('Visible');
    expect(masked).toContain('again');
    expect(masked).not.toContain('hidden');
    expect(masked).not.toContain('smith');
    expect(masked).not.toContain('fig:a');
    expect(masked).not.toContain('textbf');
    // An escaped percent is literal text, not a comment.
    expect(masked).toContain('%');
    expect(masked).toContain('kept');
  });

  it('masks cite and ref arguments entirely, including their braces', () => {
    const source = 'See \\cite{smith2020} and \\ref{fig:plot}.';
    const { masked } = proseMask(source);

    expect(masked).toHaveLength(source.length);
    expect(masked).not.toContain('{');
    expect(masked).not.toContain('}');
    expect(masked).not.toContain('smith2020');
    expect(masked).not.toContain('fig:plot');
    expect(countWords(masked)).toBe(countWords('See and .'));
  });

  it('masks inline and display math but keeps surrounding prose', () => {
    const source = 'alpha $x+y$ beta $$z$$ gamma \\[q\\] delta';
    const { masked, math } = proseMask(source);

    expect(masked).toHaveLength(source.length);
    expect(masked).toContain('alpha');
    expect(masked).toContain('beta');
    expect(masked).toContain('gamma');
    expect(masked).toContain('delta');
    expect(masked).not.toContain('x+y');
    expect(masked).not.toContain('$$z$$');
    expect(masked).not.toContain('q');
    expect(math).toBe(3);
  });
});

describe('proseTokens / countWords', () => {
  it('counts hyphenated and apostrophe words as single words', () => {
    const text = "A well-known author's don't-care idea.";
    const tokens = proseTokens(text);

    expect(tokens.map((token) => token.word)).toEqual([
      'A',
      'well-known',
      "author's",
      "don't-care",
      'idea',
    ]);
    expect(countWords(text)).toBe(5);
  });

  it('excludes LaTeX commands and math while preserving source offsets', () => {
    const text = 'Hi $x$ there \\cite{smith} friend';
    const tokens = proseTokens(text);

    expect(tokens.map((token) => token.word)).toEqual(['Hi', 'there', 'friend']);
    expect(tokens[0]).toEqual({ word: 'Hi', start: 0, end: 2 });
    const thereStart = text.indexOf('there');
    expect(tokens[1]).toEqual({
      word: 'there',
      start: thereStart,
      end: thereStart + 'there'.length,
    });
    const friendStart = text.indexOf('friend');
    expect(tokens[2]).toEqual({
      word: 'friend',
      start: friendStart,
      end: friendStart + 'friend'.length,
    });
    expect(countWords(text)).toBe(3);
  });

  it('keeps prose inside content commands', () => {
    expect(countWords('Use \\textbf{bold} text.')).toBe(3);
    expect(countWords('An \\emph{important} result.')).toBe(3);
  });
});

describe('proseStats', () => {
  it('reports words, sentences, paragraphs and reading time', () => {
    const stats = proseStats('One two three. Four five!\n\nSix seven.');

    expect(stats.words).toBe(7);
    expect(stats.sentences).toBe(3);
    expect(stats.paragraphs).toBe(2);
    expect(stats.readingMinutes).toBe(1);
    expect(stats.characters).toBe(stats.charactersNoSpaces);
  });

  it('excludes math from word counts and counts math expressions', () => {
    const stats = proseStats('We know $x=1$ now.');

    expect(stats.words).toBe(3);
    expect(stats.sentences).toBe(1);
    expect(stats.mathExpressions).toBe(1);
  });

  it('handles empty input and scales reading minutes', () => {
    expect(proseStats('')).toMatchObject({
      words: 0,
      sentences: 0,
      paragraphs: 0,
      readingMinutes: 0,
      mathExpressions: 0,
    });

    const long = 'word '.repeat(450).trim();
    expect(proseStats(long).words).toBe(450);
    expect(proseStats(long).readingMinutes).toBe(2);
  });
});

describe('sectionCounts', () => {
  const text = [
    '\\section{Introduction}',
    'alpha beta gamma.',
    '\\subsection{Details}',
    'delta epsilon.',
    '\\subsection{More}',
    'zeta.',
    '\\section{Conclusion}',
    'eta theta.',
  ].join('\n');

  it('lists sections in order with levels, lines and word counts', () => {
    const sections = sectionCounts(text);

    expect(sections.map(({ kind, title, level, line }) => ({ kind, title, level, line }))).toEqual([
      { kind: 'section', title: 'Introduction', level: 1, line: 1 },
      { kind: 'subsection', title: 'Details', level: 2, line: 3 },
      { kind: 'subsection', title: 'More', level: 2, line: 5 },
      { kind: 'section', title: 'Conclusion', level: 1, line: 7 },
    ]);
    expect(sections.map((section) => section.words)).toEqual([9, 3, 2, 3]);
  });

  it('stops a section at the next heading of equal or higher level', () => {
    const sections = sectionCounts(text);
    const intro = sections[0]!;
    const details = sections[1]!;
    const more = sections[2]!;

    expect(intro.words).toBeGreaterThan(details.words);
    expect(details.words).toBeGreaterThan(more.words);
    // Nested headings count toward their parent but not their siblings.
    expect(intro.words).toBe(1 + 3 + 1 + 2 + 1 + 1);
  });
});

const vocabulary = new Set([
  'the',
  'quick',
  'brown',
  'fox',
  'jumps',
  'over',
  'lazy',
  'dog',
  'see',
  'cat',
  'sat',
  'on',
  'mat',
]);
const fakeDictionary = {
  correct: (word: string) => vocabulary.has(word),
  suggest: (word: string) => [`${word}-suggestion`],
};

describe('spellingIssues', () => {
  it('reports misspellings with original offsets and suggestions', () => {
    const text = 'The quikc brown fox jumps ovre the lazy dog.';
    const issues = spellingIssues(text, fakeDictionary);

    expect(issues.map((issue) => issue.word)).toEqual(['quikc', 'ovre']);
    const quikc = issues[0]!;
    expect(quikc.start).toBe(text.indexOf('quikc'));
    expect(quikc.end).toBe(text.indexOf('quikc') + 'quikc'.length);
    expect(quikc.suggestions).toEqual(['quikc-suggestion']);
    const ovre = issues[1]!;
    expect(ovre.start).toBe(text.indexOf('ovre'));
    expect(ovre.end).toBe(text.indexOf('ovre') + 'ovre'.length);
  });

  it('keeps offsets correct when LaTeX commands precede the misspelling', () => {
    const text = 'See \\cite{smith2020} the quikc cat sat on the mat.';
    const issues = spellingIssues(text, fakeDictionary);

    expect(issues).toHaveLength(1);
    expect(issues[0]!.word).toBe('quikc');
    expect(issues[0]!.start).toBe(text.indexOf('quikc'));
    expect(issues[0]!.end).toBe(text.indexOf('quikc') + 'quikc'.length);
  });

  it('honors dictionary words and the caller supplied known list', () => {
    expect(spellingIssues('The quick brown fox.', fakeDictionary)).toEqual([]);
    expect(
      spellingIssues('The quikc brown fox.', fakeDictionary, { known: new Set(['Quikc']) }),
    ).toEqual([]);
  });
});

describe('grammarIssues', () => {
  it('catches repeated words', () => {
    const text = 'We saw the the dog.';
    const issues = grammarIssues(text);

    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({
      rule: 'repeated-word',
      start: text.indexOf('the the'),
      end: text.indexOf('the the') + 'the the'.length,
      severity: 'warning',
      suggestion: null,
    });
  });

  it('catches a missing space after sentence punctuation', () => {
    const text = 'End.Next begins here.';
    const issues = grammarIssues(text);

    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({
      rule: 'missing-space',
      start: text.indexOf('.Next'),
      end: text.indexOf('.Next') + '.Next'.length,
      suggestion: '. Next',
    });
  });

  it('catches doubled punctuation', () => {
    const text = 'Wait,, what:: now.';
    const issues = grammarIssues(text);

    expect(issues.map((issue) => [issue.rule, issue.start, issue.end, issue.suggestion])).toEqual([
      ['double-punctuation', text.indexOf(',,'), text.indexOf(',,') + 2, ','],
      ['double-punctuation', text.indexOf('::'), text.indexOf('::') + 2, ':'],
    ]);
  });

  it('catches a/an mistakes with a replacement suggestion', () => {
    const text = 'This is a apple and an cat.';
    const issues = grammarIssues(text);

    expect(issues.map((issue) => [issue.rule, issue.suggestion])).toEqual([
      ['article-a', 'an apple'],
      ['article-an', 'a cat'],
    ]);
    expect(issues[0]!.start).toBe(text.indexOf('a apple'));
    expect(issues[1]!.start).toBe(text.indexOf('an cat'));
  });

  it('does not flag "a university" or "an hour"', () => {
    expect(grammarIssues('This is a university and an hour.')).toEqual([]);
    expect(grammarIssues('A university study took an hour.')).toEqual([]);
  });
});

describe('hoverTarget', () => {
  it('finds inline math around an offset', () => {
    const text = 'We know $x^2+y^2=1$ holds.';
    const target = hoverTarget(text, text.indexOf('x^2'));

    expect(target).toEqual({
      kind: 'math',
      from: text.indexOf('$'),
      to: text.lastIndexOf('$') + 1,
      tex: 'x^2+y^2=1',
      display: false,
    });
  });

  it('finds $$...$$ display math', () => {
    const text = 'Before $$E=mc^2$$ after';
    const target = hoverTarget(text, text.indexOf('E=mc^2'));

    expect(target).toEqual({
      kind: 'math',
      from: text.indexOf('$$'),
      to: text.lastIndexOf('$$') + 2,
      tex: 'E=mc^2',
      display: true,
    });
  });

  it('finds \\[...\\] display math', () => {
    const text = 'Before \\[a+b\\] after';
    const target = hoverTarget(text, text.indexOf('a+b'));

    expect(target).toEqual({
      kind: 'math',
      from: text.indexOf('\\['),
      to: text.indexOf('\\]') + 2,
      tex: 'a+b',
      display: true,
    });
  });

  it('finds reference commands and their keys', () => {
    const text = 'See \\ref{fig:plot} for details.';
    const target = hoverTarget(text, text.indexOf('fig:plot'));

    expect(target).toEqual({
      kind: 'reference',
      from: text.indexOf('\\ref'),
      to: text.indexOf('\\ref') + '\\ref{fig:plot}'.length,
      command: 'ref',
      key: 'fig:plot',
    });
  });

  it('finds citation commands and splits their keys', () => {
    const text = 'As shown \\citep[see][p.~2]{smith2020,jones2021}.';
    const from = text.indexOf('\\citep');

    expect(hoverTarget(text, text.indexOf('smith2020'))).toEqual({
      kind: 'citation',
      from,
      to: from + text.slice(from).indexOf('}') + 1,
      command: 'citep',
      keys: ['smith2020', 'jones2021'],
    });
  });

  it('finds equation environments at an offset', () => {
    const text = 'Before\n\\begin{equation}\nE = mc^2\n\\end{equation}\nAfter';
    const from = text.indexOf('\\begin{equation}');
    const target = hoverTarget(text, text.indexOf('mc^2'));

    expect(target).toEqual({
      kind: 'math',
      from,
      to: text.indexOf('\\end{equation}') + '\\end{equation}'.length,
      tex: 'E = mc^2',
      display: true,
    });
  });

  it('returns null when the offset is not in math or a reference', () => {
    expect(hoverTarget('plain text without markup', 4)).toBeNull();
    expect(hoverTarget('$$x$$ plain', 8)).toBeNull();
  });
});
