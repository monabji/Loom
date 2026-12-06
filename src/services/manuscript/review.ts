import { promises as fs } from 'node:fs';
import { PDFArray, PDFDocument, PDFName, PDFString, StandardFonts, rgb } from 'pdf-lib';
import type { ManuscriptComment } from '../../contracts/manuscript';
import { manuscriptCommentSchema } from '../../contracts/manuscript';
import type { ProjectService } from '../project/projects';
import type { MetadataStore } from '../project/store';

const LIMIT = 2000;
const PDF_LIMIT = 48 * 1024 * 1024;

export class ReviewService {
  constructor(
    private projects: ProjectService,
    private store: MetadataStore,
  ) {}
  private key(projectId: string) {
    return `review:${projectId}`;
  }
  list(projectId: string): ManuscriptComment[] {
    this.projects.assertProject(projectId);
    const raw = this.store.get(this.key(projectId));
    if (!raw) return [];
    try {
      const value = JSON.parse(raw);
      if (!Array.isArray(value)) return [];
      const comments: ManuscriptComment[] = [];
      for (const entry of value.slice(0, LIMIT)) {
        const parsed = manuscriptCommentSchema.safeParse(entry);
        if (parsed.success) comments.push(parsed.data);
      }
      return comments.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    } catch {
      return [];
    }
  }
  private preserveInvalid(projectId: string): void {
    const raw = this.store.get(this.key(projectId));
    if (!raw) return;
    try {
      const value = JSON.parse(raw);
      if (!Array.isArray(value)) return;
      const invalid = value.filter((entry) => !manuscriptCommentSchema.safeParse(entry).success);
      if (invalid.length)
        this.store.set(`review-backup:${projectId}`, JSON.stringify({ version: 1, invalid }));
    } catch {
      /* Unreadable review JSON is preserved under a backup key below. */
      this.store.set(`review-backup:${projectId}`, raw);
    }
  }
  save(projectId: string, comment: ManuscriptComment): ManuscriptComment[] {
    this.projects.assertProject(projectId);
    this.preserveInvalid(projectId);
    const parsed = manuscriptCommentSchema.parse(comment);
    const comments = this.list(projectId);
    const index = comments.findIndex((entry) => entry.id === parsed.id);
    if (index >= 0) comments[index] = parsed;
    else comments.push(parsed);
    if (comments.length > LIMIT)
      throw new Error('This paper has reached the 2,000-comment review limit.');
    this.store.set(this.key(projectId), JSON.stringify(comments));
    return comments;
  }
  delete(projectId: string, commentId: string): ManuscriptComment[] {
    this.projects.assertProject(projectId);
    this.preserveInvalid(projectId);
    const comments = this.list(projectId).filter((entry) => entry.id !== commentId);
    this.store.set(this.key(projectId), JSON.stringify(comments));
    return comments;
  }
  async annotatedPdf(
    projectId: string,
    pdfPath: string,
    comments: ManuscriptComment[],
  ): Promise<Uint8Array<ArrayBuffer>> {
    const bytes = await fs.readFile(pdfPath);
    if (bytes.byteLength > PDF_LIMIT) throw new Error('The PDF is larger than 48 MiB.');
    const document = await PDFDocument.load(bytes, { updateMetadata: false });
    const pages = document.getPages();
    for (const comment of comments) {
      if (!comment.page || comment.x === null || comment.y === null) continue;
      const page = pages[comment.page - 1];
      if (!page) continue;
      const { width, height } = page.getSize();
      const x = Math.max(0, Math.min(1, comment.x)) * width;
      const y = Math.max(0, Math.min(1, comment.y)) * height;
      const size = 22;
      const annotation = document.context.obj({
        Type: 'Annot',
        Subtype: 'Text',
        Rect: [x, Math.max(0, height - y - size), x + size, Math.max(size, height - y)],
        Contents: PDFString.of(
          sanitizePdfText(
            `${comment.severity.toUpperCase()}: ${comment.body}${comment.author ? ` — ${comment.author}` : ''}`,
          ),
        ),
        T: PDFString.of(sanitizePdfText(comment.author || 'Reviewer')),
        Subj: PDFString.of(
          sanitizePdfText(
            comment.path
              ? `${comment.path}${comment.line ? `:${comment.line}` : ''}`
              : 'PDF review',
          ),
        ),
        C: colorFor(comment.severity),
        Name: 'Comment',
        F: 4,
        Open: false,
      });
      const reference = document.context.register(annotation);
      const existing = page.node.lookupMaybe(PDFName.of('Annots'), PDFArray);
      if (existing) existing.push(reference);
      else page.node.set(PDFName.of('Annots'), document.context.obj([reference]));
    }
    await appendReviewNotes(document, comments);
    return new Uint8Array(await document.save({ useObjectStreams: true }));
  }
}

function colorFor(severity: ManuscriptComment['severity']): number[] {
  if (severity === 'issue') return [0.9, 0.25, 0.2];
  if (severity === 'suggestion') return [0.95, 0.65, 0.15];
  return [0.25, 0.55, 0.95];
}

async function appendReviewNotes(document: PDFDocument, comments: ManuscriptComment[]) {
  if (!comments.length) return;
  const font = await document.embedFont(StandardFonts.Helvetica);
  const bold = await document.embedFont(StandardFonts.HelveticaBold);
  const width = 595;
  const height = 842;
  const margin = 54;
  const lineHeight = 13;
  let page = document.addPage([width, height]);
  let y = height - margin;
  const draw = (text: string, size = 10, strong = false) => {
    text = sanitizePdfText(text);
    if (y < margin + lineHeight) {
      page = document.addPage([width, height]);
      y = height - margin;
    }
    page.drawText(text, {
      x: margin,
      y,
      size,
      font: strong ? bold : font,
      color: rgb(0.1, 0.12, 0.15),
      maxWidth: width - margin * 2,
      lineHeight,
    });
    y -= lineHeight * Math.max(1, Math.ceil(text.length / 92));
  };
  draw('Review notes', 18, true);
  y -= 4;
  draw(
    `${comments.length} comment${comments.length === 1 ? '' : 's'} exported from Loom. PDF markers and this list are both included.`,
    9,
  );
  y -= 8;
  for (const [index, comment] of comments.entries()) {
    const anchor = comment.page
      ? `page ${comment.page}`
      : comment.path
        ? `${comment.path}${comment.line ? `:${comment.line}` : ''}`
        : 'general';
    draw(
      `${index + 1}. ${comment.severity.toUpperCase()} · ${anchor}${comment.resolved ? ' · resolved' : ''}`,
      10,
      true,
    );
    for (const line of wrap(comment.body, 100)) draw(line, 9);
    if (comment.quote) draw(`“${comment.quote.slice(0, 300)}”`, 8);
    draw(`${comment.author || 'Reviewer'} · ${comment.createdAt}`, 8);
    y -= 4;
  }
}

function sanitizePdfText(value: string): string {
  // Standard PDF fonts use WinAnsi. Map common typographic characters instead
  // of erasing them, then replace characters the font cannot encode.
  const typographic: Record<string, string> = {
    '\u2018': "'",
    '\u2019': "'",
    '\u201c': '"',
    '\u201d': '"',
    '\u2013': '-',
    '\u2014': '--',
    '\u2026': '...',
    '\u00a0': ' ',
    '\u2022': '*',
  };
  return value
    .replace(
      /[\u2018\u2019\u201c\u201d\u2013\u2014\u2026\u00a0\u2022]/g,
      (char) => typographic[char] ?? char,
    )
    .replace(/[^\x20-\x7e\n\u00a0-\u00ff]/g, '?');
}

function wrap(value: string, width: number): string[] {
  const lines: string[] = [];
  for (const paragraph of value.split(/\r?\n/)) {
    let line = '';
    for (const word of paragraph.split(/\s+/)) {
      if (!word) continue;
      if ((line + ' ' + word).trim().length > width) {
        if (line) lines.push(line);
        line = word.slice(0, width);
      } else line = (line + ' ' + word).trim();
    }
    if (line) lines.push(line);
  }
  return lines.slice(0, 40);
}
