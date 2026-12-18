import { z } from 'zod';
import { relativePath, projectSnapshotSchema } from './project';
import { referenceSchema } from './research';

const id = z.string().min(1).max(80);
const boundedText = z.string().max(8 * 1024 * 1024);

export const qualityIssueSchema = z
  .object({
    id: z.string().max(200),
    kind: z.enum(['spelling', 'grammar', 'style', 'latex', 'accessibility', 'reference']),
    severity: z.enum(['error', 'warning', 'info']),
    rule: z.string().max(100),
    message: z.string().max(2000),
    path: relativePath.nullable(),
    line: z.number().int().positive(),
    column: z.number().int().nonnegative(),
    length: z.number().int().nonnegative().max(100_000),
    suggestion: z.string().max(500).nullable(),
    excerpt: z.string().max(300).nullable(),
  })
  .strict();
export type QualityIssue = z.infer<typeof qualityIssueSchema>;

export const sectionCountSchema = z
  .object({
    path: relativePath,
    kind: z.enum(['part', 'chapter', 'section', 'subsection', 'subsubsection']),
    level: z.number().int().min(-1).max(3),
    title: z.string().max(300),
    line: z.number().int().positive(),
    words: z.number().int().nonnegative(),
  })
  .strict();

export const manuscriptOverviewSchema = z
  .object({
    kind: z.literal('overview'),
    files: z.number().int().nonnegative(),
    texFiles: z.number().int().nonnegative(),
    words: z.number().int().nonnegative(),
    characters: z.number().int().nonnegative(),
    sentences: z.number().int().nonnegative(),
    paragraphs: z.number().int().nonnegative(),
    readingMinutes: z.number().int().nonnegative(),
    mathExpressions: z.number().int().nonnegative(),
    figures: z.number().int().nonnegative(),
    tables: z.number().int().nonnegative(),
    citations: z.number().int().nonnegative(),
    labels: z.number().int().nonnegative(),
    sections: z.array(sectionCountSchema).max(2000),
    references: z
      .object({
        entries: z.number().int().nonnegative(),
        files: z.number().int().nonnegative(),
        withDoi: z.number().int().nonnegative(),
        missingDoi: z.number().int().nonnegative(),
        duplicates: z.number().int().nonnegative(),
        missingFields: z.number().int().nonnegative(),
        retracted: z.number().int().nonnegative(),
      })
      .strict(),
    issueCounts: z
      .object({
        errors: z.number().int().nonnegative(),
        warnings: z.number().int().nonnegative(),
        info: z.number().int().nonnegative(),
      })
      .strict(),
  })
  .strict();
export type ManuscriptOverview = z.infer<typeof manuscriptOverviewSchema>;

export const manuscriptTemplateSchema = z
  .object({
    id: z.string().min(1).max(80),
    name: z.string().max(200),
    venue: z.string().max(200),
    category: z.enum(['journal', 'conference', 'thesis', 'accessible', 'general']),
    description: z.string().max(1000),
    engine: z.enum(['pdflatex', 'xelatex', 'lualatex']),
    bibliography: z.enum(['bibtex', 'biber', 'none']),
    classFile: z.string().max(200).nullable(),
    classPackage: z.string().max(200).nullable(),
    pageLimit: z.number().int().positive().nullable(),
    accessibility: z.boolean(),
    compliance: z.array(z.string().max(300)).max(30),
    fileCount: z.number().int().positive(),
    filePaths: z.array(relativePath).max(200),
  })
  .strict();
export type ManuscriptTemplate = z.infer<typeof manuscriptTemplateSchema>;

export const manuscriptCommentSchema = z
  .object({
    id: z.string().min(1).max(80),
    page: z.number().int().positive().nullable(),
    x: z.number().finite().nonnegative().max(1_000_000).nullable(),
    y: z.number().finite().nonnegative().max(1_000_000).nullable(),
    path: relativePath.nullable(),
    line: z.number().int().positive().nullable(),
    quote: z.string().max(500),
    body: z.string().min(1).max(4000),
    author: z.string().max(100),
    createdAt: z.string().max(40),
    updatedAt: z.string().max(40),
    resolved: z.boolean(),
    severity: z.enum(['note', 'suggestion', 'issue']),
  })
  .strict();
export type ManuscriptComment = z.infer<typeof manuscriptCommentSchema>;

export const submissionCheckSchema = z
  .object({
    id: z.string().max(100),
    label: z.string().max(300),
    status: z.enum(['pass', 'warn', 'fail', 'info']),
    detail: z.string().max(1000),
  })
  .strict();
export type SubmissionCheck = z.infer<typeof submissionCheckSchema>;

export const venueBlockerSchema = z
  .object({
    id: z.enum(['source', 'documentclass', 'document']),
    label: z.string().max(200),
    detail: z.string().max(1000),
  })
  .strict();
export type VenueBlocker = z.infer<typeof venueBlockerSchema>;

export const buildManifestSchema = z
  .object({
    version: z.literal(1),
    loom: z.string().max(40),
    createdAt: z.string().max(40),
    platform: z.string().max(80),
    arch: z.string().max(40),
    engine: z.enum(['pdflatex', 'xelatex', 'lualatex']),
    bibliography: z.enum(['auto', 'bibtex', 'biber', 'none']),
    root: relativePath,
    sourceRevision: z.string().max(128),
    tools: z
      .array(z.object({ name: z.string().max(40), version: z.string().max(500) }).strict())
      .max(30),
    packages: z
      .array(z.object({ name: z.string().max(200), version: z.string().max(200) }).strict())
      .max(2000),
    distribution: z.string().max(500).nullable(),
    files: z
      .array(
        z
          .object({
            path: relativePath,
            bytes: z.number().int().nonnegative(),
            sha256: z.string().regex(/^[0-9a-f]{64}$/),
          })
          .strict(),
      )
      .max(2000),
  })
  .strict();
export type BuildManifest = z.infer<typeof buildManifestSchema>;

export const submissionReportSchema = z
  .object({
    kind: z.literal('submission'),
    archiveId: z.string().regex(/^[a-f0-9]{64}$/),
    projectId: id,
    root: relativePath,
    revision: z.string().max(128),
    checks: z.array(submissionCheckSchema).max(200),
    included: z.array(relativePath).max(2000),
    excluded: z
      .array(z.object({ path: relativePath, reason: z.string().max(200) }).strict())
      .max(2000),
    warnings: z.array(z.string().max(500)).max(100),
    figures: z.number().int().nonnegative(),
    citations: z.number().int().nonnegative(),
    bblAvailable: z.boolean(),
    sourceBytes: z.number().int().nonnegative(),
  })
  .strict();
export type SubmissionReport = z.infer<typeof submissionReportSchema>;

export const accessibilityReportSchema = z
  .object({
    kind: z.literal('accessibility'),
    engine: z.enum(['pdflatex', 'xelatex', 'lualatex']),
    checks: z.array(submissionCheckSchema).max(200),
    figures: z
      .array(
        z
          .object({
            path: relativePath,
            line: z.number().int().positive(),
            alt: z.string().max(500).nullable(),
          })
          .strict(),
      )
      .max(500),
    veraPdf: z
      .object({ available: z.boolean(), passed: z.boolean(), message: z.string().max(2000) })
      .strict()
      .nullable(),
    pages: z.number().int().positive().nullable(),
  })
  .strict();
export type AccessibilityReport = z.infer<typeof accessibilityReportSchema>;

export const REVISION_PREVIEW_FILES = 200;
export const REVISION_PREVIEW_CHARS = 100_000;
export const REVISION_EXPORT_BYTES = 128 * 1024 * 1024;

export const revisionReportSchema = z
  .object({
    kind: z.literal('revision'),
    moreFiles: z.boolean(),
    checkpointId: id,
    label: z.string().max(200),
    createdAt: z.string().max(40),
    files: z
      .array(
        z
          .object({
            path: relativePath,
            status: z.enum(['added', 'modified', 'removed']),
            additions: z.number().int().nonnegative(),
            deletions: z.number().int().nonnegative(),
            patch: z.string().max(REVISION_PREVIEW_CHARS),
            truncated: z.boolean(),
          })
          .strict(),
      )
      .max(REVISION_PREVIEW_FILES),
    latexdiff: z.object({ available: z.boolean(), message: z.string().max(1000) }).strict(),
  })
  .strict();
export type RevisionReport = z.infer<typeof revisionReportSchema>;

export const hoverValueSchema = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('math'),
      from: z.number().int().nonnegative(),
      to: z.number().int().nonnegative(),
      tex: z.string().max(4000),
      display: z.boolean(),
    })
    .strict(),
  z
    .object({
      kind: z.literal('reference'),
      key: z.string().max(500),
      command: z.string().max(40),
      definition: z
        .object({
          path: relativePath,
          line: z.number().int().positive(),
          title: z.string().max(500),
          kind: z.string().max(40),
        })
        .strict()
        .nullable(),
    })
    .strict(),
  z
    .object({
      kind: z.literal('citation'),
      command: z.string().max(40),
      records: z
        .array(
          z
            .object({
              key: z.string().max(200),
              title: z.string().max(500),
              authors: z.string().max(500),
              year: z.string().max(40),
              doi: z.string().max(200),
              path: relativePath.or(z.literal('')),
              retracted: z.boolean(),
            })
            .strict(),
        )
        .max(20),
    })
    .strict(),
]);
export type HoverValue = z.infer<typeof hoverValueSchema>;

export const referenceRecordSchema = z
  .object({
    key: z.string().max(200),
    type: z.string().max(50),
    title: z.string().max(1000),
    authors: z.string().max(1000),
    year: z.string().max(20),
    doi: z.string().max(200),
    path: relativePath,
    retracted: z.boolean(),
    missingFields: z.array(z.string().max(50)).max(30),
  })
  .strict();
export type ReferenceRecord = z.infer<typeof referenceRecordSchema>;

export const manuscriptValueSchema = z.discriminatedUnion('kind', [
  manuscriptOverviewSchema,
  z
    .object({
      kind: z.literal('lint'),
      issues: z.array(qualityIssueSchema).max(2000),
    })
    .strict(),
  z
    .object({
      kind: z.literal('format'),
      text: z.string().max(8 * 1024 * 1024),
      changed: z.boolean(),
      tool: z.enum(['latexindent', 'builtin']),
      message: z.string().max(1000),
    })
    .strict(),
  z.object({ kind: z.literal('hover'), hover: hoverValueSchema.nullable() }).strict(),
  z
    .object({
      kind: z.literal('templates'),
      templates: z.array(manuscriptTemplateSchema).max(50),
    })
    .strict(),
  z
    .object({
      kind: z.literal('created'),
      project: projectSnapshotSchema,
      warnings: z.array(z.string().max(500)).max(30),
    })
    .strict(),
  submissionReportSchema,
  z
    .object({
      kind: z.literal('submission-archive'),
      report: submissionReportSchema,
      bytes: z.instanceof(Uint8Array).refine((value) => value.byteLength <= 64 * 1024 * 1024),
    })
    .strict(),
  accessibilityReportSchema,
  z.object({ kind: z.literal('manifest'), manifest: buildManifestSchema }).strict(),
  z
    .object({
      kind: z.literal('review'),
      comments: z.array(manuscriptCommentSchema).max(2000),
    })
    .strict(),
  z
    .object({
      kind: z.literal('review-export'),
      bytes: z.instanceof(Uint8Array).refine((value) => value.byteLength <= 48 * 1024 * 1024),
      comments: z.array(manuscriptCommentSchema).max(2000),
    })
    .strict(),
  revisionReportSchema,
  z
    .object({
      kind: z.literal('revision-export'),
      bytes: z.instanceof(Uint8Array).refine((value) => value.byteLength <= REVISION_EXPORT_BYTES),
    })
    .strict(),
  z
    .object({
      kind: z.literal('revision-text'),
      path: relativePath,
      text: z.string().max(8 * 1024 * 1024),
    })
    .strict(),
  z
    .object({
      kind: z.literal('venue'),
      templateId: z.string().max(80),
      path: relativePath,
      expected: z.string().max(8 * 1024 * 1024),
      next: z.string().max(8 * 1024 * 1024),
      notes: z.array(z.string().max(500)).max(30),
    })
    .strict(),
  z
    .object({
      kind: z.literal('venue-blocked'),
      templateId: z.string().max(80),
      templateName: z.string().max(200),
      venue: z.string().max(200),
      path: relativePath.nullable(),
      blockers: z.array(venueBlockerSchema).min(1).max(10),
      brief: z.string().max(8000),
    })
    .strict(),
  z
    .object({
      kind: z.literal('template-check'),
      templateId: z.string().max(80),
      checks: z.array(submissionCheckSchema).max(100),
    })
    .strict(),
  z
    .object({
      kind: z.literal('references'),
      records: z.array(referenceRecordSchema).max(2000),
      summary: manuscriptOverviewSchema.shape.references,
    })
    .strict(),
  z
    .object({
      kind: z.literal('lookup'),
      records: z.array(referenceSchema).max(20),
      destination: z.string().max(300),
      message: z.string().max(1000),
    })
    .strict(),
  z
    .object({
      kind: z.literal('applied'),
      project: projectSnapshotSchema,
    })
    .strict(),
  z
    .object({
      kind: z.literal('portable-archive'),
      bytes: z.instanceof(Uint8Array).refine((value) => value.byteLength <= 128 * 1024 * 1024),
      filename: z.string().max(200),
      manifest: buildManifestSchema,
      comments: z.array(manuscriptCommentSchema).max(2000),
      checkpoints: z.number().int().nonnegative(),
    })
    .strict(),
]);
export type ManuscriptValue = z.infer<typeof manuscriptValueSchema>;

export const manuscriptCommandSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('overview'), projectId: id }).strict(),
  z
    .object({
      type: z.literal('lint'),
      projectId: id,
      fileId: id,
      text: boundedText,
    })
    .strict(),
  z
    .object({
      type: z.literal('format'),
      projectId: id,
      fileId: id,
      text: boundedText,
      mode: z.enum(['auto', 'builtin']),
    })
    .strict(),
  z
    .object({
      type: z.literal('hover'),
      projectId: id,
      fileId: id,
      text: boundedText,
      offset: z
        .number()
        .int()
        .nonnegative()
        .max(8 * 1024 * 1024),
    })
    .strict(),
  z.object({ type: z.literal('templates') }).strict(),
  z
    .object({
      type: z.literal('create-template'),
      templateId: z.string().min(1).max(80),
      destination: z.string().min(1).max(4096),
    })
    .strict(),
  z
    .object({
      type: z.literal('submission'),
      projectId: id,
      buildId: id.optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal('submission-export'),
      archiveId: z.string().regex(/^[a-f0-9]{64}$/),
      projectId: id,
      buildId: id.optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal('accessibility'),
      projectId: id,
      buildId: id.optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal('manifest'),
      projectId: id,
      buildId: id.optional(),
    })
    .strict(),
  z.object({ type: z.literal('review-list'), projectId: id }).strict(),
  z
    .object({
      type: z.literal('review-save'),
      projectId: id,
      comment: manuscriptCommentSchema,
    })
    .strict(),
  z
    .object({
      type: z.literal('review-delete'),
      projectId: id,
      commentId: z.string().min(1).max(80),
    })
    .strict(),
  z
    .object({
      type: z.literal('review-export'),
      projectId: id,
      buildId: id,
    })
    .strict(),
  z
    .object({
      type: z.literal('revision'),
      projectId: id,
      checkpointId: id,
    })
    .strict(),
  z
    .object({
      type: z.literal('revision-export'),
      projectId: id,
      checkpointId: id,
    })
    .strict(),
  z
    .object({
      type: z.literal('revision-text'),
      projectId: id,
      path: relativePath,
    })
    .strict(),
  z
    .object({
      type: z.literal('venue-preview'),
      projectId: id,
      templateId: z.string().min(1).max(80),
    })
    .strict(),
  z
    .object({
      type: z.literal('template-check'),
      projectId: id,
      templateId: z.string().min(1).max(80),
    })
    .strict(),
  z
    .object({
      type: z.literal('apply-review'),
      venue: z.boolean().optional(),
      projectId: id,
      path: relativePath,
      expectedText: z.string().max(8 * 1024 * 1024),
      nextText: z.string().max(8 * 1024 * 1024),
    })
    .strict(),
  z
    .object({
      type: z.literal('references'),
      projectId: id,
    })
    .strict(),
  z
    .object({
      type: z.literal('lookup'),
      projectId: id,
      provider: z.enum(['crossref', 'openalex', 'doi', 'betterbibtex']),
      query: z.string().min(1).max(500),
    })
    .strict(),
  z.object({ type: z.literal('portable'), projectId: id }).strict(),
]);
export type ManuscriptCommand = z.infer<typeof manuscriptCommandSchema>;

export const manuscriptResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), value: manuscriptValueSchema }).strict(),
  z
    .object({
      ok: z.literal(false),
      error: z.object({ code: z.string(), message: z.string(), retryable: z.boolean() }).strict(),
    })
    .strict(),
]);
export type ManuscriptResult = z.infer<typeof manuscriptResultSchema>;

export const manuscriptExportRequestSchema = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('submission'),
      archiveId: z.string().regex(/^[a-f0-9]{64}$/),
      projectId: id,
      buildId: id.optional(),
    })
    .strict(),
  z.object({ kind: z.literal('review'), projectId: id, buildId: id }).strict(),
  z
    .object({
      kind: z.literal('manifest'),
      projectId: id,
      buildId: id.optional(),
    })
    .strict(),
  z.object({ kind: z.literal('portable'), projectId: id }).strict(),
  z.object({ kind: z.literal('revision'), projectId: id, checkpointId: id }).strict(),
]);
export type ManuscriptExportRequest = z.infer<typeof manuscriptExportRequestSchema>;
export const manuscriptExportResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), value: z.object({ cancelled: z.boolean() }).strict() }).strict(),
  z
    .object({
      ok: z.literal(false),
      error: z.object({ code: z.string(), message: z.string(), retryable: z.boolean() }).strict(),
    })
    .strict(),
]);
export type ManuscriptExportResult = z.infer<typeof manuscriptExportResultSchema>;
