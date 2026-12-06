export type DiffHunk = {
  oldStart: number;
  newStart: number;
  oldLines: string[];
  newLines: string[];
  header: string;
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
    // A hunk is defined by its declared line counts. Lines such as `--- foo`
    // and `+++ bar` are content (a removed line beginning with `--`, an added
    // line beginning with `++`), not file headers, once the hunk has started.
    while (index < lines.length && (oldLines.length < oldCount || newLines.length < newCount)) {
      const body = lines[index]!;
      if (body.startsWith('\\')) {
        index++;
        continue;
      }
      const marker = body.slice(0, 1);
      const value = body.slice(1);
      if (marker === ' ') {
        oldLines.push(value);
        newLines.push(value);
      } else if (marker === '-') oldLines.push(value);
      else if (marker === '+') newLines.push(value);
      else break;
      index++;
    }
    // Ignore a truncated or malformed hunk rather than offering a destructive
    // restore based on a partial patch.
    if (oldLines.length === oldCount && newLines.length === newCount)
      hunks.push({ header, oldStart, newStart, oldLines, newLines });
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
  const lines = currentText.replace(/\r\n?/g, '\n').split('\n');
  let changed = 0;
  for (let hunkIndex = hunks.length - 1; hunkIndex >= 0; hunkIndex--) {
    if (!chosen.has(hunkIndex)) continue;
    const hunk = hunks[hunkIndex]!;
    const at = Math.max(0, hunk.newStart - 1);
    const current = lines.slice(at, at + hunk.newLines.length);
    if (current.length !== hunk.newLines.length)
      throw new Error('The document changed after the diff was prepared. Refresh the revision.');
    for (let line = 0; line < hunk.newLines.length; line++) {
      if (current[line] !== hunk.newLines[line])
        throw new Error(
          'The document changed after the diff was prepared. Refresh the revision before applying it.',
        );
    }
    lines.splice(at, hunk.newLines.length, ...hunk.oldLines);
    changed++;
  }
  return { text: lines.join('\n'), changed };
}
