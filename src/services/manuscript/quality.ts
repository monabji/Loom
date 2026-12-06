import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import nspell from 'nspell';
import type { BuildInput, BuildService } from '../latex/builds';
import type {
  HoverValue,
  ManuscriptOverview,
  QualityIssue,
  ReferenceRecord,
} from '../../contracts/manuscript';
import { sectionCountSchema } from '../../contracts/manuscript';
import type { z } from 'zod';
import {
  grammarIssues,
  hoverTarget,
  proseStats,
  readingEase,
  sectionCounts,
  spellingIssues,
} from '../../domain/prose';
import { bibliographyRecords, lintLatex, type LintFile } from '../../domain/latexLint';
import {
  isRetractedRecord,
  normalizeDoi,
  referenceSummary,
  requiredFields,
  validDoi,
} from '../../domain/referencesQuality';
import { runTool, latexEnvironment } from '../latex/tools';

type SectionCount = z.infer<typeof sectionCountSchema>;

let spell: Promise<ReturnType<typeof nspell>> | null = null;
/**
 * dictionary-en is ESM with top-level await. Load it lazily so the CJS utility
 * process can use it without a startup require of an ESM-only package.
 */
function dictionaryInstance(): Promise<ReturnType<typeof nspell>> {
  if (!spell) spell = import('dictionary-en').then((module) => nspell(module.default));
  return spell;
}

function offsetInText(text: string, line: number, column: number): number {
  const lines = text.split('\n');
  let offset = 0;
  for (let index = 0; index < Math.min(line - 1, lines.length); index++)
    offset += lines[index]!.length + 1;
  return Math.min(text.length, offset + Math.max(0, column));
}

function lineExcerpt(text: string, offset: number): string {
  const start = text.lastIndexOf('\n', Math.max(0, offset - 1)) + 1;
  const end = text.indexOf('\n', offset);
  return text
    .slice(start, end < 0 ? text.length : end)
    .trim()
    .slice(0, 300);
}

function linePosition(text: string, offset: number) {
  let line = 1;
  let lineStart = 0;
  for (let i = 0; i < offset && i < text.length; i++)
    if (text.charCodeAt(i) === 10) {
      line++;
      lineStart = i + 1;
    }
  return { line, column: Math.max(0, offset - lineStart) };
}

function toIssue(
  path: string,
  text: string,
  kind: QualityIssue['kind'],
  severity: QualityIssue['severity'],
  rule: string,
  message: string,
  offset: number,
  length: number,
  suggestion: string | null = null,
): QualityIssue {
  const at = linePosition(text, offset);
  return {
    id: `${kind}:${rule}:${path}:${at.line}:${at.column}`.slice(0, 200),
    kind,
    severity,
    rule,
    message: message.slice(0, 2000),
    path,
    line: at.line,
    column: at.column,
    length: Math.max(1, Math.min(100_000, length)),
    suggestion: suggestion?.slice(0, 500) ?? null,
    excerpt: lineExcerpt(text, offset) || null,
  };
}

function projectWords(files: LintFile[]): Set<string> {
  const known = new Set<string>();
  const add = (value: string) => {
    for (const token of value.match(/[\p{L}][\p{L}'’-]{2,}/gu) ?? [])
      if (/^[A-Z\p{Lu}]/u.test(token)) known.add(token.toLowerCase());
  };
  for (const file of files) {
    if (file.path.endsWith('.bib')) {
      for (const match of file.text.matchAll(
        /^\s*(?:author|editor|title|journal|booktitle|publisher|school|institution)\s*=\s*\{(.*)\}\s*,?$/gim,
      ))
        add(match[1]!);
    }
  }
  for (const term of [
    'latex',
    'bibtex',
    'biber',
    'texlab',
    'pdf',
    'pdftex',
    'xelatex',
    'lualatex',
    'pdflatex',
    'arxiv',
    'doi',
    'url',
    'html',
    'css',
    'json',
    'sqlite',
    'api',
    'llm',
    'gpu',
    'cpu',
    'tikz',
    'pgfplots',
    'beamer',
    'zotero',
    'crossref',
    'openalex',
    'verapdf',
    'loom',
  ])
    known.add(term);
  return known;
}

export class QualityService {
  private knownCache = { key: '', words: new Set<string>() };
  constructor(private builds: BuildService) {}
  private tool(name: 'latexindent' | 'chktex' | 'lacheck') {
    return this.builds.tool(name);
  }
  private known(input: BuildInput) {
    const key = `${input.snapshot.id}:${input.snapshot.sourceRevision}`;
    if (this.knownCache.key === key) return this.knownCache.words;
    const words = projectWords(
      input.files
        .filter((file) => file.text !== null)
        .map((file) => ({ path: file.path, text: file.text! })),
    );
    this.knownCache = { key, words };
    return words;
  }
  private builtinLint(input: BuildInput, fileId: string, text: string): QualityIssue[] {
    const files: LintFile[] = input.files
      .filter((file) => file.text !== null)
      .map((file) => ({
        path: file.path,
        text: file.id === fileId ? text : file.text!,
      }));
    const engine = input.settings?.engine ?? 'pdflatex';
    const root = input.files.find((file) => file.id === input.snapshot.rootId)?.path ?? null;
    return lintLatex(files, { engine, root, accessibility: true }).map((issue) => ({
      ...issue,
      id: `${issue.rule}:${issue.path}:${issue.line}:${issue.column}`.slice(0, 200),
      kind:
        issue.rule === 'missing-alt-text' || issue.rule === 'unicode-pdflatex'
          ? 'accessibility'
          : issue.rule.includes('bib') ||
              issue.rule === 'missing-citation' ||
              issue.rule === 'retracted-reference' ||
              issue.rule === 'invalid-doi'
            ? 'reference'
            : 'latex',
      suggestion: null,
      excerpt: lineExcerpt(
        files.find((entry) => entry.path === issue.path)?.text ?? '',
        offsetInText(
          files.find((entry) => entry.path === issue.path)?.text ?? '',
          issue.line,
          issue.column,
        ),
      ),
    })) as QualityIssue[];
  }
  private async proseLint(
    input: BuildInput,
    fileId: string,
    text: string,
  ): Promise<QualityIssue[]> {
    const file = input.files.find((entry) => entry.id === fileId);
    if (!file) return [];
    const issues: QualityIssue[] = [];
    const known = this.known(input);
    const dictionary = await dictionaryInstance();
    for (const misspelling of spellingIssues(text, dictionary, { known, limit: 300 }))
      issues.push(
        toIssue(
          file.path,
          text,
          'spelling',
          'warning',
          'spelling',
          `“${misspelling.word}” is not in the English dictionary.`,
          misspelling.start,
          misspelling.end - misspelling.start,
          misspelling.suggestions[0] ?? null,
        ),
      );
    for (const grammar of grammarIssues(text, 200))
      issues.push(
        toIssue(
          file.path,
          text,
          grammar.rule.includes('article') || grammar.rule === 'missing-space'
            ? 'grammar'
            : 'style',
          grammar.severity,
          grammar.rule,
          grammar.message,
          grammar.start,
          grammar.end - grammar.start,
          grammar.suggestion,
        ),
      );
    // LanguageTool-class statistics belong in the overview, not the linter.
    return issues;
  }
  private async externalLint(
    input: BuildInput,
    fileId: string,
    text: string,
  ): Promise<QualityIssue[]> {
    await this.builds.detect();
    const file = input.files.find((entry) => entry.id === fileId);
    if (!file) return [];
    const issues: QualityIssue[] = [];
    const directory = await mkdtemp(join(tmpdir(), 'loom-lint-'));
    const target = join(directory, 'current.tex');
    try {
      await writeFile(target, text, { mode: 0o600 });
      const chktex = this.tool('chktex');
      if (chktex?.available && chktex.executable) {
        try {
          const result = await runTool(
            chktex.executable,
            [
              '-q',
              '-f',
              '%l:%c:%d:%m\n',
              '-n',
              '3',
              '-n',
              '8',
              '-n',
              '13',
              '-n',
              '24',
              '-n',
              '36',
              'current.tex',
            ],
            {
              cwd: directory,
              timeoutMs: 15_000,
              env: latexEnvironment(),
            },
          );
          for (const line of result.output.split('\n')) {
            const match = /^(\d+):(\d+):(\d+):(.+)$/.exec(line.trim());
            if (!match) continue;
            const lineNumber = Number(match[1]);
            const column = Number(match[2]);
            issues.push({
              id: `chktex:${file.path}:${lineNumber}:${column}`.slice(0, 200),
              kind: 'latex',
              severity: 'warning',
              rule: 'chktex',
              message: match[4]!.slice(0, 2000),
              path: file.path,
              line: Math.max(1, lineNumber),
              column: Math.max(0, column),
              length: 1,
              suggestion: null,
              excerpt: null,
            });
            if (issues.length >= 200) break;
          }
        } catch {
          /* Tool failures never hide built-in lint. */
        }
      }
      const lacheck = this.tool('lacheck');
      if (lacheck?.available && lacheck.executable) {
        try {
          const result = await runTool(lacheck.executable, ['current.tex'], {
            cwd: directory,
            timeoutMs: 15_000,
            env: latexEnvironment(),
          });
          for (const line of result.output.split('\n')) {
            const match = /^"?(?:[^":]+)"?:(\d+):\s*(.+)$/.exec(line.trim());
            if (!match || issues.length >= 300) continue;
            issues.push({
              id: `lacheck:${file.path}:${match[1]}`.slice(0, 200),
              kind: 'latex',
              severity: 'info',
              rule: 'lacheck',
              message: match[2]!.slice(0, 2000),
              path: file.path,
              line: Math.max(1, Number(match[1])),
              column: 0,
              length: 1,
              suggestion: null,
              excerpt: null,
            });
          }
        } catch {
          /* Optional tool. */
        }
      }
    } finally {
      await rm(directory, { recursive: true, force: true }).catch(() => undefined);
    }
    return issues;
  }
  async lint(input: BuildInput, fileId: string, text: string): Promise<QualityIssue[]> {
    const current = input.files.find((entry) => entry.id === fileId);
    if (!current) throw new Error('This source file is no longer in the project.');
    const builtin = this.builtinLint(input, fileId, text).filter(
      (issue) => issue.path === current.path,
    );
    const prose = await this.proseLint(input, fileId, text);
    const external = await this.externalLint(input, fileId, text);
    // External tools often repeat built-in findings; keep one message per span.
    const seen = new Set<string>();
    const merged: QualityIssue[] = [];
    for (const issue of [...builtin, ...prose, ...external]) {
      const key = `${issue.path}:${issue.line}:${issue.rule}:${issue.message.slice(0, 80)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(issue);
      if (merged.length >= 1200) break;
    }
    return merged.sort(
      (a, b) => a.path!.localeCompare(b.path!) || a.line - b.line || a.column - b.column,
    );
  }
  async format(
    input: BuildInput,
    fileId: string,
    text: string,
    mode: 'auto' | 'builtin',
  ): Promise<{ text: string; tool: 'latexindent' | 'builtin'; message: string }> {
    await this.builds.detect();
    const file = input.files.find((entry) => entry.id === fileId);
    if (!file) throw new Error('Select a text source file to format.');
    const tool = this.tool('latexindent');
    if (mode !== 'builtin' && tool?.available && tool.executable) {
      const directory = await mkdtemp(join(tmpdir(), 'loom-format-'));
      try {
        await writeFile(join(directory, 'input.tex'), text, { mode: 0o600 });
        const result = await runTool(tool.executable, ['-o', 'formatted.tex', 'input.tex'], {
          cwd: directory,
          timeoutMs: 30_000,
          env: latexEnvironment(),
        });
        if (result.code !== 0)
          throw new Error(
            `latexindent did not complete (exit ${result.code}). The built-in formatter is still available.`,
          );
        const formatted = await readFile(join(directory, 'formatted.tex'), 'utf8');
        if (formatted.length > 8 * 1024 * 1024)
          throw new Error('The formatted document exceeds the supported size.');
        return {
          text: formatted,
          tool: 'latexindent',
          message: 'Formatted with latexindent. Review the preview before applying.',
        };
      } catch (error) {
        if (mode === 'auto')
          return {
            text: builtinFormat(text),
            tool: 'builtin',
            message:
              error instanceof Error && /latexindent did not complete/.test(error.message)
                ? 'latexindent failed; used the built-in formatter.'
                : 'Built-in formatter used.',
          };
        throw error;
      } finally {
        await rm(directory, { recursive: true, force: true }).catch(() => undefined);
      }
    }
    return {
      text: builtinFormat(text),
      tool: 'builtin',
      message:
        mode === 'builtin'
          ? 'Formatted with the built-in formatter.'
          : 'latexindent is not installed; used the built-in formatter.',
    };
  }
  async hover(
    input: BuildInput,
    fileId: string,
    text: string,
    offset: number,
  ): Promise<HoverValue | null> {
    const files = input.files.map((file) => (file.id === fileId ? { ...file, text } : file));
    const target = hoverTarget(text, offset);
    if (!target) return null;
    if (target.kind === 'math') return target;
    if (target.kind === 'reference') {
      const definition = this.labelDefinition(files, target.key);
      return {
        kind: 'reference',
        key: target.key,
        command: target.command,
        definition,
      };
    }
    const records = bibliographyRecords(
      files
        .filter((file) => file.text !== null)
        .map((file) => ({ path: file.path, text: file.text! })),
    );
    return {
      kind: 'citation',
      command: target.command,
      records: target.keys.slice(0, 20).map((key) => {
        const record = records.find((entry) => entry.key === key);
        return {
          key,
          title: record?.fields.title?.slice(0, 500) ?? '',
          authors: (record?.fields.author ?? record?.fields.editor ?? '')
            .replace(/\s+/g, ' ')
            .slice(0, 500),
          year: record?.fields.year?.slice(0, 40) ?? '',
          doi: record?.fields.doi ? normalizeDoi(record.fields.doi).slice(0, 200) : '',
          path: record?.path ?? '',
          retracted:
            /^(?:true|yes|1)$/i.test(record?.fields.retracted ?? '') ||
            /\bretracted\b/i.test(record?.fields.note ?? ''),
        };
      }),
    };
  }
  private labelDefinition(
    files: BuildInput['files'],
    key: string,
  ): { path: string; line: number; title: string; kind: string } | null {
    for (const file of files) {
      if (file.text === null) continue;
      const match = new RegExp(`\\\\label\\s*\\{\\s*${escape(key)}\\s*\\}`).exec(file.text);
      if (!match) continue;
      const before = file.text.slice(0, match.index);
      const section = [
        ...before.matchAll(
          /\\(section|subsection|figure|table|equation)\*?(?:\[[^\]]*\])?\s*\{([^{}]*)\}/g,
        ),
      ].at(-1);
      return {
        path: file.path,
        line: before.split('\n').length,
        title: section?.[2]?.trim().slice(0, 500) || `Label ${key}`,
        kind: section?.[1] ?? 'label',
      };
    }
    return null;
  }
  references(input: BuildInput): {
    records: ReferenceRecord[];
    summary: ManuscriptOverview['references'];
  } {
    const files: LintFile[] = input.files
      .filter((file) => file.text !== null)
      .map((file) => ({ path: file.path, text: file.text! }));
    const records = bibliographyRecords(files).map((record) => {
      const missing = requiredFields(record.type).filter((field) => !record.fields[field]?.trim());
      return {
        key: record.key.slice(0, 200),
        type: record.type.slice(0, 50),
        title: (record.fields.title ?? '').slice(0, 1000),
        authors: (record.fields.author ?? record.fields.editor ?? '')
          .replace(/\s+/g, ' ')
          .slice(0, 1000),
        year: (record.fields.year ?? '').slice(0, 20),
        doi:
          record.fields.doi && validDoi(record.fields.doi)
            ? normalizeDoi(record.fields.doi).slice(0, 200)
            : '',
        path: record.path,
        retracted: isRetractedRecord(record.fields),
        missingFields: missing,
      };
    });
    const summary = referenceSummary(files);
    return {
      records,
      summary: {
        entries: summary.entries,
        files: summary.files,
        withDoi: summary.withDoi,
        missingDoi: summary.missingDoi,
        duplicates: summary.duplicates,
        missingFields: summary.missingFields,
        retracted: summary.retracted,
      },
    };
  }
  overview(input: BuildInput): ManuscriptOverview {
    const files: LintFile[] = input.files
      .filter((file) => file.text !== null)
      .map((file) => ({ path: file.path, text: file.text! }));
    let words = 0;
    let characters = 0;
    let sentences = 0;
    let paragraphs = 0;
    let mathExpressions = 0;
    let readingMinutes = 0;
    let figures = 0;
    let tables = 0;
    let citations = 0;
    let labels = 0;
    const sections: SectionCount[] = [];
    for (const file of files) {
      if (!file.path.endsWith('.tex')) continue;
      const stats = proseStats(file.text);
      words += stats.words;
      characters += stats.characters;
      sentences += stats.sentences;
      paragraphs += stats.paragraphs;
      mathExpressions += stats.mathExpressions;
      readingMinutes += stats.readingMinutes;
      const prose = file.text.replace(/(?<!\\)%[^\n]*/g, (comment) => ' '.repeat(comment.length));
      figures += [...prose.matchAll(/\\begin\s*\{figure\*?\}/g)].length;
      tables += [...prose.matchAll(/\\begin\s*\{table\*?\}/g)].length;
      citations += [
        ...prose.matchAll(/\\[A-Za-z]*cite[A-Za-z]*\*?(?:\s*\[[^\]]*\]){0,2}\s*\{[^{}]+\}/g),
      ].length;
      labels += [...prose.matchAll(/\\label\s*\{[^{}]+\}/g)].length;
      for (const section of sectionCounts(file.text))
        sections.push({ ...section, path: file.path });
      if (sections.length > 2000) sections.length = 2000;
    }
    const references = this.references(input).summary;
    const lint = lintLatex(files, {
      engine: input.settings?.engine ?? 'pdflatex',
      accessibility: true,
    });
    return {
      kind: 'overview',
      files: input.files.length,
      texFiles: files.filter((file) => file.path.endsWith('.tex')).length,
      words,
      characters,
      sentences,
      paragraphs,
      readingMinutes,
      mathExpressions,
      figures,
      tables,
      citations,
      labels,
      sections,
      references,
      issueCounts: {
        errors: lint.filter((issue) => issue.severity === 'error').length,
        warnings: lint.filter((issue) => issue.severity === 'warning').length,
        info: lint.filter((issue) => issue.severity === 'info').length,
      },
    };
  }
  /** Reading ease is shown in the studio; expose it separately for tests. */
  readability(input: BuildInput): number[] {
    return input.files
      .filter((file) => file.text !== null && file.path.endsWith('.tex'))
      .map((file) => Math.round(readingEase(file.text!)));
  }
}

function escape(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Built-in formatter. It never reflows prose; it only normalizes indentation,
 * trailing whitespace and blank lines around structural commands.
 */
export function builtinFormat(source: string): string {
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  const out: string[] = [];
  let depth = 0;
  let verbatim: string | null = null;
  for (const original of lines) {
    const trimmed = original.replace(/[ \t]+$/, '');
    const stripped = trimmed.trim();
    if (verbatim) {
      out.push(trimmed);
      if (new RegExp(`\\\\end\\s*\\{${escape(verbatim)}\\}`).test(stripped)) verbatim = null;
      continue;
    }
    const begin = /^\\begin\s*\{([^{}]+)\}/.exec(stripped);
    const end = /^\\end\s*\{([^{}]+)\}/.exec(stripped);
    if (begin) {
      if (isVerbatim(begin[1]!)) verbatim = begin[1]!;
      out.push('  '.repeat(depth) + stripped);
      depth = Math.max(0, depth + 1);
      continue;
    }
    if (end) {
      depth = Math.max(0, depth - 1);
      out.push('  '.repeat(depth) + stripped);
      continue;
    }
    if (/^\\(?:part|chapter|(?:sub)*section|paragraph|subparagraph)\b/.test(stripped)) {
      if (out.length && out[out.length - 1]!.trim() && !/^(?:\\end|\\begin)/.test(stripped))
        out.push('');
      out.push('  '.repeat(depth) + stripped);
      continue;
    }
    if (!stripped) {
      if (out.length && out[out.length - 1]!.trim()) out.push('');
      continue;
    }
    out.push('  '.repeat(depth) + stripped);
  }
  while (out.length && !out[out.length - 1]!.trim()) out.pop();
  return out.join('\n') + '\n';
}

function isVerbatim(environment: string): boolean {
  return /^(?:verbatim|lstlisting|minted|comment|Verbatim|BVerbatim|alltt)$/.test(environment);
}
