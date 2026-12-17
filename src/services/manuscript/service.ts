import type { ManuscriptCommand, ManuscriptValue } from '../../contracts/manuscript';
import { referenceSchema, type Reference } from '../../contracts/research';
import type { ProjectService } from '../project/projects';
import type { BuildService } from '../latex/builds';
import type { MetadataStore } from '../project/store';
import { QualityService } from './quality';
import { SubmissionService } from './submission';
import { ReviewService } from './review';
import { RevisionService } from './revision';
import { PortableService } from './portable';
import { TemplateService, templateCompliance } from './templates';
import {
  buildBibtex,
  detectIdentifier,
  parseCrossref,
  parseOpenAlex,
  stableCitationKey,
} from '../../domain/referencesQuality';
import { switchVenue, venueSwitchPlan } from '../../domain/venue';

export class ManuscriptService {
  private quality: QualityService;
  private submission: SubmissionService;
  private review: ReviewService;
  private revision: RevisionService;
  private portable: PortableService;
  private templates: TemplateService;
  constructor(
    private projects: ProjectService,
    private builds: BuildService,
    private store: MetadataStore,
    private fetcher: typeof fetch = fetch,
  ) {
    this.quality = new QualityService(builds);
    this.submission = new SubmissionService(projects, builds);
    this.review = new ReviewService(projects, store);
    this.revision = new RevisionService(projects, builds);
    this.portable = new PortableService(projects);
    this.templates = new TemplateService(projects, builds);
  }
  private async context(projectId: string) {
    await this.projects.current();
    return this.projects.buildContext(projectId);
  }
  private venueRoot(projectId: string, diagnoseDraft = false) {
    return this.projects.run(async () => {
      const context = await this.context(projectId);
      const texFiles = context.files.flatMap((file) =>
        file.diskKind === 'text' && file.text !== null && /\.tex$/i.test(file.path)
          ? [{ path: file.path, text: file.text }]
          : [],
      );
      if (!context.snapshot.rootId) {
        // An incomplete single-file paper often has no auto-detected build root.
        // Diagnose it, but never let an inferred draft become a mutation target.
        const draft = diagnoseDraft && texFiles.length === 1 ? texFiles[0] : null;
        return draft ? { ...draft, confirmed: false } : null;
      }
      const { root } = this.builds.recipe(projectId);
      const file = texFiles.find((file) => file.path === root);
      return file ? { ...file, confirmed: true } : null;
    });
  }
  async command(command: ManuscriptCommand): Promise<ManuscriptValue> {
    switch (command.type) {
      case 'overview': {
        const context = await this.projects.run(() => this.context(command.projectId));
        return this.quality.overview(context);
      }
      case 'lint': {
        const context = await this.projects.run(() => this.context(command.projectId));
        return {
          kind: 'lint' as const,
          issues: await this.quality.lint(context, command.fileId, command.text),
        };
      }
      case 'format': {
        const context = await this.projects.run(() => this.context(command.projectId));
        const result = await this.quality.format(
          context,
          command.fileId,
          command.text,
          command.mode,
        );
        return {
          kind: 'format' as const,
          text: result.text,
          changed: result.text !== command.text,
          tool: result.tool,
          message: result.message,
        };
      }
      case 'hover': {
        const context = await this.projects.run(() => this.context(command.projectId));
        return {
          kind: 'hover' as const,
          hover: await this.quality.hover(context, command.fileId, command.text, command.offset),
        };
      }
      case 'templates':
        return { kind: 'templates', templates: this.templates.list() };
      case 'create-template':
        return this.projects.run(async () => {
          const result = await this.templates.create(command.templateId, command.destination);
          return { kind: 'created' as const, project: result.project, warnings: result.warnings };
        });
      case 'submission':
        return this.projects.run(() => this.submission.report(command.projectId, command.buildId));
      case 'submission-export':
        return this.projects.run(async () => {
          const result = await this.submission.archive(
            command.projectId,
            command.buildId,
            command.archiveId,
          );
          return {
            kind: 'submission-archive' as const,
            report: result.report,
            bytes: new Uint8Array(result.bytes),
          };
        });
      case 'accessibility':
        return this.projects.run(() =>
          this.submission.accessibility(command.projectId, command.buildId),
        );
      case 'manifest':
        return this.projects.run(async () => ({
          kind: 'manifest' as const,
          manifest: await this.submission.manifest(command.projectId, command.buildId),
        }));
      case 'review-list':
        return this.projects.run(async () => {
          await this.context(command.projectId);
          return { kind: 'review' as const, comments: this.review.list(command.projectId) };
        });
      case 'review-save':
        return this.projects.run(async () => {
          await this.context(command.projectId);
          return {
            kind: 'review' as const,
            comments: this.review.save(command.projectId, command.comment),
          };
        });
      case 'review-delete':
        return this.projects.run(async () => {
          await this.context(command.projectId);
          return {
            kind: 'review' as const,
            comments: this.review.delete(command.projectId, command.commentId),
          };
        });
      case 'review-export':
        return this.projects.run(async () => {
          await this.context(command.projectId);
          const comments = this.review.list(command.projectId);
          const pdf = this.builds.artifact(command.projectId, command.buildId).pdf;
          return {
            kind: 'review-export' as const,
            bytes: new Uint8Array(await this.review.annotatedPdf(command.projectId, pdf, comments)),
            comments,
          };
        });
      case 'revision':
        return this.projects.run(() =>
          this.revision.report(command.projectId, command.checkpointId),
        );
      case 'revision-export':
        return this.projects.run(async () => ({
          kind: 'revision-export' as const,
          bytes: await this.revision.exportDiff(command.projectId, command.checkpointId),
        }));
      case 'revision-text': {
        const context = await this.projects.run(() => this.context(command.projectId));
        const file = context.files.find((entry) => entry.path === command.path);
        if (!file || file.text === null)
          throw new Error('This file is not available as text in the current project.');
        return { kind: 'revision-text' as const, path: command.path, text: file.text };
      }
      case 'venue-preview': {
        const main = await this.venueRoot(command.projectId, true);
        const files = main ? [main] : [];
        const plan = venueSwitchPlan(files, command.templateId, main?.confirmed ?? false);
        if (plan.blockers.length) {
          return {
            kind: 'venue-blocked' as const,
            templateId: command.templateId,
            templateName: plan.template.name,
            venue: plan.template.venue,
            path: plan.path,
            blockers: plan.blockers,
            brief: plan.brief,
          };
        }
        const result = switchVenue(files, command.templateId);
        return {
          kind: 'venue' as const,
          templateId: command.templateId,
          ...result,
        };
      }
      case 'template-check': {
        const main = await this.venueRoot(command.projectId);
        const template = this.templates.list().find((entry) => entry.id === command.templateId);
        if (!template) throw new Error('That template is not in the gallery.');
        return {
          kind: 'template-check' as const,
          templateId: command.templateId,
          checks: templateCompliance(template, main?.text ?? ''),
        };
      }
      case 'apply-review':
        return this.projects.run(async () => {
          if (command.venue) {
            await this.context(command.projectId);
            if (this.builds.recipe(command.projectId).root !== command.path)
              throw new Error('The build root changed. Preview the venue switch again.');
          }
          return {
            kind: 'applied' as const,
            project: await this.revision.apply(
              command.projectId,
              command.path,
              command.expectedText,
              command.nextText,
            ),
          };
        });
      case 'references': {
        const context = await this.projects.run(() => this.context(command.projectId));
        const result = this.quality.references(context);
        return {
          kind: 'references' as const,
          records: result.records,
          summary: result.summary,
        };
      }
      case 'lookup':
        return this.lookup(command);
      case 'portable':
        return this.projects.run(async () => {
          const manifest = await this.submission.manifest(command.projectId);
          const comments = this.review.list(command.projectId);
          const archive = await this.portable.archive(command.projectId, manifest, comments);
          return {
            kind: 'portable-archive' as const,
            bytes: new Uint8Array(archive.bytes),
            filename: archive.filename,
            manifest,
            comments,
            checkpoints: archive.checkpoints,
          };
        });
    }
  }
  private async lookup(
    command: Extract<ManuscriptCommand, { type: 'lookup' }>,
  ): Promise<ManuscriptValue> {
    await this.projects.run(async () => {
      await this.context(command.projectId);
    });
    if (command.provider === 'betterbibtex') return this.betterBibtex(command.query);
    const identifier = detectIdentifier(command.query);
    const query = identifier.value;
    let url: string;
    if (command.provider === 'doi') {
      if (identifier.kind !== 'doi' && !/^10\.\d{4,9}\//i.test(query))
        throw new Error('Enter a DOI such as 10.1000/example.2026.1.');
      url = `https://api.crossref.org/works/${encodeURIComponent(query)}`;
    } else if (command.provider === 'openalex') {
      url =
        identifier.kind === 'doi'
          ? `https://api.openalex.org/works/https://doi.org/${encodeURIComponent(query)}`
          : `https://api.openalex.org/works?search=${encodeURIComponent(query)}&per-page=8`;
    } else {
      url =
        identifier.kind === 'doi'
          ? `https://api.crossref.org/works/${encodeURIComponent(query)}`
          : `https://api.crossref.org/works?query.bibliographic=${encodeURIComponent(query)}&rows=8&select=DOI,title,author,issued,container-title,type,abstract,URL,relation,update-to`;
    }
    let response: Response;
    try {
      response = await this.fetcher(url, {
        headers: {
          Accept: 'application/json',
          'User-Agent': 'Loom-LaTeX-Editor/0.2 (metadata lookup; no telemetry)',
        },
        signal: AbortSignal.timeout(20_000),
        redirect: 'error',
      });
    } catch {
      throw new Error(
        `Could not reach ${command.provider === 'openalex' ? 'OpenAlex' : 'Crossref'}. Check the connection and retry.`,
      );
    }
    if (!response.ok) throw new Error(`The lookup service returned HTTP ${response.status}.`);
    let data: unknown;
    try {
      data = await response.json();
    } catch {
      throw new Error('The lookup service returned an unreadable response.');
    }
    const records: Reference[] = [];
    if (command.provider === 'openalex') {
      const items = (data as { results?: unknown[] })?.results ?? [data];
      for (const item of Array.isArray(items) ? items.slice(0, 8) : []) {
        const parsed = parseOpenAlex(item);
        if (parsed) records.push(reference(parsed));
      }
    } else {
      const items = (data as { message?: { items?: unknown[] } })?.message?.items ?? [data];
      for (const item of Array.isArray(items) ? items.slice(0, 8) : []) {
        const parsed = parseCrossref(item);
        if (parsed) records.push(reference(parsed));
      }
    }
    if (!records.length) throw new Error('No metadata was found for that query.');
    return {
      kind: 'lookup',
      records: records.map((record) => referenceSchema.parse(record)),
      destination: command.provider === 'openalex' ? 'api.openalex.org' : 'api.crossref.org',
      message:
        'Metadata retrieved. The query was sent to the named service; no project text or local files were uploaded.',
    };
  }
  private async betterBibtex(query: string): Promise<ManuscriptValue> {
    const endpoint = 'http://127.0.0.1:23119/better-bibtex/json-rpc';
    const rpc = async (method: string, params: unknown[]) => {
      let response: Response;
      try {
        response = await this.fetcher(endpoint, {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
          signal: AbortSignal.timeout(15_000),
          redirect: 'error',
        });
      } catch {
        throw new Error(
          'Better BibTeX is unavailable. Open Zotero with Better BibTeX installed, enable its local JSON-RPC API, and retry.',
        );
      }
      if (!response.ok) throw new Error(`Better BibTeX returned HTTP ${response.status}.`);
      const body = (await response.json()) as {
        result?: unknown;
        error?: { message?: string };
      };
      if (body.error)
        throw new Error(`Better BibTeX: ${body.error.message?.slice(0, 500) ?? 'request failed'}.`);
      return body.result;
    };
    const result = await rpc('item.search', [query]);
    const rawItems = Array.isArray(result)
      ? result
      : Array.isArray((result as { items?: unknown[] } | null)?.items)
        ? (result as { items: unknown[] }).items
        : [];
    const items = rawItems.slice(0, 8);
    const records: Reference[] = [];
    for (const raw of items) {
      if (!raw || typeof raw !== 'object') continue;
      const item = raw as Record<string, unknown>;
      const title = String(item.title ?? '').trim();
      if (!title) continue;
      const creators = Array.isArray(item.creators) ? item.creators : [];
      const authors = creators
        .map((creator) => {
          if (!creator || typeof creator !== 'object') return '';
          const value = creator as Record<string, unknown>;
          return (
            String(value.name ?? '') || [value.firstName, value.lastName].filter(Boolean).join(' ')
          );
        })
        .filter(Boolean)
        .join(', ');
      const date = String(item.date ?? item.year ?? '');
      const year = date.slice(0, 4);
      const doi = String(item.DOI ?? item.doi ?? '');
      const key =
        String(item.citekey ?? item.citationKey ?? '') || stableCitationKey(title, year, authors);
      const url = doi ? `https://doi.org/${doi}` : String(item.url ?? '');
      const bibtex = buildBibtex({
        type: String(item.itemType ?? item.type ?? 'article'),
        key,
        title,
        authors,
        year,
        container: String(item.publicationTitle ?? item.bookTitle ?? ''),
        doi,
        url,
      });
      records.push({
        id: `bbt:${key}`,
        provider: 'zotero',
        key: key.slice(0, 200),
        title: title.slice(0, 20000),
        authors: authors.slice(0, 20000),
        year,
        doi: doi.slice(0, 1000),
        url: url.slice(0, 2000),
        abstract: String(item.abstractNote ?? '').slice(0, 100000),
        bibtex: bibtex.slice(0, 200000),
        path: '',
        issues: [
          'Metadata comes from the local Better BibTeX JSON-RPC API on loopback. Verify fields before citing.',
        ],
      });
    }
    if (!records.length) throw new Error('Better BibTeX found no matching Zotero items.');
    return {
      kind: 'lookup',
      records: records.map((record) => referenceSchema.parse(record)),
      destination: '127.0.0.1:23119 (Better BibTeX)',
      message: 'Metadata retrieved from local Better BibTeX. The query stayed on this computer.',
    };
  }
}

function reference(parsed: ReturnType<typeof parseCrossref>): Reference {
  if (!parsed) throw new Error('Unreadable metadata.');
  return {
    id: `${parsed.source}:${parsed.doi || parsed.title}`.slice(0, 1500),
    provider:
      parsed.source === 'openalex' ? 'openalex' : parsed.source === 'doi.org' ? 'doi' : 'crossref',
    key: parsed.key.slice(0, 200),
    title: parsed.title.slice(0, 20000),
    authors: parsed.authors.slice(0, 20000),
    year: parsed.year.slice(0, 100),
    doi: parsed.doi.slice(0, 1000),
    url: parsed.url.slice(0, 2000),
    abstract: parsed.abstract.slice(0, 100000),
    bibtex: parsed.bibtex.slice(0, 200000),
    path: '',
    issues: parsed.issues.slice(0, 30),
  };
}
