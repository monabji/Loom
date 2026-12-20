import { posix } from 'node:path';
import { isRetractedRecord, requiredFields } from './referencesQuality';

export type LintFile = { path: string; text: string };
export type LintSeverity = 'error' | 'warning' | 'info';
export type LintIssue = {
  path: string;
  line: number;
  column: number;
  length: number;
  severity: LintSeverity;
  rule: string;
  message: string;
  suggestion?: string;
};

export type LintOptions = {
  engine?: 'pdflatex' | 'xelatex' | 'lualatex';
  root?: string | null;
  accessibility?: boolean;
};

const TEXT_COMMANDS =
  /^(?:part|chapter|(?:sub)*section|paragraph|subparagraph|caption|title|author|date|thanks|textbf|textit|textsl|textsc|texttt|textsf|textrm|emph|underline|footnote|item|keywords?|abstract|affil|affiliation|email|orcid)\b/;
const REFERENCE_COMMANDS =
  /\\(?:ref|eqref|pageref|autoref|cref|Cref|nameref|vref|cpageref|Cpageref)\s*\{([^{}]+)\}/g;
const LABEL_COMMANDS = /\\label\s*\{([^{}]+)\}/g;
const CITATION_COMMANDS =
  /\\(?:[A-Za-z]*cite[A-Za-z]*|nocite)\*?(?:\s*\[[^\]]*\]){0,2}\s*\{([^{}]+)\}/g;
const CITATION_KEYS_SKIP = new Set(['*']);

const MATH_ENVIRONMENTS = new Set([
  'equation',
  'equation*',
  'align',
  'align*',
  'gather',
  'gather*',
  'multline',
  'multline*',
  'displaymath',
  'eqnarray',
  'eqnarray*',
  'flalign',
  'flalign*',
  'alignat',
  'alignat*',
]);

function position(text: string, offset: number): { line: number; column: number } {
  let line = 1;
  let lineStart = 0;
  for (let i = 0; i < offset && i < text.length; i++)
    if (text.charCodeAt(i) === 10) {
      line++;
      lineStart = i + 1;
    }
  return { line, column: Math.max(0, offset - lineStart) };
}

function issue(
  path: string,
  text: string,
  offset: number,
  length: number,
  rule: string,
  message: string,
  severity: LintSeverity = 'warning',
  suggestion?: string,
): LintIssue {
  const at = position(text, offset);
  return {
    path,
    line: at.line,
    column: at.column,
    length: Math.max(1, length),
    severity,
    rule,
    message,
    ...(suggestion ? { suggestion } : {}),
  };
}

function withoutComments(text: string): string {
  const chars = text.split('');
  for (let i = 0; i < chars.length; i++) {
    if (chars[i] !== '%') continue;
    let backslashes = 0;
    for (let j = i - 1; j >= 0 && text[j] === '\\'; j--) backslashes++;
    if (backslashes % 2 === 1) continue;
    let end = text.indexOf('\n', i);
    if (end < 0) end = text.length;
    for (let j = i; j < end; j++) chars[j] = ' ';
    i = end;
  }
  const stripped = chars.join('');
  return stripped.replace(
    /\\begin\{(verbatim\*?|Verbatim|lstlisting|minted|comment)\}[\s\S]*?\\end\{\1\}/g,
    (block) => ' '.repeat(block.length),
  );
}

export function citationCount(files: LintFile[]): number {
  let count = 0;
  for (const file of files) {
    if (/\.(tex|sty|cls)$/i.test(file.path) && file.text.includes('cite'))
      count += withoutComments(file.text).match(CITATION_COMMANDS)?.length ?? 0;
  }
  return count;
}

function isEscaped(text: string, index: number): boolean {
  let count = 0;
  for (let i = index - 1; i >= 0 && text[i] === '\\'; i--) count++;
  return count % 2 === 1;
}

function braceBalance(text: string, path: string): LintIssue[] {
  const issues: LintIssue[] = [];
  const masked = withoutComments(text);
  let depth = 0;
  let firstOpen = -1;
  for (let i = 0; i < masked.length; i++) {
    if (masked[i] === '\\') {
      i++;
      continue;
    }
    if (masked[i] === '{') {
      if (depth === 0) firstOpen = i;
      depth++;
    } else if (masked[i] === '}') {
      depth--;
      if (depth < 0) {
        issues.push(
          issue(
            path,
            text,
            i,
            1,
            'unbalanced-brace',
            'This closing brace has no matching opening brace.',
            'error',
          ),
        );
        depth = 0;
      }
    }
  }
  if (depth > 0 && firstOpen >= 0)
    issues.push(
      issue(
        path,
        text,
        firstOpen,
        1,
        'unbalanced-brace',
        `This opening brace is never closed (${depth} unmatched).`,
        'error',
      ),
    );
  return issues;
}

function environmentBalance(text: string, path: string): LintIssue[] {
  const issues: LintIssue[] = [];
  const masked = withoutComments(text);
  const stack: Array<{ name: string; offset: number }> = [];
  const pattern = /\\(begin|end)\s*\{\s*([^{}]+?)\s*\}/g;
  for (const match of masked.matchAll(pattern)) {
    const env = match[2]!.trim();
    const offset = match.index ?? 0;
    if (match[1] === 'begin') {
      stack.push({ name: env, offset });
      continue;
    }
    if (!stack.length) {
      issues.push(
        issue(
          path,
          text,
          offset,
          match[0].length,
          'unmatched-environment',
          `\\end{${env}} closes an environment that was not opened here.`,
          'error',
        ),
      );
      continue;
    }
    const open = stack.pop()!;
    if (open.name !== env)
      issues.push(
        issue(
          path,
          text,
          offset,
          match[0].length,
          'mismatched-environment',
          `Expected \\end{${open.name}} before \\end{${env}}.`,
          'error',
        ),
      );
  }
  for (const open of stack)
    issues.push(
      issue(
        path,
        text,
        open.offset,
        1,
        'unclosed-environment',
        `\\begin{${open.name}} is never closed.`,
        'error',
      ),
    );
  return issues;
}

function mathDelimiters(text: string, path: string): LintIssue[] {
  const issues: LintIssue[] = [];
  const masked = withoutComments(text);
  let dollar = 0;
  let display = 0;
  let firstDollar = -1;
  let firstDisplay = -1;
  for (let i = 0; i < masked.length; i++) {
    if (isEscaped(masked, i)) continue;
    if (masked.startsWith('$$', i)) {
      if (display === 0) firstDisplay = i;
      display = display === 0 ? 1 : 0;
      i++;
      continue;
    }
    if (masked[i] === '$') {
      if (dollar === 0) firstDollar = i;
      dollar = dollar === 0 ? 1 : 0;
    }
  }
  if (dollar)
    issues.push(
      issue(
        path,
        text,
        firstDollar,
        1,
        'unclosed-math',
        'This $ is not closed. Check the inline math.',
        'error',
      ),
    );
  if (display)
    issues.push(
      issue(
        path,
        text,
        firstDisplay,
        2,
        'unclosed-display-math',
        'This $$ is not closed. Use \\[ … \\] or a display environment.',
        'error',
      ),
    );
  return issues;
}

function bibEntries(file: LintFile): Array<{
  type: string;
  key: string;
  offset: number;
  fields: Map<string, string>;
  raw: string;
}> {
  const entries: Array<{
    type: string;
    key: string;
    offset: number;
    fields: Map<string, string>;
    raw: string;
  }> = [];
  const text = file.text;
  let cursor = 0;
  while (cursor < text.length) {
    const at = text.indexOf('@', cursor);
    if (at < 0) break;
    cursor = at + 1;
    const typeMatch = /^([A-Za-z]+)/.exec(text.slice(cursor));
    if (!typeMatch) continue;
    const type = typeMatch[1]!.toLowerCase();
    cursor += typeMatch[0].length;
    while (cursor < text.length && /\s/.test(text[cursor]!)) cursor++;
    const open = text[cursor];
    if (open !== '{' && open !== '(') continue;
    const close = open === '{' ? '}' : ')';
    const entryStart = cursor;
    cursor++;
    while (cursor < text.length && /\s/.test(text[cursor]!)) cursor++;
    const keyStart = cursor;
    while (cursor < text.length && !/[,}\s]/.test(text[cursor]!)) cursor++;
    const key = text.slice(keyStart, cursor);
    while (cursor < text.length && /\s/.test(text[cursor]!)) cursor++;
    if (!key || text[cursor] !== ',') continue;
    cursor++;
    const bodyStart = cursor;
    let depth = 1;
    let end = text.length;
    for (; cursor < text.length; cursor++) {
      const char = text[cursor]!;
      if (char === '\\') {
        cursor++;
        continue;
      }
      if (char === open) depth++;
      else if (char === close) {
        depth--;
        if (depth === 0) {
          end = cursor;
          break;
        }
      }
    }
    const raw = text.slice(entryStart, Math.min(text.length, end + 1));
    const fields = parseBibFields(text.slice(bodyStart, end));
    if (!['string', 'preamble', 'comment'].includes(type))
      entries.push({ type, key, offset: at, fields, raw });
    cursor = Math.max(cursor + 1, at + 1);
  }
  return entries;
}

/** Parse fields at the top level of a BibTeX entry body, including one-line entries. */
function parseBibFields(body: string): Map<string, string> {
  const fields = new Map<string, string>();
  let index = 0;
  while (index < body.length) {
    while (index < body.length && /[\s,]/.test(body[index]!)) index++;
    const name = /^([A-Za-z][A-Za-z0-9_-]*)\s*=\s*/.exec(body.slice(index));
    if (!name) break;
    const field = name[1]!.toLowerCase();
    index += name[0].length;
    while (index < body.length && /\s/.test(body[index]!)) index++;
    let value = '';
    if (body[index] === '{') {
      let depth = 0;
      const start = index;
      for (; index < body.length; index++) {
        const char = body[index]!;
        if (char === '\\') {
          index++;
          continue;
        }
        if (char === '{') depth++;
        else if (char === '}') {
          depth--;
          if (depth === 0) {
            index++;
            break;
          }
        }
      }
      value = body.slice(start + 1, Math.max(start + 1, index - 1));
    } else if (body[index] === '"') {
      const start = ++index;
      for (; index < body.length; index++) {
        if (body[index] === '\\') {
          index++;
          continue;
        }
        if (body[index] === '"') break;
      }
      value = body.slice(start, index);
      index++;
    } else {
      const start = index;
      while (index < body.length && body[index] !== ',' && body[index] !== '\n') index++;
      value = body.slice(start, index);
    }
    fields.set(field, value.trim());
    while (index < body.length && body[index] !== ',') index++;
    if (body[index] === ',') index++;
  }
  return fields;
}
export type BibliographyRecord = {
  path: string;
  type: string;
  key: string;
  offset: number;
  fields: Record<string, string>;
  raw: string;
};

/** Parse every BibTeX entry once for lint, lookup and hover previews. */
export function bibliographyRecords(files: LintFile[]): BibliographyRecord[] {
  const records: BibliographyRecord[] = [];
  for (const file of files) {
    if (!/\.bib$/i.test(file.path)) continue;
    for (const entry of bibEntries(file)) {
      records.push({
        path: file.path,
        type: entry.type,
        key: entry.key,
        offset: entry.offset,
        fields: Object.fromEntries(entry.fields),
        raw: entry.raw,
      });
    }
  }
  return records;
}

function bibliographyLint(files: LintFile[], issues: LintIssue[]): BibliographyRecord[] {
  const records = bibliographyRecords(files);
  const seen = new Map<string, BibliographyRecord>();
  for (const record of records) {
    const file = files.find((entry) => entry.path === record.path)!;
    const prior = seen.get(record.key);
    if (prior) {
      issues.push(
        issue(
          record.path,
          file.text,
          record.offset,
          record.key.length + 2,
          'duplicate-bib-key',
          `Citation key “${record.key}” is already defined in ${prior.path}.`,
          'error',
        ),
      );
    } else seen.set(record.key, record);
    const required = requiredFields(record.type);
    for (const field of required) {
      const value = record.fields[field];
      if (!value || /^\s*$/.test(value))
        issues.push(
          issue(
            record.path,
            file.text,
            record.offset,
            record.key.length + 2,
            'missing-bib-field',
            `${record.type} entry “${record.key}” is missing ${field}.`,
            'warning',
          ),
        );
    }
    const doi = record.fields.doi?.trim();
    if (doi && !/^10\.\d{4,9}\/\S+$/i.test(doi.replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '')))
      issues.push(
        issue(
          record.path,
          file.text,
          record.offset,
          record.key.length + 2,
          'invalid-doi',
          `The DOI for “${record.key}” does not look like a DOI (10.<registrant>/<suffix>).`,
          'warning',
        ),
      );
    if (isRetractedRecord(record.fields))
      issues.push(
        issue(
          record.path,
          file.text,
          record.offset,
          record.key.length + 2,
          'retracted-reference',
          `“${record.key}” is marked as retracted. Verify before citing it.`,
          'error',
        ),
      );
  }
  return records;
}

/** One source graphic that needs an accessible alternative. */
export type FigureAlternative = {
  path: string;
  line: number;
  offset: number;
  length: number;
  kind: 'includegraphics' | 'tikzpicture';
  source: string;
  alt: string | null;
};

function groupedValue(
  text: string,
  open: number,
  delimiter: '{' | '[' = '{',
): { value: string; end: number } | null {
  if (text[open] !== delimiter) return null;
  const close = delimiter === '{' ? '}' : ']';
  let braces = 0;
  for (let i = open + 1; i < text.length; i++) {
    const char = text[i];
    if (char === '\\') i++;
    else if (char === close && braces === 0) return { value: text.slice(open + 1, i), end: i + 1 };
    else if (char === '{') braces++;
    else if (char === '}') braces--;
  }
  return null;
}

function nextArgument(text: string, offset: number): number {
  while (/\s/.test(text[offset] ?? '')) offset++;
  return offset;
}

function sourceKeys(list: string): Map<string, string> {
  const keys = new Map<string, string>();
  function add(entry: string) {
    const equals = entry.indexOf('=');
    const key = (equals < 0 ? entry : entry.slice(0, equals)).trim();
    const value = equals < 0 ? '' : entry.slice(equals + 1).trim();
    keys.set(key, groupedValue(value, 0)?.value ?? value);
  }

  const separators = /\\.|[{},]/gs;
  let start = 0;
  let depth = 0;
  for (const match of list.matchAll(separators)) {
    if (match[0] === '{') depth++;
    else if (match[0] === '}') depth--;
    else if (match[0] === ',' && depth === 0) {
      add(list.slice(start, match.index));
      start = match.index + 1;
    }
  }
  add(list.slice(start));
  return keys;
}

function cleanAlt(value: string | undefined): string | null {
  return value?.replace(/\s+/g, ' ').trim() || null;
}

function tikzCommandEnd(text: string, start: number): number | undefined {
  const options = groupedValue(text, start, '[');
  const body = nextArgument(text, options?.end ?? start);
  if (text[body] === '{') return groupedValue(text, body)?.end;

  // In the unbraced shorthand, TikZ reads one path through its semicolon.
  const tokens = /\\[a-zA-Z@]+|\\.|[{};]/gs;
  tokens.lastIndex = body;
  for (let token = tokens.exec(text); token; token = tokens.exec(text)) {
    if (token[0] === ';') return tokens.lastIndex;
    if (/^(?:\}|\\(?:begin|end|tikz|includegraphics|tagmcend|tagstructend))$/.test(token[0])) break;
    if (token[0] === '{') {
      const group = groupedValue(text, token.index);
      if (!group) break;
      tokens.lastIndex = group.end;
    }
  }
  return undefined;
}

/** Find literal graphics and source-level alternatives without compiling TeX. */
export function figureAlternatives(files: LintFile[]): FigureAlternative[] {
  type Tag = { kind: string | undefined; end?: number };
  type Structure = Tag & { alt: string | null; used: boolean };
  type Content = Tag & { structure: Structure | undefined };
  type Graphic = {
    figure: FigureAlternative;
    end: number;
    structure: Structure | undefined;
    content: Content | undefined;
  };

  const figures: FigureAlternative[] = [];
  for (const file of files) {
    if (!/\.(tex|sty|cls)$/i.test(file.path)) continue;
    const text = withoutComments(file.text);
    const commands = /\\(?:[a-zA-Z@]+|[^\n])/g;
    const graphics: Graphic[] = [];
    const structures: Structure[] = [];
    const contents: Content[] = [];
    let description: { alt: string | null; offset: number } | undefined;
    let pictureDepth = 0;
    let picture: Graphic | undefined;

    for (let match = commands.exec(text); match; match = commands.exec(text)) {
      const command = match[0];
      const offset = match.index;
      const commandEnd = commands.lastIndex;
      const start = nextArgument(text, commandEnd);
      const structure = structures.at(-1);
      const content = contents.at(-1);
      const record = (
        kind: FigureAlternative['kind'],
        end: number,
        source: string,
        alt: string | null,
        length = end - offset,
      ): Graphic => {
        description = undefined;
        const graphic = {
          figure: {
            path: file.path,
            line: position(file.text, offset).line,
            offset,
            length,
            kind,
            source,
            alt,
          },
          end,
          structure,
          content,
        };
        graphics.push(graphic);
        return graphic;
      };

      switch (command) {
        case '\\verb': {
          const delimiter = text[commandEnd] === '*' ? commandEnd + 1 : commandEnd;
          const end = text.indexOf(text[delimiter] ?? '', delimiter + 1);
          if (end >= 0 && !text.slice(delimiter, end).includes('\n')) commands.lastIndex = end + 1;
          break;
        }
        case '\\begin':
        case '\\end': {
          const environment = groupedValue(text, start);
          if (!environment) break;
          commands.lastIndex = environment.end;
          const name = environment.value.trim();
          if (name === 'figure' || name === 'figure*') description = undefined;
          if (name !== 'tikzpicture') break;
          const options = groupedValue(text, nextArgument(text, environment.end), '[');
          const end = options?.end ?? environment.end;
          commands.lastIndex = end;
          if (command === '\\begin') {
            if (pictureDepth++ === 0) {
              picture = record('tikzpicture', Infinity, name, null, end - offset);
            }
          } else if (pictureDepth > 0 && --pictureDepth === 0 && picture) {
            picture.end = end;
          }
          break;
        }
        case '\\tikz': {
          const end = tikzCommandEnd(text, start);
          if (end === undefined) break;
          commands.lastIndex = end;
          if (pictureDepth === 0)
            record('tikzpicture', end, 'tikzpicture', null, commandEnd - offset);
          break;
        }
        case '\\includegraphics': {
          const optionStart = text[start] === '*' ? nextArgument(text, start + 1) : start;
          const options = groupedValue(text, optionStart, '[');
          const argument = groupedValue(text, nextArgument(text, options?.end ?? optionStart));
          if (!argument) break;
          commands.lastIndex = argument.end;
          if (pictureDepth > 0) break;
          const ownDescription = description;
          description = undefined;
          const source = argument.value.trim();
          if (!source || /[\\$#]/.test(source)) break;
          const keys = sourceKeys(options?.value ?? '');
          if (keys.has('artifact') && keys.get('artifact') !== 'false') break;
          const fallback =
            ownDescription && offset - ownDescription.offset <= 800 ? ownDescription.alt : null;
          record(
            'includegraphics',
            argument.end,
            source,
            cleanAlt(keys.get('alt') ?? keys.get('alttext')) ?? fallback,
          );
          break;
        }
        case '\\tagstructbegin':
        case '\\tagmcbegin': {
          const argument = groupedValue(text, start);
          if (!argument) break;
          commands.lastIndex = argument.end;
          const keys = sourceKeys(argument.value);
          const kind = keys.get('tag')?.trim();
          if (command === '\\tagstructbegin') {
            structures.push({
              kind,
              alt: cleanAlt(keys.get('alt') ?? keys.get('alttext')),
              used: false,
            });
          } else {
            const artifact = keys.has('artifact') && keys.get('artifact') !== 'false';
            contents.push({ kind: artifact ? 'artifact' : kind, structure });
          }
          break;
        }
        case '\\tagstructend':
          if (structure) {
            structure.end = offset;
            structures.pop();
          }
          break;
        case '\\tagmcend':
          if (content) {
            content.end = offset;
            contents.pop();
          }
          break;
        case '\\Description':
        case '\\alttext': {
          const argument = groupedValue(text, start);
          if (!argument) break;
          commands.lastIndex = argument.end;
          if (pictureDepth === 0) description = { alt: cleanAlt(argument.value), offset };
          break;
        }
      }
    }

    for (const { figure, end, structure, content } of graphics) {
      if (content?.end !== undefined && content.end >= end) {
        if (content.kind === 'artifact') continue;
        if (
          content.kind === 'Figure' &&
          content.structure === structure &&
          structure?.kind === 'Figure' &&
          structure.end !== undefined &&
          structure.end > content.end &&
          !structure.used
        ) {
          figure.alt ??= structure.alt;
          structure.used = true;
        }
      }
      figures.push(figure);
    }
  }
  return figures;
}

/** Lint every supported LaTeX and BibTeX file without running external tools. */
export function lintLatex(files: LintFile[], options: LintOptions = {}): LintIssue[] {
  const issues: LintIssue[] = [];
  const labels = new Map<string, Array<{ path: string; offset: number; text: string }>>();
  const references: Array<{ path: string; key: string; offset: number; text: string }> = [];
  const citations: Array<{ path: string; key: string; offset: number; text: string }> = [];
  const bibFiles = files.filter((file) => /\.bib$/i.test(file.path));
  const bibRecords = bibliographyLint(files, issues);
  const bibKeys = new Set(bibRecords.map((record) => record.key));
  const texFiles = files.filter((file) => /\.tex$/i.test(file.path));
  const projectPaths = new Set(files.map((file) => file.path));
  const rootDirectory = options.root ? posix.dirname(options.root) : '';
  let documentOpened = 0;
  for (const file of texFiles) {
    const text = file.text;
    const masked = withoutComments(text);
    issues.push(...braceBalance(text, file.path));
    issues.push(...environmentBalance(text, file.path));
    issues.push(...mathDelimiters(text, file.path));
    for (const open of masked.matchAll(/\\begin\s*\{\s*document\s*\}/g)) documentOpened++;
    for (const label of masked.matchAll(LABEL_COMMANDS)) {
      const key = label[1]!.trim();
      if (!key) continue;
      if (!labels.has(key)) labels.set(key, []);
      labels.get(key)!.push({
        path: file.path,
        offset: label.index ?? 0,
        text,
      });
    }
    for (const reference of masked.matchAll(REFERENCE_COMMANDS))
      for (const key of reference[1]!.split(',').map((value) => value.trim()))
        if (key) references.push({ path: file.path, key, offset: reference.index ?? 0, text });
    for (const citation of masked.matchAll(CITATION_COMMANDS))
      for (const key of citation[1]!.split(',').map((value) => value.trim())) {
        if (!key || CITATION_KEYS_SKIP.has(key)) continue;
        citations.push({ path: file.path, key, offset: citation.index ?? 0, text });
      }
    for (const graphic of masked.matchAll(/\\includegraphics(?:\[[^\]]*\])?\s*\{([^{}]+)\}/g)) {
      const raw = graphic[1]!.trim();
      if (/[\\$#]/.test(raw)) continue;
      const bases = [
        posix.normalize(raw),
        posix.normalize(posix.join(rootDirectory, raw)),
        posix.normalize(posix.join(posix.dirname(file.path), raw)),
      ];
      const candidates = [...new Set(bases)].flatMap((base) =>
        /\.[A-Za-z0-9]+$/.test(base)
          ? [base]
          : ['.pdf', '.png', '.jpg', '.jpeg', '.eps', '.svg'].map(
              (extension) => `${base}${extension}`,
            ),
      );
      if (!candidates.some((candidate) => projectPaths.has(candidate)))
        issues.push(
          issue(
            file.path,
            text,
            graphic.index ?? 0,
            graphic[0].length,
            'missing-figure',
            `Figure “${raw}” is not in the project. Add it or correct the path.`,
            'warning',
          ),
        );
    }
    if (options.accessibility) {
      for (const figure of figureAlternatives([{ path: file.path, text }])) {
        if (figure.alt) continue;
        issues.push(
          figure.kind === 'tikzpicture'
            ? issue(
                file.path,
                text,
                figure.offset,
                figure.length,
                'missing-alt-text',
                'Inline TikZ diagram has no recognized alt text in the source. ' +
                  'Put the diagram inside \\tagstructbegin{tag=Figure,alt={…}} and ' +
                  '\\tagmcbegin{tag=Figure}, followed by \\tagmcend and \\tagstructend. ' +
                  'Mark purely decorative diagrams as artifacts.',
                'warning',
              )
            : issue(
                file.path,
                text,
                figure.offset,
                figure.length,
                'missing-alt-text',
                `Figure “${figure.source}” has no alt text. Add alt={…} or a \\Description before it.`,
                'warning',
              ),
        );
      }
    }
    for (const include of masked.matchAll(/\\(?:input|include)\s*\{([^{}]+)\}/g)) {
      const raw = include[1]!.trim();
      if (/[\\$#]/.test(raw)) continue;
      const bases = [
        posix.normalize(raw),
        posix.normalize(posix.join(rootDirectory, raw)),
        posix.normalize(posix.join(posix.dirname(file.path), raw)),
      ];
      if (!bases.some((base) => projectPaths.has(base) || projectPaths.has(`${base}.tex`)))
        issues.push(
          issue(
            file.path,
            text,
            include.index ?? 0,
            include[0].length,
            'missing-input',
            `Included source “${raw}” is not in the project.`,
            'error',
          ),
        );
    }
    for (const bibliographies of masked.matchAll(/\\bibliography\s*\{([^{}]+)\}/g)) {
      for (const item of bibliographies[1]!.split(',').map((value) => value.trim())) {
        if (!item) continue;
        const path = item.toLowerCase().endsWith('.bib') ? item : `${item}.bib`;
        const candidates = [
          posix.normalize(path),
          posix.normalize(posix.join(rootDirectory, path)),
          posix.normalize(posix.join(posix.dirname(file.path), path)),
        ];
        if (!candidates.some((candidate) => projectPaths.has(candidate)))
          issues.push(
            issue(
              file.path,
              text,
              bibliographies.index ?? 0,
              bibliographies[0].length,
              'missing-bibliography',
              `Bibliography “${path}” is not in the project.`,
              'error',
            ),
          );
      }
    }
    for (const bibliographies of masked.matchAll(
      /\\addbibresource(?:\[[^\]]*\])?\s*\{([^{}]+)\}/g,
    )) {
      const path = bibliographies[1]!.trim();
      const candidates = [
        posix.normalize(path),
        posix.normalize(posix.join(rootDirectory, path)),
        posix.normalize(posix.join(posix.dirname(file.path), path)),
      ];
      if (
        path &&
        !candidates.some((candidate) => projectPaths.has(candidate)) &&
        !/[\\$#]/.test(path)
      )
        issues.push(
          issue(
            file.path,
            text,
            bibliographies.index ?? 0,
            bibliographies[0].length,
            'missing-bibliography',
            `Bibliography “${path}” is not in the project.`,
            'error',
          ),
        );
    }
    // Common booktabs/longtable misuse and deprecated switches.
    for (const deprecated of masked.matchAll(/\\(bf|it|tt|sl|sc|rm)\b(?!\s*\{)/g))
      issues.push(
        issue(
          file.path,
          text,
          deprecated.index ?? 0,
          deprecated[0].length,
          'deprecated-command',
          `The switch \\${deprecated[1]} is deprecated. Use the matching text command or font declaration.`,
          'info',
        ),
      );
    if (options.engine === 'pdflatex') {
      for (const character of maskNonLatin(masked))
        issues.push(
          issue(
            file.path,
            text,
            character.offset,
            character.length,
            'unicode-pdflatex',
            `“${character.value}” is not guaranteed with pdfLaTeX. Use XeLaTeX/LuaLaTeX or a LaTeX escape.`,
            'warning',
          ),
        );
    }
  }
  if (texFiles.length && documentOpened === 0)
    issues.push({
      path:
        options.root && texFiles.some((file) => file.path === options.root)
          ? options.root
          : texFiles[0]!.path,
      line: 1,
      column: 0,
      length: 1,
      severity: 'error',
      rule: 'missing-document',
      message: 'No \\begin{document} was found. Check the main document.',
    });
  for (const [key, definitions] of labels)
    if (definitions.length > 1) {
      for (const duplicate of definitions.slice(1))
        issues.push(
          issue(
            duplicate.path,
            duplicate.text,
            duplicate.offset,
            key.length + 8,
            'duplicate-label',
            `Label “${key}” is defined ${definitions.length} times. References resolve to the first.`,
            'warning',
          ),
        );
    }
  const labelKeys = new Set(labels.keys());
  for (const reference of references)
    if (reference.key !== '*' && !labelKeys.has(reference.key))
      issues.push(
        issue(
          reference.path,
          reference.text,
          reference.offset,
          reference.key.length + 8,
          'undefined-reference',
          `Reference “${reference.key}” has no matching \\label.`,
          'error',
        ),
      );
  const citationKeys = new Set(citations.map((citation) => citation.key));
  for (const citation of citations)
    if (bibFiles.length && !bibKeys.has(citation.key))
      issues.push(
        issue(
          citation.path,
          citation.text,
          citation.offset,
          citation.key.length + 8,
          'missing-citation',
          `Citation “${citation.key}” is not in any project bibliography.`,
          'error',
        ),
      );
  if (citations.length && !bibFiles.length)
    issues.push({
      path: citations[0]!.path,
      line: position(citations[0]!.text, citations[0]!.offset).line,
      column: position(citations[0]!.text, citations[0]!.offset).column,
      length: 1,
      severity: 'warning',
      rule: 'missing-bibliography',
      message: 'The paper cites sources but no .bib file exists in the project.',
    });
  // Unused entries are informational, not errors. Only list the first handful.
  const unused = [...bibKeys].filter((key) => !citationKeys.has(key)).slice(0, 50);
  if (citations.length && unused.length) {
    const record = bibRecords.find((entry) => entry.key === unused[0]);
    if (record) {
      const file = files.find((entry) => entry.path === record.path)!;
      issues.push(
        issue(
          record.path,
          file.text,
          record.offset,
          record.key.length + 2,
          'unused-bib-entry',
          `${unused.length} bibliography ${unused.length === 1 ? 'entry is' : 'entries are'} not cited (first: “${unused[0]}”).`,
          'info',
        ),
      );
    }
  }
  return issues.sort(
    (a, b) =>
      a.path.localeCompare(b.path) ||
      a.line - b.line ||
      a.column - b.column ||
      a.rule.localeCompare(b.rule),
  );
}

function* maskNonLatin(text: string): Generator<{ offset: number; length: number; value: string }> {
  // pdfLaTeX handles ASCII and well-configured Latin-1 only. Emit one finding per
  // distinct character to keep the report readable.
  const seen = new Set<string>();
  for (let i = 0; i < text.length; i++) {
    const code = text.codePointAt(i)!;
    if (code < 128) continue;
    const value = String.fromCodePoint(code);
    if (seen.has(value)) {
      if (code > 0xffff) i++;
      continue;
    }
    seen.add(value);
    yield { offset: i, length: value.length, value };
    if (code > 0xffff) i++;
  }
}
