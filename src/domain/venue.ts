import { templateById, type TemplateDefinition, type TemplateFile } from './templates';

export type VenueSwitch = {
  path: string;
  expected: string;
  next: string;
  notes: string[];
};
export type VenueFiles = { path: string; text: string }[];
export type VenueBlocker = {
  id: 'source' | 'documentclass' | 'document';
  label: string;
  detail: string;
};
export type VenueSwitchPlan = {
  template: TemplateDefinition;
  path: string | null;
  blockers: VenueBlocker[];
  brief: string;
};

function mainFile(files: VenueFiles): VenueFiles[number] | null {
  return (
    files.find((file) => file.path === 'main.tex') ??
    files.find((file) => file.path.endsWith('.tex')) ??
    null
  );
}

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

function venueBrief(
  template: TemplateDefinition,
  main: VenueFiles[number] | null,
  blockers: VenueBlocker[],
): string {
  const classLine = documentclass(template);
  const packages = usepackages(template);
  const requirements = template.compliance.slice(0, 20);
  const problem = blockers.length
    ? `Loom's one-click switch is blocked because:\n${blockers
        .map((blocker) => `- ${blocker.label}: ${blocker.detail}`)
        .join('\n')}`
    : 'Loom prepared the switch, but venue-specific front matter still needs work.';
  return [
    `Complete the venue switch to ${template.name} (${template.venue}) for this manuscript.`,
    problem,
    main
      ? `Main file: ${main.path}`
      : 'No main .tex file was found. Create one or choose the manuscript entry point before applying the switch.',
    `Engine: ${template.engine}`,
    `Bibliography tool: ${template.bibliography}`,
    classLine ? `Document class: ${classLine}` : 'Document class: keep the current standard class.',
    packages.length
      ? `Packages to add if absent:\n${packages.map((line) => `- ${line}`).join('\n')}`
      : 'Packages: none are required beyond the current preamble.',
    requirements.length
      ? `Venue requirements to satisfy:\n${requirements.map((item) => `- ${item}`).join('\n')}`
      : '',
    [
      'Work in the current project:',
      '1. Inspect the manuscript and the files it includes before editing. Keep the scientific content, section files, citations, figures and references intact.',
      '2. Add the missing document structure and apply the document class and packages above. Preserve every existing paragraph and do not reflow prose.',
      '3. Complete the venue front matter (title and author block, abstract, keywords or index terms, declarations and bibliography style). Use only data already present in the manuscript. Do not invent authors, affiliations, results, references or acknowledgements; mark genuine gaps with a "% TODO:" comment for me to fill.',
      '4. Fix any compile errors caused by the switch, build the PDF, and confirm it succeeds.',
      '5. Explain every change and list anything you could not complete. A checkpoint can restore the previous version if the result is wrong.',
    ].join('\n'),
  ]
    .filter(Boolean)
    .join('\n\n');
}

/**
 * Inspect what a venue switch needs before it can run. When the source is missing
 * a document class or body, the returned brief can be handed to the assistant so
 * it can fill the gaps and finish the switch without inventing manuscript data.
 */
export function venueSwitchPlan(files: VenueFiles, templateId: string): VenueSwitchPlan {
  const template = templateById(templateId);
  if (!template) throw new Error('That venue template is not available.');
  const main = mainFile(files);
  const blockers: VenueBlocker[] = [];
  if (!main) {
    blockers.push({
      id: 'source',
      label: 'No main LaTeX file',
      detail: 'Add a main .tex file (or another .tex file) that contains the manuscript.',
    });
  } else {
    if (!/^[ \t]*\\documentclass.*$/m.test(main.text)) {
      blockers.push({
        id: 'documentclass',
        label: 'No document class',
        detail: `Add ${documentclass(template) ?? '\\documentclass{article}'} to ${main.path}.`,
      });
    }
    if (!main.text.includes('\\begin{document}')) {
      blockers.push({
        id: 'document',
        label: 'No document body',
        detail: `Wrap the manuscript in \\begin{document} … \\end{document} in ${main.path}.`,
      });
    }
  }
  return {
    template,
    path: main?.path ?? null,
    blockers,
    brief: venueBrief(template, main, blockers),
  };
}

/**
 * Propose a venue switch on main.tex. The body is never reflowed. Loom changes the
 * document class, adds missing template packages and leaves a review note for the
 * author block, abstract environment and venue-specific front matter.
 */
export function switchVenue(files: VenueFiles, templateId: string): VenueSwitch {
  const template = templateById(templateId);
  if (!template) throw new Error('That venue template is not available.');
  const main = mainFile(files);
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
