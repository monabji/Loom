import { promises as fs } from 'node:fs';
import { basename, dirname, extname, isAbsolute, relative, sep, join } from 'node:path';
import { atomicReplace } from '../fs-atomic';

export async function writeSourceExport(
  destination: string,
  bytes: Uint8Array,
  project: { root: string; paths: string[] },
) {
  return writeProjectExport(destination, bytes, project.root, ['zip']);
}

export async function writeProjectExport(
  destination: string,
  bytes: Uint8Array,
  root: string,
  extensions: string[],
) {
  if (!extensions.includes(extname(destination).slice(1).toLowerCase()))
    throw new Error(`Choose a .${extensions.join(' or .')} filename for the export.`);
  const directory = await fs.realpath(dirname(destination));
  const target = join(directory, basename(destination));
  const projectRoot = await fs.realpath(root);
  const inside = relative(projectRoot, target);
  if (inside !== '..' && !inside.startsWith('..' + sep) && !isAbsolute(inside))
    throw new Error('Save the export outside the project folder.');
  try {
    if (!(await fs.lstat(target)).isFile())
      throw new Error('Choose a regular file destination, not a symbolic link.');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  await atomicReplace(target, bytes, '.loom-source-');
}
