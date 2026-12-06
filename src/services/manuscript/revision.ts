import { createTwoFilesPatch } from 'diff';
import type { RevisionReport } from '../../contracts/manuscript';
import { normalizeNewlines } from '../../domain/newlines';
import type { BuildService } from '../latex/builds';
import type { ProjectService } from '../project/projects';

export class RevisionService {
  constructor(
    private projects: ProjectService,
    private builds: BuildService,
  ) {}

  async report(projectId: string, checkpointId: string): Promise<RevisionReport> {
    const checkpoint = this.projects.historyCheckpoint(projectId, checkpointId);
    const checkpointFiles = this.projects.historyFiles(projectId, checkpointId);
    const context = this.projects.buildContext(projectId);
    const current = new Map(
      context.files.filter((file) => file.text !== null).map((file) => [file.path, file]),
    );
    const checkpointPaths = new Set(checkpointFiles.map((file) => file.path));
    const files: RevisionReport['files'] = [];
    for (const file of checkpointFiles) {
      if (files.length >= 200) break;
      if (!file.path.match(/\.(?:tex|bib|cls|sty|md|txt)$/i)) continue;
      const now = current.get(file.path);
      if (!now) {
        const patch = createTwoFilesPatch(
          `a/${file.path}`,
          `b/${file.path}`,
          '',
          '',
          checkpoint.label,
          'current',
        );
        // Read the removed text through the public diff path.
        const diff = await this.projects
          .historyDiff(projectId, checkpointId, file.path)
          .catch(() => null);
        const text = diff?.text ?? patch;
        files.push({
          path: file.path,
          status: 'removed',
          additions: 0,
          deletions: countLines(text, '-'),
          patch: text.slice(0, 100_000),
        });
        continue;
      }
      // Text revisions are SHA-256 content hashes on both sides.
      if (now.revision === file.hash) continue;
      const diff = await this.projects
        .historyDiff(projectId, checkpointId, file.path)
        .catch(() => null);
      if (!diff || diff.binary) continue;
      files.push({
        path: file.path,
        status: 'modified',
        additions: countLines(diff.text, '+'),
        deletions: countLines(diff.text, '-'),
        patch: diff.text.slice(0, 100_000),
      });
      if (files.length >= 200) break;
    }
    for (const file of context.files) {
      if (checkpointPaths.has(file.path) || file.text === null) continue;
      if (!file.path.match(/\.(?:tex|bib|cls|sty|md|txt)$/i)) continue;
      const patch = createTwoFilesPatch(
        `a/${file.path}`,
        `b/${file.path}`,
        '',
        file.text,
        checkpoint.label,
        'current',
      );
      files.push({
        path: file.path,
        status: 'added',
        additions: countLines(patch, '+'),
        deletions: 0,
        patch: patch.slice(0, 100_000),
      });
      if (files.length >= 200) break;
    }
    const tool = this.builds.tool('latexdiff');
    return {
      kind: 'revision',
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

function countLines(patch: string, prefix: '+' | '-'): number {
  let count = 0;
  for (const line of patch.split('\n'))
    if (line.startsWith(prefix) && !line.startsWith(prefix + prefix + prefix)) count++;
  return count;
}
