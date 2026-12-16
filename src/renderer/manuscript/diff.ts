export type DiffHunk = {
  oldStart: number;
  newStart: number;
  oldLines: string[];
  newLines: string[];
  header: string;
  oldMissingFinalNewline: boolean;
  newMissingFinalNewline: boolean;
};
export type RevertResult = { text: string; changed: number };

/** Parse a unified diff into hunks. Pure so the review UI can reason about text. */
export function parseHunks(patch: string): DiffHunk[] {
  const lines = patch.split('\n');
  const hunks: DiffHunk[] = [];
  let index = 0;
  while (index < lines.length) {
    const line = lines[index]!;
    if (!line.startsWith('@@')) {
      index++;
      continue;
    }
    const header = line;
    const match = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line);
    if (!match) {
      index++;
      continue;
    }
    const oldStart = Number(match[1]);
    const oldCount = Number(match[2] ?? 1);
    const newStart = Number(match[3]);
    const newCount = Number(match[4] ?? 1);
    index++;
    const oldLines: string[] = [];
    const newLines: string[] = [];
    // A hunk is defined by its declared line counts. A missing-newline marker
    // belongs to the preceding source line, including after the last counted line.
    let previous = '';
    let oldNoNewlineAt: number | null = null;
    let newNoNewlineAt: number | null = null;
    let valid = true;
    while (index < lines.length) {
      const body = lines[index]!;
      if (body === '\\ No newline at end of file') {
        if (!previous) valid = false;
        if (previous === ' ' || previous === '-') oldNoNewlineAt = oldLines.length;
        if (previous === ' ' || previous === '+') newNoNewlineAt = newLines.length;
        previous = '';
        index++;
        continue;
      }
      if (oldLines.length >= oldCount && newLines.length >= newCount) break;
      const marker = body.slice(0, 1);
      const value = body.slice(1);
      if (marker === ' ') {
        oldLines.push(value);
        newLines.push(value);
      } else if (marker === '-') oldLines.push(value);
      else if (marker === '+') newLines.push(value);
      else break;
      previous = marker;
      index++;
    }
    // Ignore truncated or malformed hunks rather than offering a partial restore.
    if (
      valid &&
      oldLines.length === oldCount &&
      newLines.length === newCount &&
      (oldNoNewlineAt === null || oldNoNewlineAt === oldCount) &&
      (newNoNewlineAt === null || newNoNewlineAt === newCount)
    )
      hunks.push({
        header,
        oldStart,
        newStart,
        oldLines,
        newLines,
        oldMissingFinalNewline: oldNoNewlineAt !== null,
        newMissingFinalNewline: newNoNewlineAt !== null,
      });
  }
  return hunks;
}

/**
 * Revert the selected hunks of a patch on the current (new) document while
 * keeping every other hunk. Hunks are applied from the bottom up so offsets stay
 * stable. Throws if the document no longer matches the reviewed patch.
 */
export function revertHunks(currentText: string, patch: string, selected: number[]): RevertResult {
  const hunks = parseHunks(patch);
  const chosen = new Set(selected);
  const normalized = currentText.replace(/\r\n?/g, '\n');
  const currentNewline = normalized.endsWith('\n');
  let newline = currentNewline;
  // Store the terminator separately; it is not a line in a unified diff.
  const lines = normalized ? (newline ? normalized.slice(0, -1) : normalized).split('\n') : [];
  const originalLineCount = lines.length;
  const stale = 'The document changed after the diff was prepared. Refresh the revision.';
  let changed = 0;
  for (let hunkIndex = hunks.length - 1; hunkIndex >= 0; hunkIndex--) {
    if (!chosen.has(hunkIndex)) continue;
    const hunk = hunks[hunkIndex]!;
    // A zero-length range starts after the line named in its header.
    const at = hunk.newLines.length ? Math.max(0, hunk.newStart - 1) : hunk.newStart;
    const reachesEnd = at + hunk.newLines.length === originalLineCount;
    if (
      at > lines.length ||
      ((hunk.oldMissingFinalNewline || hunk.newMissingFinalNewline) && !reachesEnd) ||
      (reachesEnd && hunk.newLines.length > 0 && currentNewline === hunk.newMissingFinalNewline)
    )
      throw new Error(stale);
    const current = lines.slice(at, at + hunk.newLines.length);
    if (current.length !== hunk.newLines.length) throw new Error(stale);
    for (let line = 0; line < hunk.newLines.length; line++)
      if (current[line] !== hunk.newLines[line]) throw new Error(stale);

    lines.splice(at, hunk.newLines.length, ...hunk.oldLines);
    if (reachesEnd) newline = lines.length > 0 && !hunk.oldMissingFinalNewline;
    changed++;
  }
  return { text: lines.join('\n') + (newline ? '\n' : ''), changed };
}
