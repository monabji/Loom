/** PDF reference documents are readable by the native agents but are not image inputs. */
export function pdfMime(path: string): 'application/pdf' | null {
  return path.toLowerCase().endsWith('.pdf') ? 'application/pdf' : null;
}

/**
 * Reference files a researcher may attach or copy into a paper: documents,
 * tabular/structured data, statistics formats, code and notebooks. LaTeX
 * manuscript sources (.tex/.sty/.cls) are deliberately absent — those stay
 * project files inside the paper folder instead of copied references.
 */
export const DOCUMENT_REFERENCE_EXTENSIONS = [
  'pdf',
  'doc',
  'docx',
  'odt',
  'rtf',
  'epub',
  'html',
  'htm',
  'txt',
  'md',
  'markdown',
  'bib',
  'ris',
] as const;
export const DATA_REFERENCE_EXTENSIONS = [
  'csv',
  'tsv',
  'json',
  'jsonl',
  'ndjson',
  'xml',
  'yaml',
  'yml',
  'toml',
  'ini',
  'log',
  'xlsx',
  'xls',
  'ods',
  'parquet',
  'feather',
  'arrow',
  'sav',
  'dta',
  'sas7bdat',
  'mat',
  'h5',
  'hdf5',
  'nc',
  'fits',
  'fit',
  'rds',
  'rdata',
  'sqlite',
  'sqlite3',
  'db',
  'zip',
  'svg',
  'eps',
  'tif',
  'tiff',
  'bmp',
] as const;
export const CODE_REFERENCE_EXTENSIONS = ['py', 'r', 'jl', 'm', 'sql', 'ipynb'] as const;
export const EXTERNAL_REFERENCE_EXTENSIONS: readonly string[] = [
  ...DOCUMENT_REFERENCE_EXTENSIONS,
  ...DATA_REFERENCE_EXTENSIONS,
  ...CODE_REFERENCE_EXTENSIONS,
];
const externalReferenceSet = new Set<string>(EXTERNAL_REFERENCE_EXTENSIONS);

/**
 * Binary data/document formats agents should read from the paper folder with
 * their own tools rather than receive as inline file parts. PDFs stay inline
 * parts (the native adapters handle them), as do all text-like references.
 */
const binaryReferenceSet = new Set([
  'doc',
  'docx',
  'odt',
  'epub',
  'xlsx',
  'xls',
  'ods',
  'parquet',
  'feather',
  'arrow',
  'sav',
  'dta',
  'sas7bdat',
  'mat',
  'h5',
  'hdf5',
  'nc',
  'fits',
  'fit',
  'rds',
  'rdata',
  'sqlite',
  'sqlite3',
  'db',
  'zip',
  'tif',
  'tiff',
  'bmp',
]);

export function referenceExtension(path: string): string {
  return path.toLowerCase().split('.').pop() ?? '';
}

/**
 * Reference documents that may be copied into a paper when chosen from outside it.
 * Manuscript sources stay project files; images use the image import path instead.
 */
export function externalReferenceExtension(path: string): string | null {
  const extension = referenceExtension(path);
  return externalReferenceSet.has(extension) ? extension : null;
}

/** True for reference files the native adapters should mention by path only. */
export function isBinaryReference(path: string): boolean {
  return binaryReferenceSet.has(referenceExtension(path));
}
