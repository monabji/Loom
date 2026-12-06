import { Zip, ZipDeflate } from 'fflate';
import type { BuildManifest, ManuscriptComment } from '../../contracts/manuscript';
import type { CheckpointKind } from '../../contracts/history';
import type { ProjectService } from '../project/projects';

const LIMIT = 128 * 1024 * 1024;
type Entry = { path: string; bytes: Uint8Array };
type ExportedCheckpoint = {
  id: string;
  kind: CheckpointKind;
  label: string;
  createdAt: number;
  fileCount: number;
  bytes: number;
  digest: string;
  files: Array<{ path: string; hash: string; size: number }>;
};

export class PortableService {
  constructor(private projects: ProjectService) {}
  async archive(
    projectId: string,
    manifest: BuildManifest,
    comments: ManuscriptComment[],
  ): Promise<{ bytes: Uint8Array; filename: string; checkpoints: number }> {
    const name = this.projects.snapshot().name || 'paper';
    const current = await this.projects.agentFiles(projectId);
    const entries: Entry[] = [];
    let expanded = 0;
    const add = (path: string, bytes: Uint8Array) => {
      if (expanded + bytes.byteLength > LIMIT)
        throw new Error(
          'The portable archive exceeds the 128 MiB limit. Export source only instead.',
        );
      expanded += bytes.byteLength;
      entries.push({ path, bytes });
    };
    for (const [path, bytes] of current) {
      if (/^\.(?:git|loom)\//.test(path) || path.includes('/.git/') || path === 'loom.build.json')
        continue;
      add(`paper/${path}`, bytes);
    }
    const settings = this.projects.buildContext(projectId).settings;
    add('.loom/manifest.json', Buffer.from(JSON.stringify(manifest, null, 2), 'utf8'));
    add(
      '.loom/review.json',
      Buffer.from(JSON.stringify({ version: 1, project: name, comments }, null, 2), 'utf8'),
    );
    if (settings)
      add(
        '.loom/build-settings.json',
        Buffer.from(JSON.stringify({ version: 1, settings }, null, 2), 'utf8'),
      );
    const exported: ExportedCheckpoint[] = [];
    const blobs = new Map<string, Uint8Array>();
    for (const checkpoint of this.projects.historyList(projectId).slice(0, 50)) {
      const files = this.projects
        .historyFiles(projectId, checkpoint.id)
        .map((file) => ({ path: file.path, hash: file.hash, size: file.size }));
      const unique = files.filter((file) => !blobs.has(file.hash));
      let size = 0;
      for (const file of unique) size += file.size;
      if (expanded + size > LIMIT) break;
      for (const file of unique) {
        const bytes = await this.projects.historyBlob(file.hash);
        blobs.set(file.hash, bytes);
        add(`history/blobs/${file.hash}`, bytes);
      }
      exported.push({
        id: checkpoint.id,
        kind: checkpoint.kind,
        label: checkpoint.label,
        createdAt: checkpoint.createdAt,
        fileCount: checkpoint.fileCount,
        bytes: checkpoint.bytes,
        digest: checkpoint.digest,
        files,
      });
    }
    add(
      '.loom/checkpoints.json',
      Buffer.from(
        JSON.stringify(
          {
            version: 1,
            project: name,
            exportedAt: new Date().toISOString(),
            checkpoints: exported,
            note: 'Checkpoint blobs are content-addressed under history/blobs. Restore a file by copying the blob at its hash to the recorded path.',
          },
          null,
          2,
        ),
        'utf8',
      ),
    );
    add(
      'EXIT.md',
      Buffer.from(
        `# Portable Loom archive\n\nThis archive contains an ordinary LaTeX project under \`paper/\`.\n\n- \`paper/\` is the complete manuscript and can be opened by any LaTeX editor.\n- \`.loom/manifest.json\` records the tools and package versions used for the last build.\n- \`.loom/review.json\` contains review comments.\n- \`.loom/checkpoints.json\` describes the exported version history; file contents are under \`history/blobs/\` by SHA-256.\n- \`.loom/build-settings.json\` records build settings.\n\nNo account, Loom database or cloud service is required to keep working.\n`,
        'utf8',
      ),
    );
    const bytes = zip(entries);
    const date = new Date().toISOString().slice(0, 10);
    return {
      bytes,
      filename: `${safe(name)}-loom-portable-${date}.zip`,
      checkpoints: exported.length,
    };
  }
}

function safe(value: string): string {
  return (
    value
      .normalize('NFKD')
      .replace(/[^A-Za-z0-9._-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'paper'
  );
}

function zip(entries: Entry[]): Uint8Array<ArrayBuffer> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  const archive = new Zip((error, chunk) => {
    if (error) throw error;
    size += chunk.byteLength;
    if (size > LIMIT) throw new Error('The portable archive is larger than the 128 MiB limit.');
    chunks.push(chunk);
  });
  for (const entry of entries) {
    const file = new ZipDeflate(entry.path, { level: 6 });
    archive.add(file);
    file.push(entry.bytes, true);
  }
  archive.end();
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}
