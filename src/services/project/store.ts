import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathMatch, textMatches } from '../../domain/search';
import type { SearchHit } from '../../contracts/project';
export class MetadataStore {
  readonly db: DatabaseSync;
  constructor(readonly directory: string) {
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    this.db = new DatabaseSync(join(directory, 'metadata.sqlite'));
    this.db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;');
    const version = (this.db.prepare('PRAGMA user_version').get() as { user_version: number })
      .user_version;
    if (version > 3) {
      this.db.close();
      throw new Error('This metadata database needs a newer Loom version.');
    }
    if (version === 0)
      this.db.exec(
        'BEGIN; CREATE TABLE projects (path TEXT PRIMARY KEY, value TEXT NOT NULL); CREATE TABLE preferences (key TEXT PRIMARY KEY, value TEXT NOT NULL); PRAGMA user_version=1; COMMIT;',
      );
    if (version < 2)
      this.db.exec(
        'BEGIN; CREATE TABLE file_index (project TEXT NOT NULL, id TEXT NOT NULL, path TEXT NOT NULL, content TEXT NOT NULL, PRIMARY KEY(project,id)); CREATE INDEX file_index_project ON file_index(project); PRAGMA user_version=2; COMMIT;',
      );
    if (version < 3)
      this.db.exec(`
      BEGIN;
      CREATE TABLE project_library (path TEXT PRIMARY KEY, id TEXT NOT NULL, name TEXT NOT NULL, last_opened REAL NOT NULL);
      INSERT INTO project_library SELECT path, json_extract(value,'$.id'), json_extract(value,'$.name'), 0
      FROM projects WHERE json_valid(value) AND json_type(value,'$.id')='text' AND json_type(value,'$.name')='text';
      PRAGMA user_version=3; COMMIT;
    `);
  }
  rememberProject(path: string, id: string, name: string): void {
    this.db
      .prepare(
        'INSERT INTO project_library VALUES (?,?,?,?) ON CONFLICT(path) DO UPDATE SET id=excluded.id,name=excluded.name,last_opened=excluded.last_opened',
      )
      .run(path, id, name, Date.now());
  }
  recentProjects(): Array<{ path: string; id: string; name: string; lastOpened: number }> {
    return this.db
      .prepare(
        'SELECT path,id,name,last_opened AS lastOpened FROM project_library ORDER BY last_opened DESC,path',
      )
      .all() as Array<{ path: string; id: string; name: string; lastOpened: number }>;
  }
  moveProject(oldPath: string, newPath: string, id: string, name: string, value: string): void {
    this.db.exec('BEGIN');
    try {
      this.db
        .prepare('UPDATE projects SET path=?, value=? WHERE path=?')
        .run(newPath, value, oldPath);
      this.db
        .prepare('UPDATE project_library SET path=?,name=? WHERE path=? AND id=?')
        .run(newPath, name, oldPath, id);
      this.db.prepare('UPDATE file_index SET project=? WHERE project=?').run(newPath, oldPath);
      if (this.get('lastProject') === oldPath) this.set('lastProject', newPath);
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }
  forgetProject(path: string, id: string): void {
    this.db.exec('BEGIN');
    try {
      this.db.prepare('DELETE FROM project_library WHERE path=? AND id=?').run(path, id);
      this.db.prepare('DELETE FROM file_index WHERE project=?').run(path);
      this.db.prepare('DELETE FROM projects WHERE path=?').run(path);
      if (this.get('lastProject') === path) this.set('lastProject', '');
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }
  index(project: string, files: Array<{ id: string; path: string; content: string }>): void {
    const rows = this.db
      .prepare('SELECT id,path,content FROM file_index WHERE project=?')
      .all(project) as Array<{ id: string; path: string; content: string }>;
    const existing = new Map(rows.map((row) => [row.id, row]));
    const desired = new Map(files.map((file) => [file.id, file]));
    // Diff first: a single checklist file edit must not rewrite every document
    // in the search index. Deletes and upserts touch only changed rows.
    const removed: string[] = [];
    for (const row of rows) {
      const file = desired.get(row.id);
      if (!file || file.path !== row.path || file.content !== row.content) removed.push(row.id);
    }
    const changed = files.filter((file) => {
      const row = existing.get(file.id);
      return !row || row.path !== file.path || row.content !== file.content;
    });
    if (!removed.length && !changed.length) return;
    this.db.exec('BEGIN');
    try {
      const remove = this.db.prepare('DELETE FROM file_index WHERE project=? AND id=?');
      for (const id of removed) remove.run(project, id);
      const upsert = this.db.prepare(
        'INSERT INTO file_index (project,id,path,content) VALUES (?,?,?,?) ON CONFLICT(project,id) DO UPDATE SET path=excluded.path,content=excluded.content',
      );
      for (const file of changed) upsert.run(project, file.id, file.path, file.content);
      this.db.exec('COMMIT');
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }
  /** Upsert only the supplied rows; used by the live edit path. */
  indexFiles(project: string, files: Array<{ id: string; path: string; content: string }>): void {
    if (!files.length) return;
    this.db.exec('BEGIN');
    try {
      const upsert = this.db.prepare(
        'INSERT INTO file_index (project,id,path,content) VALUES (?,?,?,?) ON CONFLICT(project,id) DO UPDATE SET path=excluded.path,content=excluded.content',
      );
      for (const file of files) upsert.run(project, file.id, file.path, file.content);
      this.db.exec('COMMIT');
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }

  removeIndexFiles(project: string, ids: string[]): void {
    if (!ids.length) return;
    this.db.exec('BEGIN');
    try {
      const remove = this.db.prepare('DELETE FROM file_index WHERE project=? AND id=?');
      for (const id of ids) remove.run(project, id);
      this.db.exec('COMMIT');
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }

  paperExcerpt(project: string): string | undefined {
    const row = this.db
      .prepare(
        `
      SELECT path, substr(content,1,16000) AS source FROM file_index
      WHERE project=? AND path LIKE '%.tex' AND length(content)>0
      ORDER BY instr(substr(content,1,16000),'\\begin{document}')>0 DESC,
        lower(path)='main.tex' DESC, length(path),path LIMIT 1
    `,
      )
      .get(project) as { path: string; source: string } | undefined;
    if (!row) return;
    const source = row.source.replace(/%[^\n]*/g, '');
    const title = source.match(/\\title\s*\{([^{}]*)\}/)?.[1] ?? '';
    const body = source.split('\\begin{document}').pop() ?? '';
    const clean = (text: string) =>
      text
        .replace(/\\(?:begin|end|label|includegraphics|input|include)\s*\{[^}]*\}/g, ' ')
        .replace(/\\[a-zA-Z]+\*?(?:\[[^\]]*\])?|[{}$]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
    return (clean(title).slice(0, 140) + '\n' + clean(body)).slice(0, 2400);
  }
  indexCount(project: string): number {
    return (
      this.db.prepare('SELECT COUNT(*) AS n FROM file_index WHERE project=?').get(project) as {
        n: number;
      }
    ).n;
  }

  /** Includes direct same-connection writes, so a cleared derived index is repaired. */
  changeCount(): number {
    return (this.db.prepare('SELECT total_changes() AS n').get() as { n: number }).n;
  }
  search(project: string, query: string): string[] {
    return [...new Set(this.hits(project, query).map((hit) => hit.fileId))];
  }
  hits(project: string, query: string): SearchHit[] {
    if (!query.trim() || query.length > 500) return [];
    let result: Array<SearchHit & { score: number }> = [];
    const rows = this.db
      .prepare('SELECT id,path,content FROM file_index WHERE project=? ORDER BY path LIMIT 2000')
      .iterate(project);
    for (const entry of rows) {
      const row = entry as { id: string; path: string; content: string };
      const filename = pathMatch(row.path, query);
      if (filename)
        result.push({
          fileId: row.id,
          path: row.path,
          kind: 'path',
          line: 1,
          offset: 0,
          length: 0,
          snippet: 'Filename match',
          ranges: [],
          pathRanges: filename.ranges,
          approximate: filename.approximate,
          score: filename.score,
        });
      let newlines: number[] | undefined;
      const lineAt = (offset: number) => {
        if (!newlines) {
          newlines = [];
          for (let i = 0; i < row.content.length; i++)
            if (row.content.charCodeAt(i) === 10) newlines.push(i);
        }
        let low = 0;
        let high = newlines.length;
        while (low < high) {
          const middle = (low + high) >> 1;
          if (newlines[middle] < offset) low = middle + 1;
          else high = middle;
        }
        return low + 1;
      };
      for (const match of textMatches(row.content, query)) {
        const lineStart = row.content.lastIndexOf('\n', match.from - 1) + 1;
        const from = Math.max(lineStart, match.from - 60);
        const newline = row.content.indexOf('\n', match.from);
        const to = Math.min(from + 200, newline < 0 ? row.content.length : newline);
        const prefix = from > lineStart ? '…' : '';
        const suffix = to < (newline < 0 ? row.content.length : newline) ? '…' : '';
        result.push({
          fileId: row.id,
          path: row.path,
          kind: 'content',
          line: lineAt(match.from),
          offset: match.from,
          length: match.to - match.from,
          snippet: prefix + row.content.slice(from, to) + suffix,
          ranges: match.ranges
            .filter((range) => range.from < to && range.to > from)
            .map((range) => ({
              from: Math.max(range.from, from) - from + prefix.length,
              to: Math.min(range.to, to) - from + prefix.length,
            })),
          pathRanges: [],
          approximate: match.approximate,
          score: match.score,
        });
      }
    }
    // Sort once after every file has contributed, not once per row.
    result.sort((a, b) => a.score - b.score || a.path.localeCompare(b.path) || a.offset - b.offset);
    if (result.length > 200) result.length = 200;
    return result.map(({ score: _score, ...hit }) => hit);
  }
  get(key: string): string | null {
    return (
      (
        this.db.prepare('SELECT value FROM preferences WHERE key=?').get(key) as
          { value: string } | undefined
      )?.value ?? null
    );
  }
  set(key: string, value: string): void {
    this.db.prepare('INSERT OR REPLACE INTO preferences VALUES (?,?)').run(key, value);
  }
  load(path: string): string | null {
    return (
      (
        this.db.prepare('SELECT value FROM projects WHERE path=?').get(path) as
          { value: string } | undefined
      )?.value ?? null
    );
  }
  save(path: string, value: string): void {
    this.db
      .prepare(
        'INSERT INTO projects VALUES (?,?) ON CONFLICT(path) DO UPDATE SET value=excluded.value WHERE projects.value<>excluded.value',
      )
      .run(path, value);
  }
  close(): void {
    this.db.close();
  }
}
