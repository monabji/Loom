import { posix } from 'node:path';

export type SourceFile = { path: string; text: string };
export type MagicComment = {
  path: string;
  line: number;
  key: 'root' | 'program' | 'bib' | 'options' | 'spellcheck' | 'encoding';
  value: string;
};
export type RecipeEngine = 'pdflatex' | 'xelatex' | 'lualatex';
export type Recipe = {
  root: string;
  engine: RecipeEngine;
  bibliography: 'auto' | 'bibtex' | 'biber' | 'none';
  options: string[];
  source: {
    root: string | null;
    program: string | null;
    bib: string | null;
    options: string | null;
  };
  magic: boolean;
  notes: string[];
};
export type ResolveInput = {
  root: string;
  files: SourceFile[];
  settings: {
    engine: RecipeEngine;
    bibliography: 'auto' | 'bibtex' | 'biber' | 'none';
    magic?: boolean;
  };
};

const DIRECTIVE =
  /^\s*%\s*!\s*(?:(TEX|BIB)\s+)?(root|program|TS-program|options|spellcheck|encoding)\s*=\s*(.+?)\s*$/i;
const COMMENT_WINDOW = 30;

function unquote(value: string): string {
  return value.trim().replace(/^['"]|['"]$/g, '');
}

/** Parse TeX magic comments from the first 30 lines of each source file. */
export function magicComments(files: SourceFile[]): MagicComment[] {
  const comments: MagicComment[] = [];
  for (const file of files) {
    if (!/\.(?:tex|bib|latex)$/i.test(file.path)) continue;
    const lines = file.text.split('\n').slice(0, COMMENT_WINDOW);
    for (let index = 0; index < lines.length; index++) {
      const match = DIRECTIVE.exec(lines[index]!);
      if (!match) continue;
      const scope = (match[1] ?? 'TEX').toUpperCase();
      const key = match[2]!.toLowerCase();
      const value = unquote(match[3]!);
      if (!value || value.length > 500) continue;
      const mapped =
        (key === 'ts-program' || key === 'program') && scope === 'BIB'
          ? 'bib'
          : key === 'ts-program'
            ? 'program'
            : (key as MagicComment['key']);
      comments.push({ path: file.path, line: index + 1, key: mapped, value });
    }
  }
  return comments;
}

export function normalizeEngine(value: string): RecipeEngine | null {
  const normalized = value.trim().toLowerCase();
  if (/(?:^|\s)(?:lualatex|latexmk\s+-lualatex|luatex)(?:\s|$)/.test(normalized)) return 'lualatex';
  if (/(?:^|\s)(?:xelatex|latexmk\s+-xelatex)(?:\s|$)/.test(normalized)) return 'xelatex';
  if (/(?:^|\s)(?:pdflatex|pdftex|latexmk\s+-pdf)(?:\s|$)/.test(normalized)) return 'pdflatex';
  return null;
}

function normalizedBibliography(value: string): 'bibtex' | 'biber' | 'none' | null {
  const normalized = value.trim().toLowerCase();
  if (/^(?:bibtex|bibtex8|bibtexu)$/.test(normalized)) return 'bibtex';
  if (/^(?:biber)$/.test(normalized)) return 'biber';
  if (/^(?:none|off|false|no)$/.test(normalized)) return 'none';
  return null;
}

function optionTokens(value: string): string[] {
  // Keep common TeX option pairs together: -interaction=nonstopmode, -shell-escape.
  const tokens: string[] = [];
  const pattern = /"([^"]*)"|'([^']*)'|(\S+)/g;
  for (const match of value.matchAll(pattern))
    tokens.push((match[1] ?? match[2] ?? match[3] ?? '').trim());
  return tokens.filter((token) => token && token.length <= 200).slice(0, 20);
}

/**
 * Resolve the effective build recipe. Magic comments are author intent and win
 * over stored settings unless the user explicitly turns magic comments off.
 */
export function resolveRecipe(input: ResolveInput): Recipe {
  const rootFile = input.files.find((file) => file.path === input.root);
  const comments = magicComments(input.files);
  const inRoot = comments.filter((comment) => comment.path === input.root);
  const pick = (key: MagicComment['key']) =>
    inRoot.find((comment) => comment.key === key)?.value ?? null;
  const notes: string[] = [];
  const magic = input.settings.magic !== false;

  let root = input.root;
  const magicRoot = magic ? pick('root') : null;
  if (magicRoot) {
    const candidate = posix.normalize(posix.join(posix.dirname(input.root), magicRoot));
    if (!candidate.startsWith('../') && input.files.some((file) => file.path === candidate)) {
      if (candidate !== input.root) notes.push(`Magic comment builds ${candidate}.`);
      root = candidate;
    } else {
      notes.push(`Magic root “${magicRoot}” does not resolve inside this project.`);
    }
  }
  const rootComments =
    root === input.root ? inRoot : comments.filter((comment) => comment.path === root);
  const rootPick = (key: MagicComment['key']) =>
    rootComments.find((comment) => comment.key === key)?.value ?? null;

  const program = magic ? rootPick('program') : null;
  const engine = (program ? normalizeEngine(program) : null) ?? input.settings.engine;
  if (program && normalizeEngine(program) === null)
    notes.push(`Unsupported magic program “${program}”; using ${input.settings.engine}.`);

  const bib = magic ? rootPick('bib') : null;
  const bibliography = (bib ? normalizedBibliography(bib) : null) ?? input.settings.bibliography;
  if (bib && normalizedBibliography(bib) === null)
    notes.push(`Unsupported magic bibliography “${bib}”; using stored settings.`);

  const options = magic ? optionTokens(rootPick('options') ?? '') : [];
  const unknownOptions = options.filter((option) =>
    /^-{0,2}(?:shell-escape|enable-write18|write18|jobname|output-directory|outdir|pdf|xelatex|lualatex|synctex|interaction|file-line-error|no-shell-escape|bibtex|gg?|g|d|recorder)\b/i.test(
      option,
    ),
  );
  if (unknownOptions.length)
    notes.push(
      `Ignored build option(s) ${unknownOptions.join(' ')}: Loom controls output, shell escape and job names.`,
    );
  const safeOptions = options.filter((option) => !unknownOptions.includes(option));

  // A root file that declares \documentclass elsewhere is a common half-configured
  // magic root. Surface it rather than failing with a vague TeX error.
  if (magicRoot && rootFile && root !== input.root) {
    const target = input.files.find((file) => file.path === root);
    if (target && !/\\documentclass\b/.test(target.text))
      notes.push(`The magic root ${root} has no \\documentclass. Check the directive.`);
  }
  return {
    root,
    engine,
    bibliography,
    options: safeOptions,
    source: {
      root: pick('root'),
      program: rootPick('program'),
      bib: rootPick('bib'),
      options: rootPick('options'),
    },
    magic: magic && !!(magicRoot || program || bib || options.length),
    notes,
  };
}

export function magicSummary(recipe: Recipe): string[] {
  const summary: string[] = [];
  if (recipe.source.root) summary.push(`% !TEX root = ${recipe.source.root}`);
  if (recipe.source.program) summary.push(`% !TEX program = ${recipe.source.program}`);
  if (recipe.source.bib) summary.push(`% !BIB program = ${recipe.source.bib}`);
  if (recipe.source.options) summary.push(`% !TEX options = ${recipe.source.options}`);
  return summary;
}

/** Follow literal TeX inputs from the resolved root, relative to latexmk's working directory. */
export function bibliographySource(root: string, files: SourceFile[]): string {
  const sources = new Map(files.map((file) => [file.path, file.text]));
  const pending = new Set([root]);
  const texts: string[] = [];
  for (const path of pending) {
    const source = sources.get(path);
    if (source === undefined) continue;
    // Consume control symbols in pairs so \\% starts a comment and \% does not.
    const text = source.replace(/\\[\\%]|%[^\r\n]*/g, (token) =>
      token.startsWith('%') ? '' : token,
    );
    texts.push(text);
    for (const match of text.matchAll(
      /\\\\|\\(?:input|include)\s*\{([^{}]+)\}|\\input\s+([^\s{}]+)/g,
    )) {
      const name = match[1] ?? match[2];
      if (!name) continue;
      const target = posix.normalize(unquote(name));
      pending.add(
        !posix.extname(target) && sources.has(target + '.tex') ? target + '.tex' : target,
      );
    }
  }
  return texts.join('\n');
}
