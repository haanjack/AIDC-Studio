import { randomUUID } from 'node:crypto';
import { lstat, mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createReferenceProject, findCatalogItem, resolveCatalog, upgradeProject, withCatalog, type CatalogLibrary, type Project } from '../../../packages/core/src/index.ts';
import {validatePlanning,validateScheduleAdjustments} from '../../../packages/core/src/index.ts';

export interface ProjectSummary {
  id: string;
  name: string;
  updatedAt: string;
  halls: number;
  racks: number;
  gpus: number;
  /** what a start-screen row shows next to the counts (all optional: empty sites and older files carry none) */
  client?: string;
  site?: string;
  /** sum of the halls' IT power limits (kW): the size of the design at a glance, without running the analysis */
  itBudgetKW?: number;
}

export interface StoredProject {
  project: Project;
  importRevision?: string;
  saveReceipt?: string;
}

export function parseStoredProject(text: string): StoredProject {
  const { _aidcImportRevision, _aidcSaveReceipt, ...project } = JSON.parse(text) as Project & {
    _aidcImportRevision?: string; _aidcSaveReceipt?: string;
  };
  return { project, importRevision: _aidcImportRevision === project.updatedAt ? _aidcImportRevision : undefined,
    saveReceipt: typeof _aidcSaveReceipt === 'string' ? _aidcSaveReceipt : undefined };
}

async function fileRevision(file: string): Promise<string | undefined> {
  const info = await stat(file, { bigint: true });
  if (info.isFile()) return `${info.dev}:${info.ino}:${info.size}:${info.mtimeNs}:${info.ctimeNs}`;
}

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/;
const WIN_RESERVED_RE = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;
/** ids that name a route of their own: /api/projects/trash lists and purges the trash, so a project could never be read under it */
const RESERVED_IDS = new Set(['trash']);

export function isValidId(id: string): boolean {
  return ID_RE.test(id) && !id.includes('..') && !WIN_RESERVED_RE.test(id) && !RESERVED_IDS.has(id);
}

export function nextProjectRevision(previous?: string): string {
  return new Date(Math.max(Date.now(), (Date.parse(previous ?? '') || 0) + 1)).toISOString();
}

export async function writeFileAtomically(file: string, text: string, mode?: number): Promise<void> {
  const temp = `${file}.${randomUUID()}.tmp`;
  try {
    await writeFile(temp, text, { encoding: 'utf8', mode });
    await rename(temp, file);
  } catch (error) {
    await rm(temp, { force: true }).catch(() => undefined);
    throw error;
  }
}

export function isProjectLike(v: unknown): v is Project {
  const p = v as Partial<Project> | null;
  try {validatePlanning(p?.planning);if(p?.schedule?.adjustments)validateScheduleAdjustments(p.schedule.adjustments);}catch{return false;}
  return !!p && typeof p === 'object' && p.schemaVersion === 1 && Array.isArray(p.halls) && Array.isArray(p.equipment) && typeof p.name === 'string';
}

export function summarize(p: Project): ProjectSummary {
  let racks = 0;
  let gpus = 0;
  for (const e of p.equipment) {
    const item = findCatalogItem(e.catalogId);
    if (!item) continue;
    if (item.category.endsWith('-rack')) racks++;
    gpus += item.compute?.gpus ?? 0;
  }
  const client = p.client?.trim();
  const site = p.site?.name?.trim();
  const itBudgetKW = p.halls.reduce((sum, hall) => sum + (hall.itPowerBudgetKW ?? 0), 0);
  return {
    id: p.id, name: p.name, updatedAt: p.updatedAt, halls: p.halls.length, racks, gpus,
    ...(client ? { client } : {}), ...(site ? { site } : {}), ...(itBudgetKW > 0 ? { itBudgetKW } : {}),
  };
}

/** JSON-file project store (one file per project). */
export class ProjectStore {
  private readonly summaries = new Map<string, { revision: string; items: CatalogLibrary['items']; summary: Promise<ProjectSummary | undefined> }>();

  constructor(readonly dir: string, private readonly library: CatalogLibrary = { items: [], cables: [] }) {}

  async init(): Promise<void> {
    await mkdir(this.dir, { recursive: true });
  }

  private file(id: string): string {
    if (!isValidId(id)) throw Object.assign(new Error(`invalid project id: ${id}`), { statusCode: 400 });
    return join(this.dir, `${id}.json`);
  }

  async list(): Promise<ProjectSummary[]> {
    const library = { items: this.library.items, cables: this.library.cables };
    const names = (await readdir(this.dir)).filter((n) => n.endsWith('.json'));
    const present = new Set(names);
    for (const name of this.summaries.keys()) if (!present.has(name)) this.summaries.delete(name);
    const out: ProjectSummary[] = [];
    for (const name of names) {
      try {
        const file = join(this.dir, name);
        const revision = await fileRevision(file);
        if (!revision) continue;
        let entry = this.summaries.get(name);
        if (entry?.revision !== revision || entry.items !== library.items) {
          entry = { revision, items: library.items, summary: readSummary(file, library) };
          this.summaries.set(name, entry);
        }
        const summary = await entry.summary;
        if (summary) out.push({ ...summary });
      } catch {
        this.summaries.delete(name);
      }
    }
    return out.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async read(id: string): Promise<StoredProject | null> {
    try {
      const stored = parseStoredProject(await readFile(this.file(id), 'utf8'));
      return { ...stored, project: withCatalog(resolveCatalog(stored.project, this.library), () => upgradeProject(stored.project)) };
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw e;
    }
  }

  async get(id: string): Promise<Project | null> {
    return (await this.read(id))?.project ?? null;
  }

  async comparisonSource(id: string, previous?: string): Promise<{ revision: string; project?: Project } | null> {
    try {
      const revision = await fileRevision(this.file(id));
      if (!revision) return null;
      if (revision === previous) return { revision };
      const project = await this.get(id);
      return project && { revision, project };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
  }

  async exists(id: string): Promise<boolean> {
    try {
      await lstat(this.file(id));
      return true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
      throw error;
    }
  }

  async put(project: Project, receipt: { imported?: boolean; saveReceipt?: string } = {}): Promise<Project> {
    const target = this.file(project.id);
    // The receipt represents this head and is replaced in the same atomic write.
    const saved = { ...project, _aidcImportRevision: receipt.imported ? project.updatedAt : undefined, _aidcSaveReceipt: receipt.saveReceipt };
    await writeFileAtomically(target, JSON.stringify(saved, null, 2));
    return project;
  }

  async delete(id: string): Promise<boolean> {
    if (!(await this.exists(id))) return false;
    await rm(this.file(id));
    return true;
  }

  async seedIfEmpty(): Promise<void> {
    if ((await this.list()).length > 0) return;
    const { project } = createReferenceProject();
    await this.put(project);
  }
}

async function readSummary(file: string, library: CatalogLibrary): Promise<ProjectSummary | undefined> {
  const text = await readFile(file, 'utf8');
  try {
    const project: unknown = JSON.parse(text);
    if (isProjectLike(project) && project.purpose !== 'reference-cfd'
      && typeof project.id === 'string' && typeof project.updatedAt === 'string') return withCatalog(resolveCatalog(project, library), () => summarize(project));
  } catch { /* ignore invalid project files */ }
}
