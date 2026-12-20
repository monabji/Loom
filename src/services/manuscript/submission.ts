import { promises as fs } from 'node:fs';
import { basename, dirname, join, posix } from 'node:path';
import { createHash } from 'node:crypto';
import { arch, platform, release } from 'node:os';
import { Zip, ZipDeflate } from 'fflate';
import { PDFDocument } from 'pdf-lib';
import type {
  AccessibilityReport,
  BuildManifest,
  SubmissionCheck,
  SubmissionReport,
} from '../../contracts/manuscript';
import { buildManifestSchema } from '../../contracts/manuscript';
import type { BuildService } from '../latex/builds';
import type { ProjectService } from '../project/projects';
import {
  citationCount,
  figureAlternatives,
  lintLatex,
  type LintFile,
} from '../../domain/latexLint';
import { referenceSummary } from '../../domain/referencesQuality';
import { resolveRecipe } from '../../domain/recipes';
import { isSensitivePath } from '../../domain/sensitive';
import { APP_VERSION } from '../../version';
import { runTool, latexEnvironment } from '../latex/tools';

const EXPANDED_LIMIT = 128 * 1024 * 1024;
const COMPRESSED_LIMIT = 64 * 1024 * 1024;
const GENERATED =
  /\.(?:aux|log|out|toc|lof|lot|fls|fdb_latexmk|synctex\.gz|blg|bcf|run\.xml|nav|snm|vrb|xwm|idx|ind|ilg)$/i;
const PRIVATE =
  /(^|\/)(?:\.git|\.loom|\.codex|\.opencode|node_modules|\.ssh|credentials|secrets)(\/|$)|(^|\/)(?:metadata\.sqlite|update-preferences\.json|loom\.build\.json)$/i;

type SourceEntry = { path: string; bytes: Uint8Array };
type Captured = {
  entries: SourceEntry[];
  included: string[];
  excluded: Array<{ path: string; reason: string }>;
  root: string;
  revision: string;
  buildId: string | null;
  buildStale: boolean;
  sourceBytes: number;
  outputDir: string | null;
};

export class SubmissionService {
  constructor(
    private projects: ProjectService,
    private builds: BuildService,
  ) {}

  private async capture(projectId: string, buildId?: string): Promise<Captured> {
    const context = this.projects.buildContext(projectId);
    const retained = this.currentArtifact(projectId, buildId);
    if (buildId && !retained)
      throw new Error('The selected PDF build is unavailable. Refresh checks before exporting.');
    const excluded: Array<{ path: string; reason: string }> = [];
    const entries: SourceEntry[] = [];
    const included: string[] = [];
    let sourceBytes = 0;
    let outputDir: string | null = null;
    let root = context.snapshot.files.find(
      (file) => file.id === context.snapshot.rootId && !file.deleted,
    )?.path;
    let revision = context.snapshot.sourceRevision ?? '';
    let stale = false;
    if (retained) {
      root = retained.stored.record.root;
      revision = retained.stored.record.revision;
      stale = revision !== context.snapshot.sourceRevision;
      outputDir = join(retained.stored.directory, 'output');
      for (const path of retained.stored.paths) {
        if (isSensitivePath(path) || PRIVATE.test(path) || GENERATED.test(path)) {
          excluded.push({ path, reason: 'Private or generated file' });
          continue;
        }
        if (sourcesCount(entries) >= 2000)
          throw new Error('The submission supports at most 2,000 source files.');
        const filePath = join(retained.stored.source, path);
        let bytes: Buffer;
        try {
          bytes = await fs.readFile(filePath);
        } catch {
          excluded.push({ path, reason: 'Unavailable in the build snapshot' });
          continue;
        }
        if (sourceBytes + bytes.byteLength > EXPANDED_LIMIT)
          throw new Error('The submission source exceeds the 128 MiB archive limit.');
        sourceBytes += bytes.byteLength;
        entries.push({ path, bytes });
        included.push(path);
      }
      const bblPath = join(outputDir, basename(root, '.tex') + '.bbl');
      const bbl = await fs.readFile(bblPath).catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') return null;
        throw error;
      });
      if (bbl) {
        const target = posix.join(posix.dirname(root), basename(root, '.tex') + '.bbl');
        const duplicate = entries.findIndex((entry) => entry.path === target);
        if (duplicate >= 0) {
          sourceBytes -= entries[duplicate].bytes.byteLength;
          entries.splice(duplicate, 1);
          included.splice(included.indexOf(target), 1);
        }
        if (sourcesCount(entries) >= 2000)
          throw new Error('The submission supports at most 2,000 source files.');
        sourceBytes += bbl.byteLength;
        if (sourceBytes > EXPANDED_LIMIT)
          throw new Error('The submission source exceeds the 128 MiB archive limit.');
        entries.push({ path: target, bytes: bbl });
        included.push(target);
      }
    } else {
      for (const file of context.files) {
        if (file.text === null && file.diskKind !== 'binary') continue;
        const path = file.path;
        if (isSensitivePath(path) || PRIVATE.test(path) || GENERATED.test(path)) {
          excluded.push({ path, reason: 'Private or generated file' });
          continue;
        }
        let bytes: Buffer;
        try {
          bytes = await fs.readFile(join(context.root, path));
        } catch {
          excluded.push({ path, reason: 'Unreadable file' });
          continue;
        }
        if (sourcesCount(entries) >= 2000)
          throw new Error('The submission supports at most 2,000 source files.');
        if (sourceBytes + bytes.byteLength > EXPANDED_LIMIT)
          throw new Error('The submission source exceeds the 128 MiB archive limit.');
        sourceBytes += bytes.byteLength;
        entries.push({ path, bytes });
        included.push(path);
      }
    }
    if (!root) throw new Error('Choose the main document before preparing a submission.');
    return {
      entries,
      included,
      excluded,
      root,
      revision,
      buildId: retained?.stored.record.id ?? null,
      buildStale: stale,
      sourceBytes,
      outputDir,
    };
  }
  private currentArtifact(projectId: string, buildId?: string) {
    try {
      const state = this.builds.statusSync(projectId);
      const successful = state.successful;
      if (!successful) return null;
      if (buildId && successful.id !== buildId) return null;
      return { stored: this.builds.artifact(projectId, successful.id), state };
    } catch {
      return null;
    }
  }
  private sources(captured: Captured): LintFile[] {
    // Keep every archive path for include/figure/bibliography resolution even
    // though only text sources are parsed as LaTeX or BibTeX.
    return captured.entries.map((entry) => ({
      path: entry.path,
      text: /\.(?:tex|bib|cls|sty)$/i.test(entry.path)
        ? Buffer.from(entry.bytes).toString('utf8')
        : '',
    }));
  }
  private checks(captured: Captured) {
    const files = this.sources(captured);
    const rootText = files.find((file) => file.path === captured.root)?.text ?? '';
    const lint = lintLatex(files, { root: captured.root, accessibility: false });
    const references = referenceSummary(files);
    const citations = lint.filter((issue) => issue.rule === 'missing-citation');
    const missingFigures = lint.filter((issue) => issue.rule === 'missing-figure');
    const missingInputs = lint.filter((issue) => issue.rule === 'missing-input');
    const missingBibliography = lint.filter((issue) => issue.rule === 'missing-bibliography');
    const inlineDiagrams = figureAlternatives(files).filter(
      (figure) => figure.kind === 'tikzpicture',
    );
    const missingInlineAlt = inlineDiagrams.filter((figure) => !figure.alt);
    const bbl = captured.included.includes(
      posix.join(posix.dirname(captured.root), basename(captured.root, '.tex') + '.bbl'),
    );
    const cites = citationCount(files);
    const checks: SubmissionCheck[] = [];
    const add = (id: string, label: string, status: SubmissionCheck['status'], detail: string) =>
      checks.push({ id, label, status, detail: detail.slice(0, 1000) });
    add(
      'build-snapshot',
      'Archive matches a compiled snapshot',
      captured.buildId && !captured.buildStale ? 'pass' : 'warn',
      captured.buildId
        ? captured.buildStale
          ? 'The source changed after this build. Compile again before submitting so the .bbl and figures match.'
          : 'The archive is the exact source snapshot used for the last successful PDF.'
        : 'No successful build is available. The archive uses current files and may not contain a .bbl.',
    );
    add(
      'main-document',
      'Main document is present',
      rootText && /\\documentclass\b/.test(rootText) ? 'pass' : 'fail',
      rootText
        ? /\\documentclass\b/.test(rootText)
          ? `${captured.root} contains \\documentclass.`
          : `${captured.root} has no \\documentclass.`
        : 'The main document is missing from the archive.',
    );
    add(
      'main-at-root',
      'Main document is at the archive root',
      dirname(captured.root) === '.' ? 'pass' : 'warn',
      dirname(captured.root) === '.'
        ? 'The main file is at the archive root.'
        : `${captured.root} is in a subfolder. arXiv usually expects the main file at the archive root.`,
    );
    add(
      'bibliography',
      'Bibliography output is ready',
      cites === 0 ? 'pass' : bbl ? 'pass' : captured.buildId ? 'fail' : 'warn',
      cites === 0
        ? 'No citations were found.'
        : bbl
          ? 'A generated .bbl is included next to the main document.'
          : 'Citations are present but no .bbl was found. Compile with BibTeX or Biber first.',
    );
    add(
      'figures',
      'All figures are included',
      missingFigures.length ? 'fail' : 'pass',
      missingFigures.length
        ? missingFigures
            .map((issue) => issue.message)
            .slice(0, 5)
            .join(' ')
        : 'Every literal \\includegraphics path resolves inside the archive.',
    );
    add(
      'inline-figures',
      'Inline TikZ alt text in source',
      missingInlineAlt.length ? 'warn' : 'pass',
      inlineDiagrams.length
        ? missingInlineAlt.length
          ? `${missingInlineAlt.length} of ${inlineDiagrams.length} inline TikZ diagram(s) lack recognized alt text in the source. ` +
            'Wrap each diagram in \\tagstructbegin{tag=Figure,alt={…}} … ' +
            '\\tagmcbegin{tag=Figure} … \\tagmcend \\tagstructend, or mark purely decorative diagrams as artifacts.'
          : `${inlineDiagrams.length} inline TikZ diagram(s) have recognized alt text in the source.`
        : 'No non-decorative inline TikZ diagrams were found in the source.',
    );
    add(
      'inputs',
      'All included sources are present',
      missingInputs.length ? 'fail' : 'pass',
      missingInputs.length
        ? missingInputs
            .map((issue) => issue.message)
            .slice(0, 5)
            .join(' ')
        : 'Every literal \\input and \\include resolves inside the archive.',
    );
    add(
      'bibliography-files',
      'Declared bibliography files are present',
      missingBibliography.length ? 'fail' : 'pass',
      missingBibliography.length
        ? missingBibliography
            .map((issue) => issue.message)
            .slice(0, 5)
            .join(' ')
        : 'Declared .bib files are in the archive or no bibliography is declared.',
    );
    add(
      'references',
      'Citation keys resolve',
      citations.length ? 'warn' : 'pass',
      citations.length
        ? `${citations.length} citation key(s) have no matching bibliography entry.`
        : 'Every literal citation key exists in a project bibliography.',
    );
    add(
      'retractions',
      'No retracted references are cited',
      references.retracted ? 'fail' : 'pass',
      references.retracted
        ? `${references.retracted} bibliography entr${references.retracted === 1 ? 'y is' : 'ies are'} marked retracted.`
        : 'No bibliography entry is marked retracted.',
    );
    add(
      'reference-fields',
      'Reference metadata is complete',
      references.missingFields ? 'warn' : 'pass',
      references.missingFields
        ? `${references.missingFields} required bibliography field(s) are missing.`
        : 'Required fields are present in the parsed bibliography entries.',
    );
    add(
      'no-shell-escape',
      'No shell escape in the source',
      /\\write18\b|\\ShellEscape\b/.test(files.map((file) => file.text).join('\n'))
        ? 'warn'
        : 'pass',
      /\\write18\b|\\ShellEscape\b/.test(files.map((file) => file.text).join('\n'))
        ? 'The source contains a shell-escape command. arXiv may reject or ignore it.'
        : 'No shell-escape command was found.',
    );
    add(
      'private-files',
      'Private files are excluded',
      'info',
      captured.excluded.length
        ? `${captured.excluded.length} generated or private file(s) are listed and excluded.`
        : 'No generated or private files were in the source snapshot.',
    );
    add(
      'archive-size',
      'Archive fits the submission limit',
      expandedSize(captured) <= EXPANDED_LIMIT ? 'pass' : 'fail',
      `${(expandedSize(captured) / 1024 / 1024).toFixed(2)} MiB expanded; limit ${(EXPANDED_LIMIT / 1024 / 1024).toFixed(0)} MiB.`,
    );
    const warnings = [
      ...checks
        .filter((check) => check.status === 'fail' || check.status === 'warn')
        .map((check) => `${check.label}: ${check.detail}`),
      'This preflight checks literal LaTeX syntax; custom macros and generated dependencies may be missed.',
      'A successful archive check does not prove publisher acceptance or scientific correctness.',
    ].slice(0, 100);
    return { checks, warnings, citations: cites, bblAvailable: bbl };
  }
  async report(projectId: string, buildId?: string): Promise<SubmissionReport> {
    return this.describe(projectId, await this.capture(projectId, buildId));
  }
  private describe(projectId: string, captured: Captured): SubmissionReport {
    const { checks, warnings, citations, bblAvailable } = this.checks(captured);
    return {
      kind: 'submission',
      projectId,
      root: captured.root,
      revision: captured.revision,
      checks,
      included: captured.included,
      excluded: captured.excluded,
      warnings,
      figures: captured.included.filter(
        (path) => /\.(?:pdf|png|jpe?g|eps|svg)$/i.test(path) && !path.endsWith('.bbl'),
      ).length,
      citations,
      bblAvailable,
      sourceBytes: captured.sourceBytes,
    };
  }
  async archive(projectId: string, buildId?: string) {
    const captured = await this.capture(projectId, buildId);
    if (!captured.entries.length) throw new Error('There are no files to archive.');
    const report = this.describe(projectId, captured);
    const bytes = zip(captured.entries);
    return { report, bytes };
  }
  async manifest(projectId: string, buildId?: string): Promise<BuildManifest> {
    await this.builds.detect();
    let status;
    try {
      status = this.builds.statusSync(projectId);
    } catch {
      status = null;
    }
    const record =
      (buildId && status?.successful?.id === buildId
        ? status.successful
        : (status?.successful ?? status?.current)) ?? null;
    if (record?.manifest) return record.manifest;
    const context = this.projects.buildContext(projectId);
    const settings = status?.settings ?? context.settings;
    if (!settings) throw new Error('Open PDF settings and choose a build configuration first.');
    const root = context.snapshot.files.find(
      (file) => file.id === context.snapshot.rootId && !file.deleted,
    )?.path;
    if (!root) throw new Error('Choose the main document before recording a build manifest.');
    const recipe = resolveRecipe({
      root,
      files: context.files
        .filter((file) => file.text !== null)
        .map((file) => ({ path: file.path, text: file.text! })),
      settings: {
        engine: settings.engine,
        bibliography: settings.bibliography,
        magic: settings.magic,
      },
    });
    const tools = this.builds.toolsSnapshot();
    const versions = tools.filter((tool) => tool.available).map((tool) => tool.version);
    const files = [];
    for (const file of context.files) {
      if (isSensitivePath(file.path)) continue;
      try {
        const bytes = await fs.readFile(join(context.root, file.path));
        files.push({
          path: file.path,
          bytes: bytes.byteLength,
          sha256: createHash('sha256').update(bytes).digest('hex'),
        });
      } catch {
        /* skip missing */
      }
      if (files.length >= 2000) break;
    }
    return buildManifestSchema.parse({
      version: 1,
      loom: APP_VERSION,
      createdAt: new Date().toISOString(),
      platform: `${platform()} ${release()}`.slice(0, 80),
      arch: arch().slice(0, 40),
      engine: recipe.engine,
      bibliography: recipe.bibliography,
      root: recipe.root,
      sourceRevision: context.snapshot.sourceRevision ?? '',
      tools: tools
        .filter((tool) => tool.available)
        .map((tool) => ({ name: tool.name, version: tool.version.slice(0, 500) })),
      packages: [],
      distribution: distributionOf(versions),
      files,
    });
  }
  async accessibility(projectId: string, buildId?: string): Promise<AccessibilityReport> {
    await this.builds.detect();
    const captured = await this.capture(projectId, buildId);
    const files = this.sources(captured);
    const manifest = await this.manifest(projectId, buildId).catch(() => null);
    let engine = manifest?.engine ?? 'pdflatex';
    try {
      const status = this.builds.statusSync(projectId);
      engine = manifest?.engine ?? status.recipe?.engine ?? status.settings.engine;
    } catch {
      /* Keep the manifest engine. */
    }
    const rootText = files.find((file) => file.path === captured.root)?.text ?? '';
    const altFigures = figureAlternatives(files);
    const figures = altFigures.map((figure) => ({
      path: figure.path,
      line: figure.line,
      alt: figure.alt ? figure.alt.slice(0, 500) : null,
    }));
    const checks: SubmissionCheck[] = [];
    const add = (id: string, label: string, status: SubmissionCheck['status'], detail: string) =>
      checks.push({ id, label, status, detail: detail.slice(0, 1000) });
    add(
      'engine',
      'LuaLaTeX engine',
      engine === 'lualatex' ? 'pass' : 'warn',
      engine === 'lualatex'
        ? 'The build uses LuaLaTeX.'
        : `The build uses ${engine}. Accessible tagging needs LuaLaTeX in TeX Live 2025 or newer.`,
    );
    add(
      'distribution',
      'TeX Live 2025 or newer',
      manifest?.distribution && /TeX Live 202[5-9]|TeX Live 20[3-9]\d/.test(manifest.distribution)
        ? 'pass'
        : manifest?.distribution
          ? 'warn'
          : 'warn',
      manifest?.distribution
        ? `Detected ${manifest.distribution}.`
        : 'The TeX distribution could not be identified. Compile once so the manifest can record it.',
    );
    const visibleRoot = rootText.replace(/(?<!\\)%[^\n]*/g, (comment) =>
      ' '.repeat(comment.length),
    );
    const metadata = bracedArgument(visibleRoot, '\\DocumentMetadata') ?? '';
    add(
      'document-metadata',
      'DocumentMetadata is present',
      metadata ? 'pass' : 'fail',
      metadata
        ? 'The main document starts with \\DocumentMetadata.'
        : 'Add \\DocumentMetadata before \\documentclass to enable tagging.',
    );
    add(
      'pdf-standard',
      'PDF/UA-2 requested',
      /pdfstandard\s*=\s*(?:ua-2|ua2|ua)\b/i.test(metadata) ? 'pass' : 'warn',
      /pdfstandard\s*=\s*(?:ua-2|ua2|ua)\b/i.test(metadata)
        ? 'The PDF/UA standard is requested.'
        : 'Add pdfstandard=ua-2 to \\DocumentMetadata.',
    );
    add(
      'tagging',
      'PDF tagging requested in source',
      /tagging\s*=\s*(?:on|true)\b/i.test(metadata) ? 'pass' : 'fail',
      /tagging\s*=\s*(?:on|true)\b/i.test(metadata)
        ? 'The source requests PDF tagging via \\DocumentMetadata.'
        : 'Add tagging=on to \\DocumentMetadata.',
    );
    add(
      'language',
      'Document language is declared',
      /lang\s*=\s*[a-z]{2}(?:-[A-Za-z]+)?/.test(metadata) ? 'pass' : 'warn',
      /lang\s*=\s*[a-z]{2}(?:-[A-Za-z]+)?/.test(metadata)
        ? `Language: ${/lang\s*=\s*([a-zA-Z-]+)/.exec(metadata)?.[1] ?? 'declared'}.`
        : 'Add lang=en-US (or the document language) to \\DocumentMetadata.',
    );
    add(
      'alt-text',
      'Figure alt text in source',
      altFigures.length && altFigures.some((figure) => !figure.alt) ? 'fail' : 'pass',
      altFigures.length
        ? altFigures.some((figure) => !figure.alt)
          ? `${altFigures.filter((figure) => !figure.alt).length} figure(s) lack recognized alt text in the source.`
          : `${altFigures.length} figure(s) have recognized alt text in the source.`
        : 'No non-decorative figures were found in the source.',
    );
    add(
      'title',
      'PDF title metadata',
      /\\title\s*\{/.test(visibleRoot) || /pdftitle\s*=/.test(visibleRoot) ? 'pass' : 'warn',
      /\\title\s*\{/.test(visibleRoot) || /pdftitle\s*=/.test(visibleRoot)
        ? 'A document title is available for PDF metadata.'
        : 'Add \\title or \\hypersetup{pdftitle=…}.',
    );
    let veraPdf: AccessibilityReport['veraPdf'] = null;
    const pdf = this.currentPdf(projectId, buildId);
    if (pdf) {
      try {
        const document = await PDFDocument.load(await fs.readFile(pdf), {
          updateMetadata: false,
        });
        const pages = document.getPageCount();
        const verapdf = this.builds.tool('veraPDF');
        if (verapdf?.available && verapdf.executable) {
          const result = await runTool(
            verapdf.executable,
            ['--format', 'text', '--flavour', 'ua2', pdf],
            { timeoutMs: 120_000, env: latexEnvironment() },
          );
          const passed = result.code === 0 && !/\bFAIL(?:ED)?\b/i.test(result.output);
          veraPdf = {
            available: true,
            passed,
            message: (passed
              ? 'veraPDF reported a conforming PDF/UA-2 file.'
              : `veraPDF reported a problem. ${result.output.slice(-1200)}`
            ).slice(0, 2000),
          };
          add(
            'verapdf',
            'veraPDF PDF/UA-2 check',
            passed ? 'pass' : 'fail',
            passed
              ? 'veraPDF reports a conforming file.'
              : 'veraPDF found conformance problems; see the message.',
          );
        } else {
          veraPdf = {
            available: false,
            passed: false,
            message:
              'veraPDF is not installed. The source checks above still run; install veraPDF for a formal PDF/UA-2 validation.',
          };
          add(
            'verapdf',
            'veraPDF PDF/UA-2 check',
            'info',
            'veraPDF is not installed, so formal conformance was not checked.',
          );
        }
        return {
          kind: 'accessibility',
          engine,
          checks,
          figures,
          veraPdf,
          pages,
        };
      } catch (error) {
        add(
          'pdf',
          'Compiled PDF is readable',
          'warn',
          error instanceof Error ? error.message.slice(0, 1000) : 'The PDF could not be read.',
        );
      }
    }
    return {
      kind: 'accessibility',
      engine,
      checks,
      figures,
      veraPdf,
      pages: null,
    };
  }
  private currentPdf(projectId: string, buildId?: string): string | null {
    try {
      const state = this.builds.statusSync(projectId);
      const successful = state.successful;
      if (!successful || (buildId && successful.id !== buildId)) return null;
      return this.builds.artifact(projectId, successful.id).pdf;
    } catch {
      return null;
    }
  }
}

function sourcesCount(entries: SourceEntry[]): number {
  return entries.length;
}

function bracedArgument(source: string, command: string): string | null {
  const start = source.indexOf(command);
  if (start < 0) return null;
  let index = start + command.length;
  while (index < source.length && /\s/.test(source[index]!)) index++;
  if (source[index] !== '{') return null;
  let depth = 0;
  for (let cursor = index; cursor < source.length; cursor++) {
    if (source[cursor] === '\\') {
      cursor++;
      continue;
    }
    if (source[cursor] === '{') depth++;
    else if (source[cursor] === '}') {
      depth--;
      if (depth === 0) return source.slice(index + 1, cursor);
    }
  }
  return null;
}

function expandedSize(captured: Captured): number {
  return captured.entries.reduce((total, entry) => total + entry.bytes.byteLength, 0);
}

function zip(entries: SourceEntry[]): Uint8Array<ArrayBuffer> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  const archive = new Zip((error, chunk) => {
    if (error) throw error;
    size += chunk.byteLength;
    if (size > COMPRESSED_LIMIT)
      throw new Error('The submission archive exceeds the 64 MiB compressed limit.');
    chunks.push(chunk);
  });
  for (const entry of entries) {
    const file = new ZipDeflate(entry.path, { level: 6 });
    archive.add(file);
    file.push(entry.bytes, true);
  }
  archive.end();
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

function distributionOf(versions: string[]): string | null {
  const joined = versions.join('\n');
  const texLive = /TeX Live\s+(\d{4})/i.exec(joined);
  if (texLive) return `TeX Live ${texLive[1]}`;
  const miktex = /MiKTeX\s+([\d.]+)/i.exec(joined);
  if (miktex) return `MiKTeX ${miktex[1]}`;
  const mac = /MacTeX\s+(\d{4})/i.exec(joined);
  if (mac) return `MacTeX ${mac[1]}`;
  return null;
}
