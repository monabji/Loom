import { describe, expect, it } from 'vitest';
import { externalReferenceExtension, isBinaryReference } from '../src/domain/attachments';

describe('reference attachments', () => {
  it('accepts the documents, data and code a researcher would attach', () => {
    for (const path of [
      'paper.pdf',
      'draft.docx',
      'notes.md',
      'results.csv',
      'results.tsv',
      'data.json',
      'measurements.xlsx',
      'survey.sav',
      'panel.dta',
      'dataset.parquet',
      'scan.tiff',
      'figure.svg',
      'refs.bib',
      'analysis.py',
      'analysis.R',
      'notebook.ipynb',
      'archive.zip',
      'RESULTS.CSV',
    ])
      expect(externalReferenceExtension(path), path).not.toBeNull();
  });

  it('keeps LaTeX manuscript sources and unknown binaries out of external copies', () => {
    for (const path of ['main.tex', 'style.sty', 'class.cls', 'blob.bin', 'program.exe', 'noext'])
      expect(externalReferenceExtension(path), path).toBeNull();
  });

  it('marks binary data formats for path-only agent handoff', () => {
    for (const path of ['data.xlsx', 'draft.docx', 'dataset.parquet', 'scan.tiff', 'archive.zip'])
      expect(isBinaryReference(path), path).toBe(true);
    for (const path of ['paper.pdf', 'notes.md', 'results.csv', 'figure.svg', 'board.png'])
      expect(isBinaryReference(path), path).toBe(false);
  });
});
