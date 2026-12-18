import { pathToFileURL } from 'node:url';

export function rendererEntry(file: string, packaged: boolean, developmentUrl?: string): string {
  return (!packaged && developmentUrl) || pathToFileURL(file).href;
}

// Permit two replacements per minute. A later unrelated crash gets a fresh budget.
export function rendererRecovery() {
  let attempts: number[] = [];
  return (now: number) => {
    attempts = attempts.filter((time) => now - time < 60_000);
    if (attempts.length >= 2) return false;
    attempts.push(now);
    return true;
  };
}
