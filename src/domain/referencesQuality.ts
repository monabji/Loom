import { bibliographyRecords, type BibliographyRecord, type LintFile } from './latexLint';

export type ReferenceSummary = {
  entries: number;
  files: number;
  withDoi: number;
  missingDoi: number;
  duplicates: number;
  missingFields: number;
  retracted: number;
  years: Array<{ year: number; count: number }>;
};
export type ReferenceLookup = {
  source: 'crossref' | 'openalex' | 'doi.org';
  key: string;
  doi: string;
  title: string;
  authors: string;
  year: string;
  container: string;
  type: string;
  url: string;
  abstract: string;
  retracted: boolean;
  bibtex: string;
  issues: string[];
};
export type SkipWord = { word: string; count: number };

const REQUIRED: Record<string, string[]> = {
  article: ['author', 'title', 'journal', 'year'],
  book: ['title', 'publisher', 'year'],
  booklet: ['title'],
  inbook: ['author', 'title', 'chapter', 'publisher', 'year'],
  inproceedings: ['author', 'title', 'booktitle', 'year'],
  conference: ['author', 'title', 'booktitle', 'year'],
  incollection: ['author', 'title', 'booktitle', 'publisher', 'year'],
  manual: ['title'],
  mastersthesis: ['author', 'title', 'school', 'year'],
  phdthesis: ['author', 'title', 'school', 'year'],
  proceedings: ['title', 'year'],
  techreport: ['author', 'title', 'institution', 'year'],
  unpublished: ['author', 'title', 'note'],
  online: ['title', 'url'],
  misc: [],
};

/** Canonical required-field policy shared by lint, reference audit and submission. */
export function requiredFields(type: string): string[] {
  return REQUIRED[type.toLowerCase()] ?? [];
}

/** Canonical retraction policy for local bibliography metadata. */
export function isRetractedRecord(fields: Record<string, unknown>): boolean {
  const value = (key: string) =>
    typeof fields[key] === 'string' ? String(fields[key]).toLowerCase() : '';
  if (
    ['retracted', 'retraction', 'is-retracted', 'retract'].some((key) =>
      /^(?:true|yes|1)$/.test(value(key).trim()),
    )
  )
    return true;
  return /\bretracted\b|\bretraction\b/.test(`${value('note')} ${value('comment')}`);
}

export function normalizeDoi(value: string): string {
  return value
    .trim()
    .replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '')
    .replace(/^doi:\s*/i, '')
    .trim();
}

export function validDoi(value: string): boolean {
  return /^10\.\d{4,9}\/\S+$/i.test(normalizeDoi(value));
}

export function referenceSummary(files: LintFile[]): ReferenceSummary {
  const records = bibliographyRecords(files);
  const keys = new Map<string, number>();
  const dois = new Map<string, number>();
  let missingDoi = 0;
  let missingFields = 0;
  let retracted = 0;
  const years = new Map<number, number>();
  for (const record of records) {
    keys.set(record.key, (keys.get(record.key) ?? 0) + 1);
    const doi = record.fields.doi ? normalizeDoi(record.fields.doi) : '';
    if (doi) {
      dois.set(doi.toLowerCase(), (dois.get(doi.toLowerCase()) ?? 0) + 1);
      if (!validDoi(doi)) missingDoi++;
    } else missingDoi++;
    const required = requiredFields(record.type);
    for (const field of required) if (!record.fields[field]?.trim()) missingFields++;
    if (isRetractedRecord(record.fields)) retracted++;
    const year = Number.parseInt(record.fields.year ?? '', 10);
    if (Number.isFinite(year) && year > 1500 && year < 2200)
      years.set(year, (years.get(year) ?? 0) + 1);
  }
  return {
    entries: records.length,
    files: files.filter((file) => /\.bib$/i.test(file.path)).length,
    withDoi: [...dois.values()].reduce((a, b) => a + b, 0),
    missingDoi,
    duplicates:
      [...keys.values()].filter((count) => count > 1).length +
      [...dois.values()].filter((count) => count > 1).length,
    missingFields,
    retracted,
    years: [...years].sort((a, b) => a[0] - b[0]).map(([year, count]) => ({ year, count })),
  };
}

export function canonicalTitle(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function stableCitationKey(title: string, year: string, authors: string): string {
  const firstAuthor =
    authors
      .split(/,| and /)
      .map((part) => part.trim())
      .find(Boolean)
      ?.replace(/[^A-Za-z0-9]/g, '')
      .slice(0, 24) || 'work';
  const firstWord =
    canonicalTitle(title)
      .split(' ')
      .filter((word) => !['a', 'an', 'the', 'on', 'of', 'for', 'and', 'to'].includes(word))[0] ??
    'untitled';
  return `${firstAuthor}${year.replace(/\D/g, '').slice(-4)}${firstWord}`
    .replace(/[^A-Za-z0-9:_-]/g, '')
    .slice(0, 60);
}

export function parseCrossref(data: unknown): ReferenceLookup | null {
  if (!data || typeof data !== 'object') return null;
  const wrapper = (data as { message?: unknown }).message;
  const item =
    wrapper && typeof wrapper === 'object'
      ? (wrapper as Record<string, unknown>)
      : (data as Record<string, unknown>);
  if (!item || typeof item !== 'object') return null;
  const title = Array.isArray(item.title) ? String(item.title[0] ?? '') : String(item.title ?? '');
  if (!title) return null;
  const authors = Array.isArray(item.author)
    ? item.author
        .map((author) => {
          if (!author || typeof author !== 'object') return '';
          const value = author as Record<string, unknown>;
          return [value.given, value.family].filter(Boolean).join(' ');
        })
        .filter(Boolean)
        .join(', ')
    : '';
  const year = String(
    (item.issued as { 'date-parts'?: number[][] } | undefined)?.['date-parts']?.[0]?.[0] ?? '',
  );
  const container = Array.isArray(item['container-title'])
    ? String(item['container-title'][0] ?? '')
    : String(item['container-title'] ?? '');
  const doi = normalizeDoi(String(item.DOI ?? ''));
  const type = String(item.type ?? 'misc');
  const relation = item.relation as
    { 'is-retracted-by'?: unknown; 'is-corrected-by'?: unknown } | undefined;
  const updateTo = item['update-to'] as unknown;
  const related = relation?.['is-retracted-by'];
  const retracted =
    (Array.isArray(related) ? related.length > 0 : !!related) ||
    (Array.isArray(updateTo) &&
      updateTo.some(
        (entry) =>
          entry &&
          typeof entry === 'object' &&
          /retraction/i.test(String((entry as Record<string, unknown>).type ?? '')),
      ));
  const abstract = stripTags(String(item.abstract ?? ''));
  const bibtex = buildBibtex({
    type,
    key: stableCitationKey(title, year, authors),
    title,
    authors,
    year,
    container,
    doi,
    url: doi ? `https://doi.org/${doi}` : '',
  });
  return {
    source: 'crossref',
    key: stableCitationKey(title, year, authors),
    doi,
    title,
    authors,
    year,
    container,
    type,
    url: doi ? `https://doi.org/${doi}` : String(item.URL ?? ''),
    abstract,
    retracted,
    bibtex,
    issues: [
      'Metadata comes from Crossref. Crossref cannot prove that the source supports a claim.',
      ...(retracted ? ['Crossref marks this work as retracted or corrected.'] : []),
    ],
  };
}

export function parseOpenAlex(data: unknown): ReferenceLookup | null {
  if (!data || typeof data !== 'object') return null;
  const item = data as Record<string, unknown>;
  const title = String(item.title ?? item.display_name ?? '');
  if (!title) return null;
  const authors = Array.isArray(item.authorships)
    ? item.authorships
        .map((authorship) => {
          if (!authorship || typeof authorship !== 'object') return '';
          const author = (authorship as { author?: { display_name?: string } }).author;
          return author?.display_name ?? '';
        })
        .filter(Boolean)
        .join(', ')
    : '';
  const year = String(item.publication_year ?? '');
  const doi = normalizeDoi(String(item.doi ?? ''));
  const container = String(
    (item.primary_location as { source?: { display_name?: string } } | undefined)?.source
      ?.display_name ?? '',
  );
  const abstract = invertAbstract(item.abstract_inverted_index);
  const retracted = item.is_retracted === true;
  const bibtex = buildBibtex({
    type: String(item.type ?? 'misc'),
    key: stableCitationKey(title, year, authors),
    title,
    authors,
    year,
    container,
    doi,
    url: doi ? `https://doi.org/${doi}` : String(item.id ?? ''),
  });
  return {
    source: 'openalex',
    key: stableCitationKey(title, year, authors),
    doi,
    title,
    authors,
    year,
    container,
    type: String(item.type ?? 'misc'),
    url: doi ? `https://doi.org/${doi}` : String(item.id ?? ''),
    abstract,
    retracted,
    bibtex,
    issues: [
      'Metadata comes from OpenAlex. Abstract text is reconstructed and may be incomplete.',
      ...(retracted ? ['OpenAlex marks this work as retracted.'] : []),
    ],
  };
}

function invertAbstract(value: unknown): string {
  if (!value || typeof value !== 'object') return '';
  const words: Array<[number, string]> = [];
  for (const [word, positions] of Object.entries(value as Record<string, unknown>)) {
    if (!Array.isArray(positions)) continue;
    for (const position of positions)
      if (Number.isInteger(position) && (position as number) < 20_000)
        words.push([position as number, word]);
  }
  return words
    .sort((a, b) => a[0] - b[0])
    .map(([, word]) => word)
    .join(' ')
    .slice(0, 20_000);
}

function stripTags(value: string): string {
  return value
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 20_000);
}

export function buildBibtex(input: {
  type: string;
  key: string;
  title: string;
  authors: string;
  year: string;
  container: string;
  doi: string;
  url: string;
}): string {
  const type = bibType(input.type);
  const fields: Array<[string, string]> = [];
  if (input.authors)
    fields.push([
      'author',
      input.authors.includes(' and ')
        ? input.authors
        : input.authors
            .split(',')
            .map((author) => author.trim())
            .filter(Boolean)
            .join(' and '),
    ]);
  fields.push(['title', input.title]);
  if (type === 'article' && input.container) fields.push(['journal', input.container]);
  else if (input.container) fields.push(['booktitle', input.container]);
  if (input.year) fields.push(['year', input.year]);
  if (input.doi) fields.push(['doi', input.doi]);
  if (input.url) fields.push(['url', input.url]);
  const body = fields.map(([name, value]) => `  ${name} = {${escapeBib(value)}}`).join(',\n');
  return `@${type}{${input.key},\n${body}\n}\n`;
}

function bibType(type: string): string {
  const normalized = type.toLowerCase();
  if (/journal|article|review/.test(normalized)) return 'article';
  if (/proceedings|conference|paper/.test(normalized)) return 'inproceedings';
  if (/book|monograph/.test(normalized)) return 'book';
  if (/thesis|dissertation/.test(normalized)) return 'phdthesis';
  if (/report/.test(normalized)) return 'techreport';
  return 'misc';
}

function escapeBib(value: string): string {
  return value
    .replace(/[{}]/g, '')
    .replace(/(?<!\\)([&%#_])/g, '\\$1')
    .replace(/\s+/g, ' ')
    .trim();
}

export function detectIdentifier(query: string): {
  kind: 'doi' | 'arxiv' | 'url' | 'title';
  value: string;
} {
  const trimmed = query.trim();
  const doi = normalizeDoi(trimmed);
  if (validDoi(doi)) return { kind: 'doi', value: doi };
  const arxiv =
    /(?:arxiv\.org\/(?:abs|pdf)\/)(\d{4}\.\d{4,5})(?:v\d+)?/i.exec(trimmed)?.[1] ??
    /^(?:arxiv:)?(\d{4}\.\d{4,5})(?:v\d+)?$/i.exec(trimmed)?.[1];
  if (arxiv) return { kind: 'arxiv', value: arxiv };
  if (/^https?:\/\//i.test(trimmed)) return { kind: 'url', value: trimmed };
  return { kind: 'title', value: trimmed };
}

export function duplicateDois(records: BibliographyRecord[]): string[] {
  const seen = new Map<string, number>();
  for (const record of records) {
    const doi = record.fields.doi ? normalizeDoi(record.fields.doi).toLowerCase() : '';
    if (!doi) continue;
    seen.set(doi, (seen.get(doi) ?? 0) + 1);
  }
  return [...seen].filter(([, count]) => count > 1).map(([doi]) => doi);
}
