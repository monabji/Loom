/** PDF reference documents are readable by the native agents but are not image inputs. */
export function pdfMime(path: string): 'application/pdf' | null {
  return path.toLowerCase().endsWith('.pdf') ? 'application/pdf' : null;
}

/**
 * Reference documents that may be copied into a paper when chosen from outside it.
 * Manuscript sources stay project files; images use the image import path instead.
 */
export function externalReferenceExtension(path: string): string | null {
  const extension = path.toLowerCase().split('.').pop() ?? '';
  return ['pdf', 'md', 'markdown', 'txt'].includes(extension) ? extension : null;
}
