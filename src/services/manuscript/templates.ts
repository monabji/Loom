import { promises as fs } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import type { ProjectSnapshot } from '../../contracts/project';
import { relativePath } from '../../contracts/project';
import type { BuildService } from '../latex/builds';
import type { ProjectService } from '../project/projects';
import { runTool, latexEnvironment } from '../latex/tools';
import { templateById, templateMetadata, type TemplateMetadata } from '../../domain/templates';
import { defaultBuildSettings } from '../../contracts/latex';

export class TemplateService {
  constructor(
    private projects: ProjectService,
    private builds: BuildService,
  ) {}
  list(): TemplateMetadata[] {
    return templateMetadata();
  }
  async availableClass(classFile: string | null): Promise<{ available: boolean; detail: string }> {
    await this.builds.detect();
    if (!classFile) return { available: true, detail: 'No external class is required.' };
    const tool = this.builds.tool('kpsewhich');
    if (!tool?.available || !tool.executable)
      return {
        available: false,
        detail: `Install ${classFile} from CTAN and make kpsewhich available to verify it.`,
      };
    try {
      const result = await runTool(tool.executable, [classFile], {
        timeoutMs: 10_000,
        env: latexEnvironment(),
      });
      const found = result.code === 0 && !!result.output.trim();
      return {
        available: found,
        detail: found
          ? `${classFile} is installed (${result.output.trim().split('\n')[0]}).`
          : `${classFile} was not found. Install ${classFile} from CTAN or use the publisher's template pack.`,
      };
    } catch {
      return {
        available: false,
        detail: `Could not check ${classFile}. Install it from CTAN if the class is missing.`,
      };
    }
  }
  async create(
    templateId: string,
    destination: string,
  ): Promise<{ project: ProjectSnapshot; warnings: string[] }> {
    const template = templateById(templateId);
    if (!template) throw new Error('That template is not in the gallery.');
    const target = resolve(destination);
    try {
      await fs.lstat(target);
      throw new Error('The destination already exists. Choose a new folder for the project.');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    const warnings: string[] = [];
    const classCheck = await this.availableClass(template.classFile);
    if (!classCheck.available) warnings.push(classCheck.detail);
    if (template.accessibility) {
      const texLive = this.builds
        .toolsSnapshot()
        .filter((tool) => tool.available)
        .map((tool) => tool.version)
        .join('\n');
      if (!/TeX Live 202[5-9]|TeX Live 20[3-9]\d/i.test(texLive))
        warnings.push(
          'The accessible preset needs TeX Live 2025 or newer and LuaLaTeX. Update your TeX distribution before submitting.',
        );
    }
    await fs.mkdir(target, { recursive: false, mode: 0o700 });
    try {
      for (const file of template.files) {
        const path = relativePath.parse(file.path);
        const full = resolve(target, path);
        const inside = relative(target, full);
        if (inside.startsWith('..') || isAbsolute(inside))
          throw new Error('Template file escapes the destination.');
        await fs.mkdir(dirname(full), { recursive: true, mode: 0o700 });
        await fs.writeFile(full, file.text, { flag: 'wx', mode: 0o600 });
      }
      const project = await this.projects.open(target);
      const main = project.files.find((file) => file.path === 'main.tex');
      if (main) await this.projects.command({ type: 'root', fileId: main.id });
      await this.projects.configureBuild(
        project.id,
        {
          ...defaultBuildSettings,
          engine: template.engine,
          bibliography: template.bibliography === 'none' ? 'none' : template.bibliography,
          recipe: 'latexmk',
          autoBuild: template.accessibility ? false : true,
          magic: true,
        },
        'human',
      );
      await this.projects.refresh();
      const opened = this.projects.snapshot();
      return { project: opened, warnings };
    } catch (error) {
      await fs.rm(target, { recursive: true, force: true }).catch(() => undefined);
      throw error;
    }
  }
}

export function templateCompliance(
  template: TemplateMetadata,
  source: string,
): Array<{ id: string; label: string; status: 'pass' | 'warn' | 'fail'; detail: string }> {
  const checks: Array<{
    id: string;
    label: string;
    status: 'pass' | 'warn' | 'fail';
    detail: string;
  }> = [];
  const add = (id: string, label: string, status: 'pass' | 'warn' | 'fail', detail: string) =>
    checks.push({ id, label, status, detail });
  const visible = source.replace(/(?<!\\)%[^\n]*/g, (comment) => ' '.repeat(comment.length));
  const documentClass = /\\documentclass(?:\[([^\]]*)\])?\{([^{}]+)\}/.exec(visible);
  const expectedClass = template.classFile?.replace(/\.cls$/i, '');
  const classMatches = !expectedClass || !documentClass || documentClass[2] === expectedClass;
  add(
    'document-class',
    `${template.classFile ?? 'Standard class'} declared`,
    !documentClass ? 'fail' : classMatches ? 'pass' : 'warn',
    documentClass
      ? `\\documentclass${documentClass[1] ? `[${documentClass[1]}]` : ''}{${documentClass[2]}}${classMatches ? '' : ` — expected ${expectedClass}`}`
      : 'No \\documentclass was found.',
  );
  if (template.venue === 'IEEE') {
    add(
      'abstract',
      'Abstract present',
      /\\begin\{abstract\}[\s\S]*?\\end\{abstract\}/.test(visible) ? 'pass' : 'fail',
      'IEEE requires an abstract of 150–250 words.',
    );
    add(
      'index-terms',
      'Index Terms present',
      /\\begin\{IEEEkeywords\}/.test(visible) ? 'pass' : 'warn',
      'Add \\begin{IEEEkeywords}…\\end{IEEEkeywords}.',
    );
  }
  if (template.venue === 'ACM') {
    add(
      'abstract',
      'Abstract present',
      /\\begin\{abstract\}[\s\S]*?\\end\{abstract\}/.test(visible) ? 'pass' : 'fail',
      'ACM requires an abstract.',
    );
    add(
      'keywords',
      'Keywords present',
      /\\keywords\s*\{/.test(visible) ? 'pass' : 'warn',
      'Add \\keywords{…}.',
    );
  }
  if (template.bibliography !== 'none')
    add(
      'bibliography',
      'Bibliography declared',
      /\\(?:bibliography|addbibresource)\s*\{/.test(visible) ? 'pass' : 'warn',
      'Declare a .bib file so references resolve.',
    );
  if (template.accessibility) {
    add(
      'metadata',
      'DocumentMetadata present',
      /\\DocumentMetadata\s*\{/.test(visible) ? 'pass' : 'fail',
      'Accessible PDFs need \\DocumentMetadata before \\documentclass.',
    );
    add(
      'tagging',
      'Tagging enabled',
      /tagging\s*=\s*(?:on|true)\b/i.test(visible) ? 'pass' : 'fail',
      'Add tagging=on.',
    );
    add(
      'alt-text',
      'Figures have alt text',
      [...visible.matchAll(/\\includegraphics(?:\[([^\]]*)\])?\s*\{[^{}]+\}/g)].some(
        (match) => !/\balt\s*=\s*\{/.test(match[1] ?? ''),
      )
        ? 'warn'
        : 'pass',
      'Add alt={…} to every \\includegraphics.',
    );
  }
  add(
    'title-author',
    'Title and author present',
    /\\title\s*\{/.test(visible) && /\\author\*?(?:\s*\[[^\]]*\])?\s*\{/.test(visible)
      ? 'pass'
      : 'warn',
    'A title and author block are expected for a submission.',
  );
  return checks;
}
