/**
 * Prose intelligence for LaTeX manuscripts.
 *
 * Every function here is pure and offset-preserving: callers can turn a finding
 * into an editor range without re-scanning the source. LaTeX commands, comments,
 * math and reference keys are masked to spaces; natural-language text keeps its
 * original offsets.
 */

export type ProseToken = { word: string; start: number; end: number };
export type ProseStats = {
  words: number;
  characters: number;
  charactersNoSpaces: number;
  sentences: number;
  paragraphs: number;
  readingMinutes: number;
  mathExpressions: number;
};
export type SectionCount = {
  kind: 'part' | 'chapter' | 'section' | 'subsection' | 'subsubsection';
  title: string;
  level: number;
  line: number;
  words: number;
};
export type SpellingIssue = {
  word: string;
  start: number;
  end: number;
  suggestions: string[];
};
export type GrammarIssue = {
  rule: string;
  message: string;
  start: number;
  end: number;
  suggestion: string | null;
  severity: 'warning' | 'info';
};

const CONTENT_COMMANDS = new Set([
  'title',
  'author',
  'date',
  'thanks',
  'section',
  'subsection',
  'subsubsection',
  'paragraph',
  'subparagraph',
  'chapter',
  'part',
  'caption',
  'footnote',
  'textbf',
  'textit',
  'textsl',
  'textsc',
  'texttt',
  'textsf',
  'textrm',
  'textup',
  'textnormal',
  'emph',
  'underline',
  'mbox',
  'hbox',
  'text',
  'mathrm',
  'mathbf',
  'mathit',
  'mathsf',
  'mathtt',
  'textcolor',
  'colorbox',
  'fbox',
  'makebox',
  'raisebox',
  'parbox',
  'minipage',
  'thanks',
  'keywords',
  'keyword',
  'abstract',
  'item',
  'description',
  'label',
  'tag',
]);
const BLANK_ARGUMENT_COMMANDS = new Set([
  'label',
  'ref',
  'eqref',
  'pageref',
  'autoref',
  'cref',
  'Cref',
  'nameref',
  'vref',
  'cite',
  'citep',
  'citet',
  'citealp',
  'citealt',
  'citeauthor',
  'citeyear',
  'citep',
  'Citep',
  'Citet',
  'autocite',
  'parencite',
  'textcite',
  'footcite',
  'supercite',
  'nocite',
  'citeA',
  'citeNP',
  'citeyearpar',
  'bibliography',
  'addbibresource',
  'bibliographystyle',
  'includegraphics',
  'includesvg',
  'input',
  'include',
  'includeonly',
  'documentclass',
  'usepackage',
  'RequirePackage',
  'newcommand',
  'renewcommand',
  'providecommand',
  'DeclareMathOperator',
  'setlength',
  'addtolength',
  'setcounter',
  'addtocounter',
  'pagestyle',
  'thispagestyle',
  'pagenumbering',
  'geometry',
  'hypersetup',
  'url',
  'href',
  'hyperref',
  'graphicspath',
  'lstinputlisting',
  'verb',
  'lstinline',
  'mintinline',
  'SI',
  'SIrange',
  'num',
  'qty',
  'qtyrange',
  'crefrange',
  'Crefrange',
  'vspace',
  'hspace',
  'rule',
  'cline',
  'multicolumn',
  'multirow',
  'arraybackslash',
  'renewcommand',
  'newenvironment',
  'renewenvironment',
  'def',
  'gdef',
  'edef',
  'xdef',
  'let',
  'newtheorem',
  'theoremstyle',
  'newcolumntype',
  'definecolor',
  'tikzset',
  'usetikzlibrary',
  'sisetup',
  'captionsetup',
  'ctexset',
  'affil',
  'affiliation',
  'email',
  'orcid',
  'inst',
  'fnref',
  'fnmark',
  'acknowledgments',
  'bibliography',
  'printbibliography',
  'maketitle',
  'tableofcontents',
  'listoffigures',
  'listoftables',
  'appendix',
  'frontmatter',
  'mainmatter',
  'backmatter',
  'clearpage',
  'newpage',
  'pagebreak',
  'hline',
  'toprule',
  'midrule',
  'bottomrule',
  'centering',
  'raggedright',
  'raggedleft',
  'noindent',
  'small',
  'footnotesize',
  'scriptsize',
  'tiny',
  'normalsize',
  'large',
  'Large',
  'LARGE',
  'huge',
  'Huge',
  'bfseries',
  'itshape',
  'ttfamily',
  'sffamily',
  'rmfamily',
  'selectfont',
  'color',
  'textwidth',
  'linewidth',
  'columnwidth',
  'textheight',
  'baselineskip',
  'parindent',
]);
const VERBATIM_ENVIRONMENTS = new Set([
  'verbatim',
  'verbatim*',
  'Verbatim',
  'BVerbatim',
  'lstlisting',
  'minted',
  'comment',
  'alltt',
]);
const MATH_ENVIRONMENTS = new Set([
  'equation',
  'equation*',
  'align',
  'align*',
  'eqnarray',
  'eqnarray*',
  'gather',
  'gather*',
  'multline',
  'multline*',
  'flalign',
  'flalign*',
  'alignat',
  'alignat*',
  'displaymath',
  'math',
  'split',
  'cases',
  'matrix',
  'pmatrix',
  'bmatrix',
  'vmatrix',
  'array',
]);
const WORD_COMMANDS = new Set(['text', 'mathrm', 'textrm', 'textnormal', 'mbox', 'hbox']);
const SENTENCE_ABBREVIATIONS = new Set([
  'e.g.',
  'i.e.',
  'fig.',
  'figs.',
  'eq.',
  'eqs.',
  'ref.',
  'refs.',
  'sec.',
  'secs.',
  'vs.',
  'al.',
  'approx.',
  'ca.',
  'cf.',
  'dr.',
  'prof.',
  'no.',
  'nos.',
  'vol.',
  'pp.',
  'p.',
  'ed.',
  'eds.',
  'etc.',
  'inc.',
  'ltd.',
  'jr.',
  'sr.',
  'st.',
  'mt.',
]);

function isWordCharacter(code: number): boolean {
  const char = String.fromCodePoint(code);
  return /[\p{L}\p{N}'’\-–]/u.test(char);
}

function skipBracket(text: string, start: number, open: string, close: string): number {
  // Returns the index after the matching close bracket. Supports one nesting level,
  // which covers optional arguments in practice.
  let depth = 0;
  for (let i = start; i < text.length; i++) {
    const char = text[i]!;
    if (char === '\\') {
      i++;
      continue;
    }
    if (char === open) depth++;
    else if (char === close) {
      depth--;
      if (depth === 0) return i + 1;
    }
  }
  return text.length;
}

function blank(buffer: string[], from: number, to: number): void {
  for (let i = from; i < to && i < buffer.length; i++) buffer[i] = ' ';
}

/**
 * Mask LaTeX syntax while preserving offsets. The returned string has the same
 * length as the input: every masked character becomes a space.
 */
export function proseMask(text: string): { masked: string; math: number } {
  const out = text.split('');
  let math = 0;
  const n = text.length;
  for (let i = 0; i < n;) {
    const char = text[i]!;
    if (char === '%') {
      let backslashes = 0;
      for (let j = i - 1; j >= 0 && text[j] === '\\'; j--) backslashes++;
      if (backslashes % 2 === 1) {
        i++;
        continue;
      }
      let end = text.indexOf('\n', i);
      if (end < 0) end = n;
      blank(out, i, end);
      i = end;
      continue;
    }
    if (char === '\\' && (text[i + 1] === '[' || text[i + 1] === '(')) {
      math++;
      const close = text[i + 1] === '[' ? '\\]' : '\\)';
      const end = text.indexOf(close, i + 2);
      const stop = end < 0 ? n : end + 2;
      blank(out, i, stop);
      i = stop;
      continue;
    }
    if (char === '\\') {
      // Escaped literal: keep the character, not the backslash.
      if (i + 1 < n && /[%&#_$~{}]/.test(text[i + 1]!)) {
        out[i] = ' ';
        i += 2;
        continue;
      }
      let end = i + 1;
      while (end < n && /[A-Za-z@]/.test(text[end]!)) end++;
      const command = text.slice(i + 1, end);
      blank(out, i, end);
      if (!command) {
        i = end;
        continue;
      }
      if (command === 'begin' || command === 'end') {
        let cursor = end;
        while (cursor < n && /\s/.test(text[cursor]!)) cursor++;
        if (text[cursor] === '{') {
          const close = skipBracket(text, cursor, '{', '}');
          const env = text.slice(cursor + 1, close - 1).trim();
          blank(out, end, close);
          if (command === 'begin' && VERBATIM_ENVIRONMENTS.has(env)) {
            const pattern = new RegExp(`\\\\end\\s*\\{\\s*${escapeRegExp(env)}\\s*\\}`, 'g');
            pattern.lastIndex = close;
            const match = pattern.exec(text);
            const stop = match ? match.index + match[0].length : n;
            blank(out, close, stop);
            i = stop;
          } else if (command === 'begin' && MATH_ENVIRONMENTS.has(env)) {
            math++;
            const pattern = new RegExp(`\\\\end\\s*\\{\\s*${escapeRegExp(env)}\\s*\\}`, 'g');
            pattern.lastIndex = close;
            const match = pattern.exec(text);
            const stop = match ? match.index + match[0].length : n;
            blank(out, close, stop);
            i = stop;
          } else {
            i = close;
          }
          continue;
        }
        i = end;
        continue;
      }
      if (command === 'verb' || command === 'lstinline' || command === 'mintinline') {
        let cursor = end;
        if (command !== 'verb') {
          while (cursor < n && /\s/.test(text[cursor]!)) cursor++;
          if (text[cursor] === '[') cursor = skipBracket(text, cursor, '[', ']');
          while (cursor < n && /\s/.test(text[cursor]!)) cursor++;
        }
        const delimiter = text[cursor] ?? '';
        if (delimiter) {
          let close = text.indexOf(delimiter, cursor + 1);
          if (close < 0) close = n;
          blank(out, end, close + 1);
          i = close + 1;
        } else i = end;
        continue;
      }
      if (command === 'href') {
        // Keep the link text, blank the URL argument.
        let cursor = end;
        while (cursor < n && /\s/.test(text[cursor]!)) cursor++;
        if (text[cursor] === '{') {
          const close = skipBracket(text, cursor, '{', '}');
          blank(out, cursor, close);
          i = close;
        } else i = end;
        continue;
      }
      if (command === 'url') {
        let cursor = end;
        while (cursor < n && /\s/.test(text[cursor]!)) cursor++;
        if (text[cursor] === '{') {
          const close = skipBracket(text, cursor, '{', '}');
          blank(out, cursor, close);
          i = close;
        } else i = end;
        continue;
      }
      // Blank optional arguments, then decide whether the mandatory argument is prose.
      let cursor = end;
      while (cursor < n && /[ \t]/.test(text[cursor]!)) cursor++;
      if (text[cursor] === '*') {
        blank(out, cursor, cursor + 1);
        cursor++;
      }
      while (text[cursor] === '[') {
        const close = skipBracket(text, cursor, '[', ']');
        blank(out, cursor, close);
        cursor = close;
        while (cursor < n && /[ \t]/.test(text[cursor]!)) cursor++;
      }
      const content = CONTENT_COMMANDS.has(command) || WORD_COMMANDS.has(command);
      const blankArgs =
        BLANK_ARGUMENT_COMMANDS.has(command) ||
        command.startsWith('cite') ||
        command.startsWith('Cref') ||
        command.startsWith('cref');
      if ((blankArgs || !content) && text[cursor] === '{') {
        const close = skipBracket(text, cursor, '{', '}');
        blank(out, cursor, close);
        i = close;
      } else if (content && text[cursor] === '{') {
        // The command name is hidden; the braces become separators and the prose
        // inside remains scannable.
        out[cursor] = ' ';
        i = cursor + 1;
      } else i = end;
      continue;
    }
    if (char === '$') {
      math++;
      const double = text[i + 1] === '$';
      if (text[i - 1] === '\\') {
        out[i] = ' ';
        i++;
        continue;
      }
      const delimiter = double ? '$$' : '$';
      const start = i;
      let end = -1;
      for (let j = i + delimiter.length; j < n; j++) {
        if (text[j] === '\\') {
          j++;
          continue;
        }
        if (text.startsWith(delimiter, j)) {
          end = j + delimiter.length;
          break;
        }
      }
      if (end < 0) {
        blank(out, start, n);
        i = n;
      } else {
        blank(out, start, end);
        i = end;
      }
      continue;
    }
    if (char === '\\' && (text[i + 1] === '[' || text[i + 1] === '(')) {
      // Defensive: the branch above handles this, but retain for clarity.
    }
    if (
      char === '{' ||
      char === '}' ||
      char === '&' ||
      char === '_' ||
      char === '^' ||
      char === '~'
    ) {
      out[i] = ' ';
      i++;
      continue;
    }
    i++;
  }
  return { masked: out.join(''), math };
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Split masked prose into words with original source offsets. */
export function proseTokens(text: string): ProseToken[] {
  const { masked } = proseMask(text);
  const tokens: ProseToken[] = [];
  let start = -1;
  for (let i = 0; i <= masked.length; i++) {
    const char = masked[i];
    const word =
      i < masked.length && char !== undefined ? isWordCharacter(char.charCodeAt(0)) : false;
    if (word && start < 0) start = i;
    if (!word && start >= 0) {
      let from = start;
      let to = i;
      // Trim punctuation-like connectors at the edges.
      while (from < to && /[-–']/.test(masked[from]!)) from++;
      while (to > from && /[-–']/.test(masked[to - 1]!)) to--;
      if (to - from >= 1) tokens.push({ word: masked.slice(from, to), start: from, end: to });
      start = -1;
    }
  }
  return tokens;
}

export function countWords(text: string): number {
  return proseTokens(text).length;
}

export function proseStats(text: string): ProseStats {
  const tokens = proseTokens(text);
  const { masked, math } = proseMask(text);
  const sentences =
    masked
      .split(/[.!?]+(?=\s|$)/)
      .map((sentence) => sentence.trim())
      .filter((sentence) => /[\p{L}\p{N}]/u.test(sentence)).length || (tokens.length ? 1 : 0);
  const paragraphs = masked
    .split(/\n\s*\n/)
    .filter((paragraph) => /[\p{L}\p{N}]/u.test(paragraph)).length;
  const characters = masked.replace(/\s/g, '').length;
  // 225 words per minute is a conventional silent reading rate for adults.
  const readingMinutes = tokens.length ? Math.max(1, Math.round(tokens.length / 225)) : 0;
  return {
    words: tokens.length,
    characters,
    charactersNoSpaces: characters,
    sentences,
    paragraphs,
    readingMinutes,
    mathExpressions: math,
  };
}

const SECTION_PATTERN =
  /\\(part|chapter|section|subsection|subsubsection)\*?(?:\s*\[[^\]]*\])?\s*\{/g;
const SECTION_LEVEL: Record<SectionCount['kind'], number> = {
  part: -1,
  chapter: 0,
  section: 1,
  subsection: 2,
  subsubsection: 3,
};

/** Approximate per-section prose counts. Math and citations are excluded. */
export function sectionCounts(text: string): SectionCount[] {
  const visible = text.replace(/(?<!\\)%[^\n]*/g, (comment) => ' '.repeat(comment.length));
  const sections: Array<SectionCount & { offset: number }> = [];
  for (const match of visible.matchAll(SECTION_PATTERN)) {
    const kind = match[1] as SectionCount['kind'];
    const offset = match.index ?? 0;
    const open = offset + match[0].length - 1;
    let depth = 0;
    let end = visible.length;
    for (let cursor = open; cursor < visible.length; cursor++) {
      if (visible[cursor] === '\\') {
        cursor++;
        continue;
      }
      if (visible[cursor] === '{') depth++;
      else if (visible[cursor] === '}') {
        depth--;
        if (depth === 0) {
          end = cursor + 1;
          break;
        }
      }
    }
    const title = visible.slice(open + 1, Math.max(open + 1, end - 1)).trim();
    sections.push({
      kind,
      title: title.slice(0, 300) || '(untitled)',
      level: SECTION_LEVEL[kind],
      line: visible.slice(0, offset).split('\n').length,
      words: 0,
      offset,
    });
  }
  sections.sort((a, b) => a.offset - b.offset);
  for (let i = 0; i < sections.length; i++) {
    const current = sections[i]!;
    let end = text.length;
    for (let j = i + 1; j < sections.length; j++) {
      if (sections[j]!.level <= current.level) {
        end = sections[j]!.offset;
        break;
      }
    }
    current.words = countWords(visible.slice(current.offset, end));
  }
  return sections.map(({ offset: _offset, ...section }) => section);
}

/** Normalize text for comparison and word counting. */
export function normalizeWord(word: string): string {
  return word.toLowerCase().replace(/[’']/g, "'");
}

/**
 * Offline spell checking. The caller supplies a dictionary implementation so the
 * domain layer stays dependency-free and testable.
 */
export function spellingIssues(
  text: string,
  dictionary: { correct(word: string): boolean; suggest(word: string): string[] },
  options: { known?: ReadonlySet<string>; limit?: number } = {},
): SpellingIssue[] {
  const issues: SpellingIssue[] = [];
  const known = new Set([...(options.known ? options.known.values() : [])].map(normalizeWord));
  const limit = options.limit ?? 400;
  const sentenceStart = new Set<number>();
  const { masked } = proseMask(text);
  for (const match of masked.matchAll(/(?:^|[.!?]\s+)([A-Za-z\p{L}][\p{L}'’-]*)/gu)) {
    if (match.index !== undefined) sentenceStart.add(match.index + match[0].indexOf(match[1]!));
  }
  for (const token of proseTokens(text)) {
    const raw = token.word;
    if (raw.length < 3 || raw.length > 64) continue;
    if (/\d/.test(raw)) continue;
    if (/^[A-Z]{2,6}s?$/.test(raw)) continue; // acronyms
    if (/[a-z][A-Z]/.test(raw)) continue; // CamelCase identifiers
    if (/^(?:[A-Z]\.){2,}$/.test(raw)) continue;
    const normalized = normalizeWord(raw);
    if (known.has(normalized)) continue;
    if (dictionary.correct(normalized)) continue;
    // A capitalized token inside a sentence is usually a proper noun or a term
    // from the bibliography. Only report sentence-initial capitals unless the
    // lower-case form is obviously misspelled by the dictionary.
    const startsSentence = sentenceStart.has(token.start);
    const capitalized = /^[A-Z\p{Lu}]/u.test(raw);
    if (capitalized && !startsSentence && !raw.includes("'")) {
      const titleCase = raw.slice(0, 1).toLowerCase() + raw.slice(1);
      if (!dictionary.correct(titleCase)) continue;
    }
    issues.push({
      word: raw,
      start: token.start,
      end: token.end,
      suggestions: dictionary.suggest(normalized).slice(0, 5),
    });
    if (issues.length >= limit) break;
  }
  return issues;
}

const GRAMMAR_RULES: Array<{
  rule: string;
  pattern: RegExp;
  message: string;
  replacement?: string;
  severity?: 'warning' | 'info';
}> = [
  {
    rule: 'repeated-word',
    pattern: /\b([\p{L}][\p{L}'’-]{1,30})\s+\1\b/giu,
    message: 'This word is repeated.',
    severity: 'warning',
  },
  {
    rule: 'comprised-of',
    pattern: /\b(?:is|are|was|were)\s+comprised\s+of\b/gi,
    message: 'Prefer “composed of” or “consists of” over “comprised of”.',
    replacement: 'composed of',
    severity: 'info',
  },
  {
    rule: 'due-to-the-fact',
    pattern: /\bdue\s+to\s+the\s+fact\s+that\b/gi,
    message: 'Prefer “because” for a shorter sentence.',
    replacement: 'because',
    severity: 'info',
  },
  {
    rule: 'in-order-to',
    pattern: /\bin\s+order\s+to\b/gi,
    message: 'Prefer “to” unless the longer form is needed for rhythm.',
    replacement: 'to',
    severity: 'info',
  },
  {
    rule: 'alot',
    pattern: /\ba\s+lot\b/gi,
    message: 'In formal prose, prefer “many”, “much” or a precise quantity.',
    severity: 'info',
  },
  {
    rule: 'et-al',
    pattern: /\bet\s+al(?!\.)\b/gi,
    message: 'Use “et al.” with the period.',
    replacement: 'et al.',
    severity: 'info',
  },
  {
    rule: 'missing-space',
    pattern: /([.!?])([A-Z][a-z]{2,})/g,
    message: 'Add a space after the sentence punctuation.',
    severity: 'warning',
  },
  {
    rule: 'space-before-punctuation',
    pattern: /\s+[,.;:](?=\s|$)/g,
    message: 'Remove the space before this punctuation mark.',
    severity: 'warning',
  },
  {
    rule: 'double-punctuation',
    pattern: /([,;:])\1+/g,
    message: 'Remove the repeated punctuation.',
    severity: 'warning',
  },
  {
    rule: 'article-a',
    pattern: /\ba\s+([aeiou][a-z]{2,})\b/gi,
    message: 'Use “an” before a vowel sound.',
    severity: 'warning',
  },
  {
    rule: 'article-an',
    pattern: /\ban\s+([bcdfgjklmnpqrstvwxyz][a-z]{2,})\b/gi,
    message: 'Use “a” before a consonant sound.',
    severity: 'warning',
  },
  {
    rule: 'article-a-silent-h',
    pattern: /\ba\s+(hour|honest|honou?r|heir)\b/gi,
    message: 'Use “an” before a silent h.',
    severity: 'warning',
  },
];

function isArticleException(word: string, article: 'a' | 'an'): boolean {
  const lower = word.toLowerCase();
  if (article === 'a') {
    // "a university", "a user", "a one-off", "a European"
    return /^(?:uni|use|user|usu|uti|ure|uro|eu|ewe|one|once)/.test(lower);
  }
  // "an hour", "an honest", "an honour", "an heir"
  return /^(?:hour|honest|honou?r|heir)/.test(lower);
}

/** High-precision grammar and style checks over masked prose. */
export function grammarIssues(text: string, limit = 200): GrammarIssue[] {
  const { masked } = proseMask(text);
  const issues: GrammarIssue[] = [];
  for (const rule of GRAMMAR_RULES) {
    const pattern = new RegExp(rule.pattern.source, rule.pattern.flags);
    for (const match of masked.matchAll(pattern)) {
      if (match.index === undefined) continue;
      if (rule.rule === 'missing-space') {
        const before = masked.slice(Math.max(0, match.index - 6), match.index + 1);
        const abbreviation = SENTENCE_ABBREVIATIONS.has(before.slice(-5).toLowerCase());
        if (abbreviation) continue;
      }
      let replacement = rule.replacement ?? null;
      if (rule.rule === 'article-a' || rule.rule === 'article-an') {
        const article = rule.rule === 'article-a' ? 'a' : 'an';
        const word = match[1] ?? '';
        if (isArticleException(word, article)) continue;
        if (!/^(?:a|an)\b/i.test(match[0])) continue;
        replacement = (article === 'a' ? 'an ' : 'a ') + word;
      }
      if (rule.rule === 'article-a-silent-h') replacement = `an ${match[1] ?? ''}`;
      if (rule.rule === 'missing-space') replacement = `${match[1]} ${match[2]}`;
      if (rule.rule === 'space-before-punctuation') replacement = match[0].trimStart();
      if (rule.rule === 'double-punctuation') replacement = match[1] ?? null;
      issues.push({
        rule: rule.rule,
        message: rule.message,
        start: match.index,
        end: match.index + match[0].length,
        suggestion: replacement,
        severity: rule.severity ?? 'warning',
      });
      if (issues.length >= limit) return issues.sort((a, b) => a.start - b.start);
    }
  }
  return issues.sort((a, b) => a.start - b.start);
}

/** Flesch reading ease (0–100, higher is easier). Crude but useful as a trend. */
export function readingEase(text: string): number {
  const stats = proseStats(text);
  const tokens = proseTokens(text);
  if (!tokens.length) return 0;
  const syllables = tokens.reduce((total, token) => total + syllableCount(token.word), 0);
  const words = tokens.length;
  const sentences = Math.max(1, stats.sentences);
  return Math.max(
    0,
    Math.min(100, 206.835 - 1.015 * (words / sentences) - 84.6 * (syllables / words)),
  );
}

function syllableCount(word: string): number {
  const value = word.toLowerCase().replace(/[^a-z]/g, '');
  if (value.length <= 3) return 1;
  const groups = value
    .replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, '')
    .replace(/^y/, '')
    .match(/[aeiouy]{1,2}/g);
  return Math.max(1, groups?.length ?? 1);
}

/** Find a math expression, reference or citation surrounding an offset. */
export type HoverTarget =
  | { kind: 'math'; from: number; to: number; tex: string; display: boolean }
  | { kind: 'reference'; from: number; to: number; command: string; key: string }
  | { kind: 'citation'; from: number; to: number; command: string; keys: string[] };

export function hoverTarget(text: string, offset: number): HoverTarget | null {
  const safe = Math.max(0, Math.min(offset, text.length));
  // Reference and citation commands: inspect the line around the cursor.
  const lineStart = text.lastIndexOf('\n', safe - 1) + 1;
  const lineEnd = text.indexOf('\n', safe);
  const line = text.slice(lineStart, lineEnd < 0 ? text.length : lineEnd);
  const reference = /\\(ref|eqref|pageref|autoref|cref|Cref|nameref|vref)\s*\{([^{}]+)\}/g;
  for (const match of line.matchAll(reference)) {
    const from = lineStart + (match.index ?? 0);
    const to = from + match[0].length;
    if (safe >= from && safe <= to)
      return { kind: 'reference', from, to, command: match[1]!, key: match[2]!.trim() };
  }
  const citation = /\\([A-Za-z]*cite[A-Za-z]*|nocite)\*?(?:\s*\[[^\]]*\]){0,2}\s*\{([^{}]+)\}/g;
  for (const match of line.matchAll(citation)) {
    const from = lineStart + (match.index ?? 0);
    const to = from + match[0].length;
    if (safe >= from && safe <= to)
      return {
        kind: 'citation',
        from,
        to,
        command: match[1]!,
        keys: match[2]!
          .split(',')
          .map((key) => key.trim())
          .filter(Boolean)
          .slice(0, 20),
      };
  }
  // Display math environments.
  const environments =
    /\\begin\{(equation\*?|align\*?|gather\*?|multline\*?|displaymath|flalign\*?|eqnarray\*?)\}([\s\S]*?)\\end\{\1\}/g;
  for (const match of text.matchAll(environments)) {
    const from = match.index ?? 0;
    const to = from + match[0].length;
    if (safe >= from && safe <= to)
      return {
        kind: 'math',
        from,
        to,
        tex: match[2]!.trim(),
        display: true,
      };
  }
  // Delimited math. Match actual delimiter pairs and test the cursor against
  // the whole span; searching from the nearest `$` can turn prose between two
  // expressions into a fake equation.
  const pairs: Array<{ pattern: RegExp; display: boolean }> = [
    { pattern: /\$\$([\s\S]*?)\$\$/g, display: true },
    { pattern: /\\\[([\s\S]*?)\\\]/g, display: true },
    { pattern: /\\\(([\s\S]*?)\\\)/g, display: false },
    { pattern: /(?<!\\)\$([^$\n]*?)\$/g, display: false },
  ];
  for (const pair of pairs) {
    for (const match of text.matchAll(pair.pattern)) {
      const from = match.index ?? 0;
      const to = from + match[0].length;
      if (safe < from || safe > to) continue;
      const tex = match[1]?.trim() ?? '';
      if (tex) return { kind: 'math', from, to, tex, display: pair.display };
    }
  }
  return null;
}
