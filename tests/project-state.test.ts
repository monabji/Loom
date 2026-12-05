import { expect, it } from 'vitest';
import { hasSourceConflict, hasUnreviewedSource, isSourceSaved } from '../src/domain/projectState';

const file = (overrides: Partial<Parameters<typeof hasSourceConflict>[0]> = {}) => ({
  deleted: false,
  conflict: false,
  saved: true,
  diskKind: 'text' as const,
  ...overrides,
});

it('never lets a binary asset block source work or pretend to be unsaved text', () => {
  const conflictedAsset = file({ conflict: true, diskKind: 'binary' });
  expect(hasSourceConflict(conflictedAsset)).toBe(false);
  expect(hasUnreviewedSource(conflictedAsset)).toBe(false);
  expect(isSourceSaved(conflictedAsset)).toBe(true);
});

it('still blocks builds and agent writes for conflicted or unsaved source', () => {
  expect(hasSourceConflict(file({ conflict: true }))).toBe(true);
  expect(hasUnreviewedSource(file({ conflict: true }))).toBe(true);
  expect(hasUnreviewedSource(file({ saved: false }))).toBe(true);
  expect(isSourceSaved(file({ saved: false }))).toBe(false);
  expect(isSourceSaved(file({ conflict: true }))).toBe(false);
});

it('ignores deleted files and accepts fully saved source', () => {
  expect(hasSourceConflict(file({ deleted: true, conflict: true }))).toBe(false);
  expect(hasUnreviewedSource(file({ deleted: true, saved: false }))).toBe(false);
  expect(isSourceSaved(file())).toBe(true);
});
