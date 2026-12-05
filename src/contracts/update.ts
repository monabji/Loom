import { z } from 'zod';

export const updateCommandSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('status') }).strict(),
  z.object({ type: z.literal('check') }).strict(),
  z.object({ type: z.literal('download') }).strict(),
  z.object({ type: z.literal('install') }).strict(),
  z.object({ type: z.literal('skip') }).strict(),
  z.object({ type: z.literal('open-release') }).strict(),
  z.object({ type: z.literal('set-auto-check'), enabled: z.boolean() }).strict(),
]);
export type UpdateCommand = z.infer<typeof updateCommandSchema>;

export const updatePhaseSchema = z.enum([
  'unsupported',
  'idle',
  'checking',
  'available',
  'downloading',
  'ready',
  'up-to-date',
  'error',
]);
export type UpdatePhase = z.infer<typeof updatePhaseSchema>;

export const updateStateSchema = z
  .object({
    phase: updatePhaseSchema,
    currentVersion: z.string().min(1).max(80),
    latestVersion: z.string().min(1).max(80).optional(),
    releaseNotes: z.string().max(20000).optional(),
    releaseDate: z.string().max(80).optional(),
    progress: z.number().min(0).max(100).optional(),
    transferred: z.number().nonnegative().optional(),
    total: z.number().nonnegative().optional(),
    error: z.string().max(2000).optional(),
    checkedAt: z.number().int().nonnegative().optional(),
    autoCheck: z.boolean(),
    skipped: z.boolean(),
    supported: z.boolean(),
    canCheck: z.boolean(),
    canDownload: z.boolean(),
    canInstall: z.boolean(),
    reason: z.string().max(500).optional(),
    releaseUrl: z.string().max(500),
    platform: z.string().min(1).max(40),
    arch: z.string().min(1).max(40),
    electron: z.string().min(1).max(80),
  })
  .strict();
export type UpdateState = z.infer<typeof updateStateSchema>;

export const updateResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), value: updateStateSchema }).strict(),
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
export type UpdateResult = z.infer<typeof updateResultSchema>;
