import { mkdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { writeFileAtomically } from './storage.ts';
import { CATALOG_IMAGE_MAX_BYTES, catalogImageDataUrlBytes, type CableType, type CatalogItem, type CatalogLibrary } from '../../../packages/core/src/index.ts';
import { canonicalSpecSource } from '../../../packages/core/src/catalog/aliases.ts';

/**
 * Server-global catalog library (stream S3): `data/catalog/custom.json` = { items: CatalogItem[], cables: CableType[] }.
 * Loaded once at server start into the module-level `library` of app.ts (mutated in place so every request that calls
 * `resolveCatalog(project, library)` sees the current content) and replaced wholesale by PUT /api/catalog/custom.
 * Validation is structural (like isProjectLike) — the engines tolerate missing optional blocks, so we only guard the
 * fields every consumer dereferences.
 */

export const CATALOG_FILE = 'custom.json';
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/;
const SOURCES = new Set(['open-standard', 'vendor-datasheet', 'public-spec', 'estimate', 'announced', 'user']);
/** legacy stored source tags are accepted as input and rewritten by normalizeLibrary (stream A, catalog/aliases.ts) */
const isSource = (v: unknown): boolean => canonicalSpecSource(v) !== undefined;

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export function catalogItemErrors(v: unknown, path = 'item'): string[] {
  const errs: string[] = [];
  const it = v as Partial<CatalogItem> | null;
  if (!it || typeof it !== 'object') return [`${path}: not an object`];
  if (typeof it.id !== 'string' || !ID_RE.test(it.id)) errs.push(`${path}.id: invalid (letters, digits, . _ -; ≤ 128 chars)`);
  if (typeof it.category !== 'string' || !it.category) errs.push(`${path}.category: required`);
  if (typeof it.name !== 'string' || !it.name.trim()) errs.push(`${path}.name: required`);
  if (typeof it.vendor !== 'string') errs.push(`${path}.vendor: required`);
  if (typeof it.model !== 'string') errs.push(`${path}.model: required`);
  if (typeof it.description !== 'string') errs.push(`${path}.description: required (may be empty)`);
  const d = it.dims;
  if (!d || !isNum(d.w) || !isNum(d.d) || !isNum(d.h) || d.w <= 0 || d.d <= 0 || d.h <= 0 || d.w > 100 || d.d > 100 || d.h > 100) errs.push(`${path}.dims: w/d/h must be positive numbers ≤ 100`);
  if (!isNum(it.weightKg) || it.weightKg < 0) errs.push(`${path}.weightKg: must be ≥ 0`);
  const c = it.clearance;
  if (!c || !isNum(c.front) || !isNum(c.rear) || !isNum(c.sides)) errs.push(`${path}.clearance: front/rear/sides required`);
  const cost = it.cost;
  if (!cost || !isNum(cost.capexUSD) || !isNum(cost.installHours) || !isNum(cost.leadTimeWeeks)) errs.push(`${path}.cost: capexUSD/installHours/leadTimeWeeks required`);
  if (typeof it.source !== 'string' || !isSource(it.source)) errs.push(`${path}.source: must be one of ${[...SOURCES].join(', ')}`);
  if (it.asset?.color != null && (typeof it.asset.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(it.asset.color))) {
    errs.push(`${path}.asset.color: expected #RRGGBB`);
  }
  if (it.power) {
    const p = it.power;
    if (!isNum(p.nameplateKW) || !isNum(p.typicalKW) || !isNum(p.idleKW) || !isNum(p.peakKW) || !isNum(p.feeds) || !isNum(p.voltageV)) errs.push(`${path}.power: nameplateKW/typicalKW/idleKW/peakKW/feeds/voltageV required`);
    else if (p.nameplateKW < 0 || p.typicalKW > p.peakKW + 1e-9 || p.idleKW > p.nameplateKW + 1e-9) errs.push(`${path}.power: expect idle ≤ nameplate and typical ≤ peak`);
  }
  if (it.cooling) {
    const k = it.cooling;
    if (!isNum(k.liquidFraction) || k.liquidFraction < 0 || k.liquidFraction > 1) errs.push(`${path}.cooling.liquidFraction: 0..1`);
    if (!isNum(k.airflowM3s) || !isNum(k.liquidFlowLpm) || !isNum(k.maxInletC)) errs.push(`${path}.cooling: airflowM3s/liquidFlowLpm/maxInletC required`);
  }
  if (it.compute) {
    const x = it.compute;
    if (!isNum(x.gpus) || x.gpus < 0 || x.gpus > 10_000 || !isNum(x.cpus) || x.cpus < 0 || x.cpus > 10_000 || !isNum(x.scaleOutPortsPerGpu) || x.scaleOutPortsPerGpu < 0 || x.scaleOutPortsPerGpu > 256 || !isNum(x.scaleOutPortGbps) || x.scaleOutPortGbps < 0 || x.scaleOutPortGbps > 100_000 || !isNum(x.gpuMemoryGB) || x.gpuMemoryGB < 0 || x.gpuMemoryGB > 1_000_000 || !isNum(x.gpuFlopsPeak) || x.gpuFlopsPeak < 0)
      errs.push(`${path}.compute: valid non-negative gpus/cpus/scaleOutPortsPerGpu/scaleOutPortGbps/gpuMemoryGB/gpuFlopsPeak required`);
    if (x.nodesPerRack != null && (!isNum(x.nodesPerRack) || x.nodesPerRack < 1 || x.nodesPerRack > 1024))
      errs.push(`${path}.compute.nodesPerRack: expected 1..1024`);
    if (!x.scaleUp || typeof x.scaleUp.kind !== 'string' || !isNum(x.scaleUp.domainSize) || x.scaleUp.domainSize < 0 || x.scaleUp.domainSize > 100_000 || !isNum(x.scaleUp.gbpsPerGpu) || x.scaleUp.gbpsPerGpu < 0 || x.scaleUp.gbpsPerGpu > 1_000_000)
      errs.push(`${path}.compute.scaleUp: kind/domainSize/gbpsPerGpu required`);
  }
  if (it.image != null) errs.push(...catalogImageErrors(it.image, `${path}.image`));
  if (it.links != null) {
    if (!Array.isArray(it.links)) errs.push(`${path}.links: must be an array`);
    else it.links.forEach((link, idx) => {
      const url = (link as { url?: unknown } | null)?.url;
      if (typeof url !== 'string' || !/^https?:\/\//i.test(url.trim())) errs.push(`${path}.links[${idx}].url: must be an http(s) URL`);
    });
  }
  if (Array.isArray(it.standards)) {
    it.standards.forEach((std, idx) => {
      const ev = (std as { evidence?: { url?: unknown } } | null)?.evidence;
      if (ev && (typeof ev.url !== 'string' || !/^https?:\/\//i.test(ev.url.trim()))) errs.push(`${path}.standards[${idx}].evidence.url: must be an http(s) URL`);
    });
  }
  if (it.switch) {
    const s = it.switch;
    if (typeof s.fabric !== 'string' || !isNum(s.ports) || s.ports <= 0 || s.ports > 10_000 || !isNum(s.portGbps) || s.portGbps <= 0 || s.portGbps > 100_000 || !isNum(s.rackUnits) || s.rackUnits <= 0 || s.rackUnits > 100 || typeof s.role !== 'string') errs.push(`${path}.switch: valid fabric/ports/portGbps/rackUnits/role required`);
  }
  return errs;
}

/**
 * T5 (F6) image rule shared by the server library PUT and the project save path (integration v2 2차): user images are PNG / JPEG /
 * WebP base64 data URLs ≤ CATALOG_IMAGE_MAX_BYTES (1 MB); `src` only /assets/… image paths; no remote / script URLs.
 */
export function catalogImageErrors(image: unknown, path = 'image'): string[] {
  const errs: string[] = [];
  const im = image as { kind?: unknown; dataUrl?: unknown; src?: unknown; credit?: unknown };
  if (!im || typeof im !== 'object' || !['thumbnail', 'schematic', 'user'].includes(String(im.kind))) errs.push(`${path}.kind: thumbnail | schematic | user`);
  if (!im || typeof im !== 'object') return errs;
  if (im.dataUrl != null) {
    const n = typeof im.dataUrl === 'string' ? catalogImageDataUrlBytes(im.dataUrl) : -1;
    if (n < 0) errs.push(`${path}.dataUrl: must be a base64 data:image/png|jpeg|webp URL`);
    else if (n > CATALOG_IMAGE_MAX_BYTES) errs.push(`${path}.dataUrl: ${n} bytes exceeds the ${CATALOG_IMAGE_MAX_BYTES} byte cap`);
  }
  if (im.src != null && (typeof im.src !== 'string' || im.src.includes('..') || !/^\/?assets\/[\w./-]+\.(png|jpe?g|webp)$/i.test(im.src))) errs.push(`${path}.src: only /assets/… image paths are allowed`);
  if (im.credit != null && (typeof im.credit !== 'string' || im.credit.length > 200)) errs.push(`${path}.credit: string ≤ 200 chars`);
  return errs;
}

const MAX_LIBRARY_ITEMS = 2000;
const MAX_LIBRARY_CABLES = 500;

/** Image and critical numeric-field errors of `project.catalogExtensions[]` on project save/compute paths. */
export function projectCatalogImageErrors(project: { catalogExtensions?: unknown }): string[] {
  const ext = project.catalogExtensions;
  if (ext == null) return [];
  if (!Array.isArray(ext)) return ['catalogExtensions: must be an array'];
  if (ext.length > MAX_LIBRARY_ITEMS) return [`catalogExtensions: at most ${MAX_LIBRARY_ITEMS} items allowed`];
  const errs: string[] = [];
  ext.forEach((raw, i) => {
    if (!raw || typeof raw !== 'object') {
      errs.push(`catalogExtensions[${i}]: not an object`);
      return;
    }
    const it = raw as Partial<CatalogItem>;
    if (it.image != null) errs.push(...catalogImageErrors(it.image, `catalogExtensions[${i}].image`));
    if (it.compute && typeof it.compute === 'object') {
      const x = it.compute;
      if (x.gpus != null && (!isNum(x.gpus) || x.gpus < 0 || x.gpus > 10_000)) errs.push(`catalogExtensions[${i}].compute.gpus: expected 0..10000`);
      if (x.nodesPerRack != null && (!isNum(x.nodesPerRack) || x.nodesPerRack < 1 || x.nodesPerRack > 1024)) errs.push(`catalogExtensions[${i}].compute.nodesPerRack: expected 1..1024`);
      if (x.scaleOutPortGbps != null && (!isNum(x.scaleOutPortGbps) || x.scaleOutPortGbps < 0 || x.scaleOutPortGbps > 100_000)) errs.push(`catalogExtensions[${i}].compute.scaleOutPortGbps: expected 0..100000`);
    }
    if (it.switch && typeof it.switch === 'object') {
      const s = it.switch;
      if (s.ports != null && (!isNum(s.ports) || s.ports <= 0 || s.ports > 10_000)) errs.push(`catalogExtensions[${i}].switch.ports: expected 1..10000`);
      if (s.portGbps != null && (!isNum(s.portGbps) || s.portGbps <= 0 || s.portGbps > 100_000)) errs.push(`catalogExtensions[${i}].switch.portGbps: expected 1..100000`);
    }
  });
  return errs;
}

export function cableTypeErrors(v: unknown, path = 'cable'): string[] {
  const errs: string[] = [];
  const c = v as Partial<CableType> | null;
  if (!c || typeof c !== 'object') return [`${path}: not an object`];
  if (typeof c.id !== 'string' || !ID_RE.test(c.id)) errs.push(`${path}.id: invalid`);
  if (typeof c.kind !== 'string') errs.push(`${path}.kind: required`);
  if (c.jacketColor != null && (typeof c.jacketColor !== 'string' || !/^#[0-9a-f]{6}$/i.test(c.jacketColor))) errs.push(`${path}.jacketColor: expected #RRGGBB`);
  if (c.fiberGrade != null && !/^(?:OM[1-5]|OS[12])$/.test(c.fiberGrade)) errs.push(`${path}.fiberGrade: expected OM1–OM5 or OS1–OS2`);
  if (typeof c.name !== 'string' || !c.name.trim()) errs.push(`${path}.name: required`);
  for (const k of ['gbps', 'maxReachM', 'minReachM', 'cableUSD', 'cableUSDPerM', 'transceiverUSD', 'transceiverW', 'latencyNsPerM'] as const) {
    if (!isNum(c[k])) errs.push(`${path}.${k}: number required`);
  }
  if (isNum(c.minReachM) && isNum(c.maxReachM) && c.minReachM > c.maxReachM) errs.push(`${path}: minReachM > maxReachM`);
  if (typeof c.source !== 'string' || !isSource(c.source)) errs.push(`${path}.source: invalid`);
  return errs;
}

/** Validate a library body; returns the error list (empty = ok). Duplicate ids inside the library are rejected. */
export function catalogLibraryErrors(v: unknown): string[] {
  const lib = v as Partial<CatalogLibrary> | null;
  if (!lib || typeof lib !== 'object' || Array.isArray(lib)) return ['body must be { items?: CatalogItem[], cables?: CableType[] }'];
  if (lib.items == null && lib.cables == null) return ['body must carry at least one of items / cables (an empty library is { items: [] })'];
  const errs: string[] = [];
  if (lib.items != null) {
    if (!Array.isArray(lib.items)) errs.push('items must be an array');
    else if (lib.items.length > MAX_LIBRARY_ITEMS) errs.push(`items: at most ${MAX_LIBRARY_ITEMS} items allowed`);
    else {
      const seen = new Set<string>();
      lib.items.forEach((it, i) => {
        errs.push(...catalogItemErrors(it, `items[${i}]`));
        const id = (it as Partial<CatalogItem>)?.id;
        if (typeof id === 'string') {
          if (seen.has(id)) errs.push(`items[${i}].id: duplicate '${id}'`);
          seen.add(id);
        }
      });
    }
  }
  if (lib.cables != null) {
    if (!Array.isArray(lib.cables)) errs.push('cables must be an array');
    else if (lib.cables.length > MAX_LIBRARY_CABLES) errs.push(`cables: at most ${MAX_LIBRARY_CABLES} cables allowed`);
    else {
      const seen = new Set<string>();
      lib.cables.forEach((c, i) => {
        errs.push(...cableTypeErrors(c, `cables[${i}]`));
        const id = (c as Partial<CableType>)?.id;
        if (typeof id === 'string') {
          if (seen.has(id)) errs.push(`cables[${i}].id: duplicate '${id}'`);
          seen.add(id);
        }
      });
    }
  }
  return errs;
}

/** Strip registry-only fields and tag the library origin. */
export function normalizeLibrary(lib: CatalogLibrary): Required<CatalogLibrary> {
  return {
    items: (lib.items ?? []).map((it) => ({ ...it, source: canonicalSpecSource(it.source) ?? it.source, origin: 'library' as const })),
    cables: (lib.cables ?? []).map((c) => ({ ...c, source: canonicalSpecSource(c.source) ?? c.source, origin: 'library' as const })),
  };
}

/** JSON-file store for the server-global catalog library (`<dir>/custom.json`). */
export class CatalogStore {
  constructor(readonly dir: string) {}

  get file(): string {
    return join(this.dir, CATALOG_FILE);
  }

  async init(): Promise<void> {
    await mkdir(this.dir, { recursive: true });
  }

  /** Load the library; a missing or unreadable file yields an empty library (never throws at boot). */
  async load(): Promise<{ library: Required<CatalogLibrary>; errors: string[] }> {
    try {
      const raw = JSON.parse(await readFile(this.file, 'utf8')) as unknown;
      const errors = catalogLibraryErrors(raw);
      if (errors.length) return { library: { items: [], cables: [] }, errors };
      return { library: normalizeLibrary(raw as CatalogLibrary), errors: [] };
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return { library: { items: [], cables: [] }, errors: [] };
      return { library: { items: [], cables: [] }, errors: [`${this.file}: ${(e as Error).message}`] };
    }
  }

  async save(lib: CatalogLibrary): Promise<Required<CatalogLibrary>> {
    const norm = normalizeLibrary(lib);
    await mkdir(dirname(this.file), { recursive: true });
    await writeFileAtomically(this.file, JSON.stringify({ ...norm, updatedAt: new Date().toISOString() }, null, 2));
    return norm;
  }
}
