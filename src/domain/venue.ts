import { templateById, type TemplateDefinition, type TemplateFile } from './templates';

export type VenueSwitch = {
  path: string;
  expected: string;
  next: string;
  notes: string[];
};
export type VenueFiles = { path: string; text: string }[];

function mainSource(template: TemplateDefinition): string {
  return template.files.find((file) => file.path === 'main.tex')?.text ?? '';
}

function usepackages(template: TemplateDefinition): string[] {
  const source = mainSource(template);
  return [...source.matchAll(/^\\usepackage(?:\[[^\]]*\])?\{[^{}]+\}.*$/gm)].map((match) =>
    match[0].trim(),
  );
}

function documentclass(template: TemplateDefinition): string | null {
  return /^[ \t]*\\documentclass.*$/m.exec(mainSource(template))?.[0]?.trim() ?? null;
}

/**
 * Propose a venue switch on main.tex. The body is never reflowed. Loom changes the
 * document class, adds missing template packages and leaves a review note for the
 * author block, abstract environment and venue-specific front matter.
 */
export function switchVenue(files: VenueFiles, templateId: string): VenueSwitch {
  const template = templateById(templateId);
  if (!template) throw new Error('That venue template is not available.');
  const main =
    files.find((file) => file.path === 'main.tex') ??
    files.find((file) => file.path.endsWith('.tex'));
  if (!main) throw new Error('Open a project with a main .tex document first.');
  const classLine = documentclass(template);
  const notes: string[] = [];
  let next = main.text;
  if (classLine) {
    const current = /^[ \t]*\\documentclass.*$/m.exec(next);
    if (!current) throw new Error(`No \\documentclass was found in ${main.path}.`);
    if (current[0].trim() !== classLine) {
      next = next.replace(current[0], classLine);
      notes.push(`Document class changed to ${classLine}.`);
    }
  } else {
    notes.push('This venue uses the standard article class; keep the current class.');
  }
  const begin = next.indexOf('\\begin{document}');
  if (begin < 0) throw new Error(`No \\begin{document} was found in ${main.path}.`);
  const preamble = next.slice(0, begin);
  const missing = usepackages(template).filter((line) => !preamble.includes(line));
  if (missing.length) {
    const insertion = missing.join('\n');
    next = next.slice(0, begin) + insertion + '\n' + next.slice(begin);
    notes.push(
      `Added ${missing.length} package line(s): ${missing.map((line) => line.replace(/^\\usepackage(?:\[[^\]]*\])?/, '')).join(' ')}`,
    );
  }
  const checklist = [
    `% ---------------------------------------------------------------------------`,
    `% Loom venue switch: ${template.name} (${template.venue})`,
    `% Review before compiling:`,
    ...template.compliance.map((item) => `% - ${item}`),
    ...notes.map((note) => `% - ${note}`),
    `% The body was preserved. Author blocks, abstracts, keywords and declarations may`,
    `% still need venue-specific formatting. A checkpoint was written before applying.`,
    `% ---------------------------------------------------------------------------`,
  ].join('\n');
  const afterDocumentClass = /^[ \t]*\\documentclass.*$/m.exec(next);
  if (afterDocumentClass) {
    const end = (afterDocumentClass.index ?? 0) + afterDocumentClass[0].length;
    next = next.slice(0, end) + '\n' + checklist + next.slice(end);
  }
  notes.push(`Review the ${template.venue} compliance checklist before submission.`);
  return { path: main.path, expected: main.text, next, notes };
}

export function templatePreambleFiles(templateId: string): TemplateFile[] {
  const template = templateById(templateId);
  return template ? template.files.filter((file) => file.path.endsWith('.bib')) : [];
}
