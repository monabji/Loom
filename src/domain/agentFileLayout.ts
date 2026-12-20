import type { ProjectSnapshot } from '../contracts/project';

const directories = {
  sections: ['chapters', 'parts', 'content'],
  appendices: ['appendix', 'supplement', 'supplements'],
  figures: ['figs', 'images', 'graphics', 'diagrams', 'plots'],
  tables: ['tabs'],
  references: ['refs', 'bibliography', 'bib', 'literature'],
  data: ['datasets'],
  scripts: ['code', 'analysis'],
  notes: ['docs', 'drafts'],
  assets: ['resources'],
};
type Category = keyof typeof directories;
type Paper = Pick<ProjectSnapshot, 'folders' | 'files'>;

export function agentFolders(paper: Paper) {
  const existing = new Map((paper.folders ?? []).map((name) => [name.toLowerCase(), name]));
  const occupied = new Set(paper.files.filter((f) => !f.deleted).map((f) => f.path.toLowerCase()));
  const layout = {} as Record<Category, string>;
  for (const key of Object.keys(directories) as Category[]) {
    const choices = [key, ...directories[key]];
    const match = choices.find((name) => existing.has(name));
    layout[key] = match
      ? existing.get(match)!
      : (choices.find((name) => !occupied.has(name)) ?? key);
  }
  return layout;
}

function category(path: string, text: string): Category | undefined {
  if (
    /^(?:readme|license|changelog|makefile|latexmkrc)(?:\.|$)|^(?:main|paper|manuscript)\.(?:tex|ltx)$/i.test(
      path,
    ) ||
    /^(?:\.|loom\.build\.json$)|\.(?:sty|cls|bst|clo|cfg|def|bbx|cbx|latexmkrc)$/i.test(path)
  )
    return;
  if (/\.(?:tex|ltx)$/i.test(path)) {
    if (/\\document(?:class|style)\b/.test(text)) return;
    if (/^(?:appendix|supplement)|\\appendix\b/i.test(path + '\n' + text)) return 'appendices';
    if (/\\(?:section|chapter|part)\b/.test(text)) return 'sections';
    if (
      /\\begin\{(?:figure\*?|tikzpicture|axis)\}/i.test(text) ||
      /^(?:fig(?:ure)?|plot|diagram)[-_.\d]/i.test(path)
    )
      return 'figures';
    if (/\\begin\{(?:table\*?|tabular|longtable)\}/.test(text) || /^table[-_.\d]/i.test(path))
      return 'tables';
    return 'sections';
  }
  if (/\.(?:bib|ris|enw|pdf)$/i.test(path)) return 'references';
  if (/\.(?:tikz|pgf|svg|png|jpe?g|eps|webp)$/i.test(path)) return 'figures';
  if (/\.(?:csv|tsv|jsonl?|dat|xlsx?|parquet|xml)$/i.test(path)) return 'data';
  if (/\.(?:py|r|jl|ipynb|sh|m|js|ts|do)$/i.test(path)) return 'scripts';
  if (/\.(?:md|txt|rst|org|docx?)$/i.test(path)) return 'notes';
  return 'assets';
}

export function agentCreatePath(paper: Paper, path: string, text: string) {
  if (
    path.includes('/') ||
    paper.files.some((f) => f.path === path) ||
    paper.folders?.includes(path)
  )
    return path;
  const key = category(path, text);
  return key ? agentFolders(paper)[key] + '/' + path : path;
}

export function agentLayoutInstructions(paper: Paper, toolsAvailable: boolean) {
  return (
    'Organize every new file, including native writes. Reuse the paper’s existing structure. Default folders by purpose are ' +
    JSON.stringify(agentFolders(paper)) +
    '. Keep the main manuscript, build configuration and required support files at the root. Use concise descriptive lowercase hyphenated filenames matching local conventions. Keep temporary files outside the project. Respect explicit author paths and existing references. Never reorganize existing files without permission.' +
    (toolsAvailable
      ? ' When using paper_create_file, use its returned createdPath in all includes, citations and asset links. Use exactPath for required root paths.'
      : '')
  );
}
