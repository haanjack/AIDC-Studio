import { findCatalogItem } from '../catalog/catalog.ts';
import type { CableType, CatalogItem, EquipmentInstance, Hall, Project, Redundancy, Vec2 } from '../model/types.ts';
import { redundantCount } from '../layout/estimates.ts';

/** A placed equipment instance resolved against the catalog. */
export interface Placed {
  e: EquipmentInstance;
  item: CatalogItem;
  hall: Hall | undefined;
}

export const IT_LOAD_CATEGORIES: ReadonlySet<string> = new Set(['gpu-rack', 'cpu-rack', 'storage-rack', 'mgmt-rack']);
/**
 * The halls that hold something: the ones that get built. A hall with no equipment in it is land — the hall of an empty
 * project, the "expansion" hall of the samples — and gets no shell, no lighting and no plant (engines/cost.ts, power.ts,
 * schedule.ts). They cost both: the empty project came to $17.1 M, with two 154 kV substation bays and two 2.5 MW generators
 * for nothing at all.
 */
export function builtHallIds(project: Pick<Project, 'equipment'>): Set<string> {
  const built = new Set<string>();
  for (const e of project.equipment) built.add(e.hallId);
  return built;
}
/**
 * Electrical-room cooling as a share of the UPS and transformer losses made in those rooms: a planning assumption, about COP 3.3.
 * The energy study takes the same figure as the default of its hourly one.
 */
export const ELECTRICAL_ROOM_COOLING_SHARE = 0.3;
export const RACK_CATEGORIES: ReadonlySet<string> = new Set(['gpu-rack', 'cpu-rack', 'storage-rack', 'network-rack', 'mgmt-rack']);
export { FACILITY_ENDPOINT_CATEGORIES } from '../catalog/managementPorts.ts';

export interface Ctx {
  project: Project;
  placed: Placed[];
  unknown: EquipmentInstance[];
  halls: Map<string, Hall>;
  byHall: Map<string, Placed[]>;
  byPod: Map<string, Placed[]>;
  /** total GPUs placed */
  gpus: number;
  /** GPU rack model carrying the most GPUs (per-GPU specs for workload models) */
  gpuRack: CatalogItem | undefined;
  /** finish v2 2차: chips in accelerator compute-slot racks (meta.computeSlot — LPX / NPU racks), not counted in `gpus` */
  acceleratorChips: number;
}

export function podKey(e: EquipmentInstance): string {
  return e.podId ?? `hall:${e.hallId}`;
}

export function buildContext(project: Project): Ctx {
  const halls = new Map(project.halls.map((h) => [h.id, h]));
  const placed: Placed[] = [];
  const unknown: EquipmentInstance[] = [];
  const byHall = new Map<string, Placed[]>();
  const byPod = new Map<string, Placed[]>();
  const gpuByModel = new Map<string, number>();
  let gpus = 0;
  let acceleratorChips = 0;
  for (const e of project.equipment) {
    const item = findCatalogItem(e.catalogId);
    if (!item) {
      unknown.push(e);
      continue;
    }
    const p: Placed = { e, item, hall: halls.get(e.hallId) };
    placed.push(p);
    push(byHall, e.hallId, p);
    push(byPod, podKey(e), p);
    // finish v2 2차 (QA templates #1): accelerator compute-slot racks (Groq LPX, NPU racks — meta.computeSlot) are not the primary platform:
    // they stay out of the GPU count that training / inference size jobs from and cannot take over `gpuRack`
    const g = item.category === 'gpu-rack' && typeof e.meta?.computeSlot !== 'string' ? item.compute?.gpus ?? 0 : 0;
    if (item.category === 'gpu-rack' && typeof e.meta?.computeSlot === 'string') acceleratorChips += item.compute?.gpus ?? 0;
    if (g > 0) {
      gpus += g;
      gpuByModel.set(item.id, (gpuByModel.get(item.id) ?? 0) + g);
    }
  }
  let gpuRack: CatalogItem | undefined;
  let best = -1;
  for (const [id, g] of gpuByModel) {
    if (g > best) {
      best = g;
      gpuRack = findCatalogItem(id);
    }
  }
  return { project, placed, unknown, halls, byHall, byPod, gpus, gpuRack, acceleratorChips };
}

function push<K, V>(m: Map<K, V[]>, k: K, v: V) {
  const arr = m.get(k);
  if (arr) arr.push(v);
  else m.set(k, [v]);
}

export function groupBy<T>(items: readonly T[], key: (t: T) => string): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const t of items) push(m, key(t), t);
  return m;
}

export function sumBy<T>(items: readonly T[], f: (t: T) => number): number {
  let s = 0;
  for (const t of items) s += f(t);
  return s;
}

/** Site-plan position (hall origin + hall-local position). */
export function siteXY(p: Placed): Vec2 {
  return { x: (p.hall?.origin.x ?? 0) + p.e.position.x, y: (p.hall?.origin.y ?? 0) + p.e.position.y };
}

export function itemPriceUSD(project: Project, item: CatalogItem): number {
  return project.pricing.itemOverrides[item.id] ?? item.cost.capexUSD;
}

/**
 * Price of one cable incl. both transceiver ends.
 * `pricing.cableOverrides[id]` is a flat per-cable price that already includes optics.
 */
export function cableUnitUSD(project: Project, type: CableType, lengthM: number): number {
  const o = project.pricing.cableOverrides[type.id];
  if (o !== undefined) return o;
  return type.cableUSD + type.cableUSDPerM * lengthM + 2 * type.transceiverUSD;
}

/** Units required for a load: n = ceil(load / unit), installed = n + redundancy. */
export function unitsFor(requiredKW: number, unitKW: number, redundancy: Redundancy | string): { n: number; units: number } {
  if (requiredKW <= 0 || unitKW <= 0) return { n: 0, units: 0 };
  const n = Math.ceil(requiredKW / unitKW - 1e-9);
  return { n, units: redundantCount(n, redundancy) };
}

/** How much capacity must stand by, by redundancy: a × the load, and k × the largest unit. null: sized by count (the block redundancies). */
export function standbyOf(redundancy: Redundancy | string): { load: number; largest: number } | null {
  switch (redundancy) {
    case 'N':
      return { load: 0, largest: 0 };
    case 'N+1':
      return { load: 0, largest: 1 };
    case 'N+2':
      return { load: 0, largest: 2 };
    case '2N':
      return { load: 1, largest: 0 };
    case '2N+1':
      return { load: 1, largest: 1 };
    default:
      return null;
  }
}

/** Units of `unit` still to add for one constraint: what is placed, less what stands by, must still carry the load. */
function unitsShortOf(load: number, placedCap: number, largest: number, unit: number, standby: { load: number; largest: number }): number {
  if (load <= 0 || unit <= 0) return 0;
  const target = (largestUnit: number) => (1 + standby.load) * load + standby.largest * largestUnit;
  const first = Math.ceil((target(largest) - placedCap) / unit - 1e-9);
  if (first <= 0) return 0;
  // a unit is added: from then on the largest unit may be the one added
  return Math.max(first, Math.ceil((target(Math.max(largest, unit)) - placedCap) / unit - 1e-9));
}

/**
 * The units a hall (a pod) is still short of, in the design unit. By capacity: a hall may hold units of more than one size, and a
 * count says nothing of capacity — thirteen small units can be under the load where the design count asks for five, and two large
 * ones can carry it with the largest out where it asks for three more. What is placed, less what the redundancy may take out of
 * it, must still carry the load (and move the air, where that is asked): so many design units are added as that takes.
 * For a hall of the design model this is the required count less the placed ones, to the unit; with a redundancy sized by count
 * (block-redundant) it is that, and no more.
 */
export function unitsStillToAdd(need: {
  loadKW: number; placedKW: number; largestKW: number; unitKW: number; redundancy: Redundancy | string;
  /** the same for airflow (m³/s), where the units are sized for it too */
  flow?: { need: number; placed: number; largest: number; unit: number };
  /** the required count less the placed ones — what is added when the redundancy has no capacity rule */
  byCount: number;
}): number {
  const { loadKW, placedKW, largestKW, unitKW, redundancy, byCount } = need;
  if (byCount >= 0 && (unitKW <= 0 || loadKW <= 0)) return Math.max(0, byCount);
  const standby = standbyOf(redundancy);
  if (!standby) return Math.max(0, byCount);
  return Math.max(
    unitsShortOf(loadKW, placedKW, largestKW, unitKW, standby),
    need.flow ? unitsShortOf(need.flow.need, need.flow.placed, need.flow.largest, need.flow.unit, standby) : 0,
  );
}

export function isFeedAKey(i: number): 'A' | 'B' {
  return i % 2 === 0 ? 'A' : 'B';
}

// ───────────── dates (UTC, calendar days) ─────────────

const FALLBACK_ISO_MS = Date.UTC(2026, 0, 1);

export function parseISO(d: string): number {
  if (typeof d !== 'string') return FALLBACK_ISO_MS;
  const parts = d.split('-').map(Number);
  if (parts.length < 2 || parts.some((n) => !Number.isFinite(n))) return FALLBACK_ISO_MS;
  const ms = Date.UTC(parts[0], (parts[1] ?? 1) - 1, parts[2] ?? 1);
  return Number.isFinite(ms) ? ms : FALLBACK_ISO_MS;
}

export function toISO(ms: number): string {
  return new Date(Number.isFinite(ms) ? ms : FALLBACK_ISO_MS).toISOString().slice(0, 10);
}

export function addDays(iso: string, days: number): string {
  return toISO(parseISO(iso) + Math.round(days) * 86_400_000);
}

export function daysBetween(a: string, b: string): number {
  return Math.round((parseISO(b) - parseISO(a)) / 86_400_000);
}

// ───────────── deterministic pseudo-random ─────────────

export function hash32(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const round = (v: number, digits = 1): number => {
  const f = 10 ** digits;
  return Math.round(v * f) / f;
};

export const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** Largest-remainder integer split of `total` proportional to `weights`. */
export function distribute(total: number, weights: readonly number[]): number[] {
  const wsum = weights.reduce((s, w) => s + w, 0);
  if (total <= 0 || wsum <= 0) return weights.map(() => 0);
  const raw = weights.map((w) => (total * w) / wsum);
  const out = raw.map(Math.floor);
  let rest = total - out.reduce((s, v) => s + v, 0);
  const order = raw.map((r, i) => ({ i, f: r - Math.floor(r) })).sort((a, b) => b.f - a.f || a.i - b.i);
  for (let k = 0; rest > 0 && k < order.length; k++, rest--) out[order[k].i]++;
  return out;
}
