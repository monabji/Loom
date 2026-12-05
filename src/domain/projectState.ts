type SourceState = {
  deleted: boolean;
  conflict: boolean;
  saved: boolean;
  diskKind: 'text' | 'binary' | 'missing';
};

/** A binary asset cannot be merged, so its disk state never blocks source work. */
export const isSourceFile = (file: Pick<SourceState, 'deleted' | 'diskKind'>) =>
  !file.deleted && file.diskKind !== 'binary';

export const hasSourceConflict = (file: SourceState) => isSourceFile(file) && file.conflict;

export const hasUnreviewedSource = (file: SourceState) =>
  isSourceFile(file) && (file.conflict || !file.saved);

export const isSourceSaved = (file: SourceState) =>
  !isSourceFile(file) || (file.saved && !file.conflict);
