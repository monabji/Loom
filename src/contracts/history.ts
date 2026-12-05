import { z } from 'zod';
import { relativePath } from './project';

export const checkpointKindSchema = z.enum([
  'initial',
  'manual',
  'autosave',
  'build',
  'agent',
  'restore',
  'external',
]);
export type CheckpointKind = z.infer<typeof checkpointKindSchema>;

export const historyCheckpointSchema = z
  .object({
    id: z.string().min(1).max(80),
    projectId: z.string().min(1).max(80),
    kind: checkpointKindSchema,
    label: z.string().min(1).max(200),
    createdAt: z.number().int().nonnegative(),
    fileCount: z.number().int().nonnegative(),
    bytes: z.number().int().nonnegative(),
    digest: z.string().min(1).max(128),
  })
  .strict();
export type HistoryCheckpoint = z.infer<typeof historyCheckpointSchema>;

export const historyFileSchema = z
  .object({
    path: relativePath,
    hash: z.string().regex(/^[a-f0-9]{64}$/),
    binary: z.boolean(),
    size: z.number().int().nonnegative(),
  })
  .strict();
export type HistoryFile = z.infer<typeof historyFileSchema>;

export const historyDiffSchema = z
  .object({
    path: relativePath,
    binary: z.boolean(),
    text: z.string().max(250000),
    truncated: z.boolean(),
  })
  .strict();
export type HistoryDiff = z.infer<typeof historyDiffSchema>;

export const historyCommandSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('list'), projectId: z.string().min(1).max(80) }).strict(),
  z
    .object({
      type: z.literal('create'),
      projectId: z.string().min(1).max(80),
      label: z.string().max(200).optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal('files'),
      projectId: z.string().min(1).max(80),
      checkpointId: z.string().min(1).max(80),
    })
    .strict(),
  z
    .object({
      type: z.literal('diff'),
      projectId: z.string().min(1).max(80),
      checkpointId: z.string().min(1).max(80),
      path: relativePath,
    })
    .strict(),
  z
    .object({
      type: z.literal('restore'),
      projectId: z.string().min(1).max(80),
      checkpointId: z.string().min(1).max(80),
    })
    .strict(),
]);
export type HistoryCommand = z.infer<typeof historyCommandSchema>;

export const historyValueSchema = z.discriminatedUnion('kind', [
  z
    .object({ kind: z.literal('list'), checkpoints: z.array(historyCheckpointSchema).max(500) })
    .strict(),
  z
    .object({
      kind: z.literal('created'),
      checkpoint: historyCheckpointSchema.nullable(),
    })
    .strict(),
  z
    .object({
      kind: z.literal('files'),
      checkpoint: historyCheckpointSchema,
      files: z.array(historyFileSchema).max(5000),
    })
    .strict(),
  z.object({ kind: z.literal('diff'), diff: historyDiffSchema }).strict(),
  z
    .object({
      kind: z.literal('restored'),
      projectId: z.string().min(1).max(80),
      checkpointId: z.string().min(1).max(80),
    })
    .strict(),
]);
export type HistoryValue = z.infer<typeof historyValueSchema>;

export const historyResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), value: historyValueSchema }).strict(),
  z
    .object({
      ok: z.literal(false),
      error: z
        .object({
          code: z.string().min(1).max(80),
          message: z.string().min(1).max(2000),
          retryable: z.boolean(),
        })
        .strict(),
    })
    .strict(),
]);
export type HistoryResult = z.infer<typeof historyResultSchema>;
