import * as Y from 'yjs';

export type LineEnding = '\n' | '\r\n';

/** Canonical text is LF; disk encoding is a separate file property. */
export const normalizeNewlines = (text: string): string => text.replace(/\r\n?/g, '\n');

/** Files with mixed or lone carriage returns are kept verbatim until edited. */
export const hasLoneCarriageReturn = (text: string): boolean =>
  text.replace(/\r\n/g, '').includes('\r');

export function detectLineEnding(text: string): LineEnding {
  if (!text.includes('\r\n')) return '\n';
  // Any line break that is not part of a CRLF pair makes the file mixed.
  const remaining = text.replace(/\r\n/g, '');
  return remaining.includes('\r') || remaining.includes('\n') ? '\n' : '\r\n';
}

export function encodeNewlines(text: string, eol: LineEnding): string {
  const normalized = normalizeNewlines(text);
  return eol === '\n' ? normalized : normalized.replace(/\n/g, '\r\n');
}

/**
 * Migrate legacy CRLF Y.Text state by deleting only the `\r` characters in
 * CRLF pairs. Both the service and the renderer may run this independently on
 * copies that share Yjs item IDs; deleting the same items is idempotent and
 * cannot duplicate the document the way a full delete/insert replacement can.
 * Mixed or lone-carriage-return files are left unchanged.
 */
export function migrateCrlfText(text: Y.Text): boolean {
  const raw = text.toString();
  if (hasLoneCarriageReturn(raw)) return false;
  const positions: number[] = [];
  for (let index = raw.length - 2; index >= 0; index--)
    if (raw[index] === '\r' && raw[index + 1] === '\n') positions.push(index);
  if (!positions.length) return false;
  text.doc!.transact(() => {
    for (const position of positions) text.delete(position, 1);
  }, 'migration');
  return true;
}
