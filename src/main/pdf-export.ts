import { promises as fs } from 'node:fs';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { atomicReplace } from '../fs-atomic';

/** Native-picker destination only. Atomic replacement never writes through a link. */
export async function writePdfExport(
  destination: string,
  bytes: Uint8Array,
  project: { root: string; paths: string[] },
): Promise<void> {
  if (extname(destination).toLowerCase() !== '.pdf')
    throw new Error('Choose a .pdf filename for the export.');
  const directory = await fs.realpath(dirname(destination));
  const target = join(directory, basename(destination));
  if (project.paths.some((path) => resolve(project.root, path) === target))
    throw new Error(
      'This destination is a project input. Choose a new PDF filename or a location outside the project.',
    );
  try {
    if ((await fs.lstat(target)).isSymbolicLink())
      throw new Error('Choose a regular PDF destination, not a symbolic link.');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  // Replace the directory entry rather than truncating the old inode. An external
  // hard link to manuscript source is detached, leaving the source bytes intact.
  await atomicReplace(target, bytes, '.loom-pdf-');
}
