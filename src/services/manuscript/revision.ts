import { formatPatch, structuredPatch } from 'diff';
import {
  REVISION_EXPORT_BYTES,
  REVISION_PREVIEW_CHARS,
  REVISION_PREVIEW_FILES,
  type RevisionReport,
} from '../../contracts/manuscript';
import { isSensitivePath } from '../../domain/sensitive';
import { normalizeNewlines } from '../../domain/newlines';
import type { BuildService } from '../latex/builds';
import type { ProjectService } from '../project/projects';

export class RevisionService {
  constructor(
    private projects: ProjectService,
    private builds: BuildService,
  ) {}

  // Derive both views from the same verified checkpoint. historyDiff is itself
  // a bounded UI preview, so it cannot serve as the source for a full export.
  private async *changes(projectId: string, checkpointId: string) {
    const checkpointFiles = this.projects.historyFiles(projectId, checkpointId);
    const current = new Map(
      this.projects.buildContext(projectId).files.map((file) => [file.path, file]),
    );
    for (const file of checkpointFiles) {
      const now = current.get(file.path);
      current.delete(file.path);
      if (
        !reviewable(file.path) ||
        file.binary ||
        now?.text === null ||
        now?.revision === file.hash
      )
        continue;
      const before = await this.projects.historyBlob(file.hash);
      yield change(
        file.path,
        now ? 'modified' : 'removed',
        normalizeNewlines(before.toString('utf8')),
        now?.text ?? '',
      );
    }
    for (const file of current.values()) {
      if (!reviewable(file.path) || file.text === null) continue;
      yield change(file.path, 'added', '', file.text);
    }
  }

  async exportDiff(projectId: string, checkpointId: string): Promise<Uint8Array<ArrayBuffer>> {
    const checkpoint = this.projects.historyCheckpoint(projectId, checkpointId);
    const chunks: Buffer[] = [];
    let size = 0;
    function append(text: string) {
      size += Buffer.byteLength(text);
      if (size > REVISION_EXPORT_BYTES)
        throw new Error(
          'The complete revision diff exceeds the 128 MiB export limit. Choose a more recent checkpoint.',
        );
      chunks.push(Buffer.from(text));
    }
    append(
      `# Revision since ${checkpoint.label}\n# ${new Date(checkpoint.createdAt).toISOString()}\n`,
    );
    for await (const file of this.changes(projectId, checkpointId)) {
      append(`\n## ${file.status}: ${file.path} (+${file.additions} −${file.deletions})\n`);
      append(file.patch);
      append('\n');
    }
    return Buffer.concat(chunks, size);
  }

  async report(projectId: string, checkpointId: string): Promise<RevisionReport> {
    const checkpoint = this.projects.historyCheckpoint(projectId, checkpointId);
    const files: RevisionReport['files'] = [];
    let moreFiles = false;
    for await (const file of this.changes(projectId, checkpointId)) {
      if (files.length === REVISION_PREVIEW_FILES) {
        moreFiles = true;
        break;
      }
      const truncated = file.patch.length > REVISION_PREVIEW_CHARS;
      // Stop before the first incomplete hunk. Never offer a partial line for restore.
      const end = truncated
        ? file.patch.lastIndexOf('\n@@ ', REVISION_PREVIEW_CHARS - 1) + 1
        : file.patch.length;
      files.push({ ...file, truncated, patch: file.patch.slice(0, end) });
    }
    const tool = this.builds.tool('latexdiff');
    return {
      kind: 'revision',
      moreFiles,
      checkpointId,
      label: checkpoint.label,
      createdAt: new Date(checkpoint.createdAt).toISOString(),
      files,
      latexdiff: {
        available: !!tool?.available,
        message: tool?.available
          ? 'latexdiff is installed. Revision PDF export uses the checkpoint and current source.'
          : 'latexdiff is not installed. The prose and source diff below still works; install latexdiff for a marked-up revision PDF.',
      },
    };
  }

  async apply(projectId: string, path: string, expectedText: string, nextText: string) {
    const current = await this.projects.agentFiles(projectId);
    const bytes = current.get(path);
    if (!bytes) throw new Error('The file is no longer in this project.');
    const currentText = normalizeNewlines(bytes.toString('utf8'));
    if (currentText !== normalizeNewlines(expectedText))
      throw new Error(
        'The file changed after the preview. Refresh the revision before applying it.',
      );
    if (nextText.length > 8 * 1024 * 1024)
      throw new Error('The revised document is larger than the supported 8 MiB text limit.');
    await this.projects.checkpointHistory('manual', 'Before review apply', true);
    await this.projects.agentRestore(
      projectId,
      path,
      bytes,
      Buffer.from(nextText.replace(/\r\n?/g, '\n'), 'utf8'),
    );
    this.projects.onHumanWrite?.(path);
    return this.projects.snapshot();
  }
}

function reviewable(path: string) {
  return /\.(?:tex|bib|cls|sty|md|txt)$/i.test(path) && !isSensitivePath(path);
}

function change(
  path: string,
  status: 'added' | 'modified' | 'removed',
  before: string,
  after: string,
) {
  const patch = structuredPatch(`a/${path}`, `b/${path}`, before, after, 'checkpoint', 'current', {
    context: 3,
  });
  let additions = 0;
  let deletions = 0;
  for (const hunk of patch.hunks) {
    for (const line of hunk.lines) {
      if (line.startsWith('+')) additions++;
      if (line.startsWith('-')) deletions++;
    }
  }
  return { path, status, patch: formatPatch(patch), additions, deletions };
}
