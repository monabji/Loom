import { promises as fs } from 'node:fs';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';

const retryable = new Set(['EPERM', 'EACCES', 'EBUSY', 'ENOTEMPTY']);

/**
 * Windows often reports EPERM/EBUSY when an antivirus scanner or another
 * application holds a target open during an atomic replace. Retry briefly
 * before surfacing the failure; Linux simply succeeds on the first attempt.
 */
export async function renameWithRetry(from: string, to: string): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    try {
      await fs.rename(from, to);
      return;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code ?? '';
      if (!retryable.has(code) || attempt >= 4) throw error;
      await new Promise((resolve) => setTimeout(resolve, 25 * 2 ** attempt));
    }
  }
}

/** Write bytes to a same-directory temp file, fsync, then replace atomically. */
export async function atomicReplace(
  target: string,
  bytes: Uint8Array,
  prefix: string,
  mode = 0o600,
): Promise<void> {
  const directory = dirname(target);
  const temp = join(directory, `${prefix}${randomUUID()}`);
  try {
    const handle = await fs.open(temp, 'wx', mode);
    try {
      await handle.writeFile(bytes);
      await handle.sync();
    } finally {
      await handle.close();
    }
    await renameWithRetry(temp, target);
    try {
      const folder = await fs.open(directory, 'r');
      try {
        await folder.sync();
      } finally {
        await folder.close();
      }
    } catch {
      /* Directory fsync is not supported on every platform/file system. */
    }
  } finally {
    await fs.rm(temp, { force: true }).catch(() => undefined);
  }
}
