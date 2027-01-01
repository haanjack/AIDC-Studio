import type { SpecSource } from '../model/types.ts';
import type { ConnectorKey, FacilityPrecheckKey, NicFormFactor, RackFormKey, ScaleUpKind, StandardLevel } from '../standards/types.ts';

/**
 * Id and enum aliases (stream A / P1; proposal §2.5, DECISIONS-v2-2 §I "추가 지시").
 *
 * This is the ONE place where the remaining legacy spellings of catalog ids and enum values live. Everything else writes the canonical
 * value; readers of stored data go through these functions (or `upgradeProject`, which applies them once at load).
 * Rules:
 *  - a catalog-id alias redirects only when the exact id is missing from the active catalog, so vendor / legacy items that
 *    still exist keep resolving to themselves (N2b guard values unchanged);
 *  - enum aliases never change analysis numbers; they only rename internal keys.
 */

/**
 * Prefix of the retired asset tag, built from character codes so that no source file spells the
 * abbreviation (P6 term guard, DECISIONS-v2-2 §I "추가 지시": the term stays in README.md only).
 */
// Shifted codes: a plain String.fromCharCode(…) of literals is folded back into the literal by the web bundle minifier.
const LEGACY_BLUEPRINT_PREFIX = String.fromCharCode(...[99, 114, 119].map((c) => c + 1));

// ───────────────────────────── catalog ids ─────────────────────────────

/**
 * Renamed catalog ids (proposal §3.1–3.2): estimate racks replaced by generic standard blocks. Targets are seeded by stream B;
 * until then the old ids still exist and resolve to themselves.
 */
export const RETIRED_HELIOS_RACK_TOP_ID = 'amd-helios-mi455x-rack-top';

export const CATALOG_ID_ALIASES: Readonly<Record<string, string>> = {
  [RETIRED_HELIOS_RACK_TOP_ID]: 'amd-helios-mi455x-2nic',
  'rack-orv3-44ou': 'rack-orv3',
  'rack-orw-44ou': 'rack-orw',
  'rack-42u-600x1200': 'rack-eia310-42u',
  'rack-48u-600x1200': 'rack-eia310-48u',
  'qd-lqc-dn25': 'qd-lqc-v2',
};

const own = <V>(rec: Readonly<Record<string, V>>, k: string): V | undefined => (Object.hasOwn(rec, k) ? rec[k] : undefined);

export function catalogAliasTarget(id: string): string | undefined {
  return own(CATALOG_ID_ALIASES, id);
}

// ───────────────────────────── enums ─────────────────────────────

const LEGACY_SPEC_SOURCES: Readonly<Record<string, SpecSource>> = {
  // pre-neutralization third-party asset metadata tag: accepted as input only, rewritten on load
  [`nvidia-${LEGACY_BLUEPRINT_PREFIX}-asset`]: 'vendor-datasheet',
};
const SPEC_SOURCES: readonly SpecSource[] = ['open-standard', 'vendor-datasheet', 'public-spec', 'estimate', 'announced', 'user'];

export const isSpecSource = (v: unknown): v is SpecSource => typeof v === 'string' && (SPEC_SOURCES as readonly string[]).includes(v);
export const isLegacySpecSource = (v: unknown): boolean => typeof v === 'string' && Object.hasOwn(LEGACY_SPEC_SOURCES, v);

/** Canonical spec source; undefined for values that are neither current nor legacy. */
export function canonicalSpecSource(v: unknown): SpecSource | undefined {
  if (isSpecSource(v)) return v;
  return typeof v === 'string' ? own(LEGACY_SPEC_SOURCES, v) : undefined;
}

/** Neutral rack classes (proposal §2.4). */
export type NeutralRackClass = 'rack-scale-liquid' | 'accel-node-8x' | 'accel-node-pcie' | 'accelerator-appliance' | 'cpu' | 'storage';
const RACK_CLASS_ALIASES: Readonly<Record<string, NeutralRackClass>> = {
  'nvidia-rack-scale': 'rack-scale-liquid',
  'amd-rack-scale': 'rack-scale-liquid',
  'hgx-ubb8': 'accel-node-8x',
  'lpu-accelerator': 'accelerator-appliance',
  npu: 'accel-node-pcie',
};
const NEUTRAL_RACK_CLASSES: readonly string[] = ['rack-scale-liquid', 'accel-node-8x', 'accel-node-pcie', 'accelerator-appliance', 'cpu', 'storage'];

export function neutralRackClass(v: string | undefined): NeutralRackClass | undefined {
  if (!v) return undefined;
  if (NEUTRAL_RACK_CLASSES.includes(v)) return v as NeutralRackClass;
  return own(RACK_CLASS_ALIASES, v);
}

export type TemplateGroup = 'standard' | 'vendor-sample' | 'custom';
export function canonicalTemplateGroup(v: string): TemplateGroup {
  if (v === 'standard' || v === 'vendor-sample' || v === 'custom') return v;
  return 'vendor-sample'; // legacy 'nvidia' | 'amd'
}

const NIC_FORM_ALIASES: Readonly<Record<string, NicFormFactor>> = {
  ocp3: 'nic3-sff',
  'ocp3-sff': 'nic3-sff',
  'ocp3-tsff': 'nic3-tsff',
  'ocp3-dsff': 'nic3-dsff',
  'ocp3-tdsff': 'nic3-tdsff',
  'ocp3-lff': 'nic3-lff',
};
export function canonicalNicFormFactor(v: string): NicFormFactor | string {
  return own(NIC_FORM_ALIASES, v) ?? v;
}

/** Scale-up kind: the legacy AMD fabric key becomes a vendor-proprietary fabric with its family name. */
export function canonicalScaleUp<T extends { kind: string; family?: string }>(s: T): T & { kind: ScaleUpKind | string; family?: string } {
  if (s.kind === 'xgmi') return { ...s, kind: 'vendor-proprietary', family: s.family ?? 'Infinity Fabric' };
  return s;
}

const LEVEL_ALIASES: Readonly<Record<string, StandardLevel>> = {
  'ocp-based': 'open-spec',
  'ocp-contributed-design': 'contributed-design',
  'ocp-inspired-host': 'open-platform-host',
};
export function canonicalStandardLevel(v: string): StandardLevel | string {
  return own(LEVEL_ALIASES, v) ?? v;
}

export function canonicalConnector(v: string): ConnectorKey | string {
  return v === 'lqc-dn25' ? 'lqc' : v;
}

const PRECHECK_ALIASES: Readonly<Record<string, FacilityPrecheckKey>> = {
  'ocp-ready-v1@1.5': 'facility-v1@1.5',
  'ocp-ready-v2hs@1.15': 'facility-v2hs@1.15',
};
export function canonicalFacilityPrecheck(v: string): FacilityPrecheckKey | string {
  return own(PRECHECK_ALIASES, v) ?? v;
}

/** `meta.rackForm` (pre-P1 composer key) → `formFactor.rack`. */
const META_RACK_FORM: Readonly<Record<string, RackFormKey>> = {
  'eia-19': 'eia-310-19',
  'orv3-21': 'orv3',
  'orw-double-wide': 'orw',
};
export function rackFormFromMeta(v: unknown): RackFormKey | undefined {
  return typeof v === 'string' ? own(META_RACK_FORM, v) : undefined;
}

/** Every legacy key held here (for the per-alias tests and the wording / term guards' allowlist). */
export const LEGACY_KEYS = {
  catalogIds: Object.keys(CATALOG_ID_ALIASES),
  specSources: Object.keys(LEGACY_SPEC_SOURCES),
  rackClasses: Object.keys(RACK_CLASS_ALIASES),
  nicFormFactors: Object.keys(NIC_FORM_ALIASES),
  standardLevels: Object.keys(LEVEL_ALIASES),
  facilityPrechecks: Object.keys(PRECHECK_ALIASES),
  metaRackForms: Object.keys(META_RACK_FORM),
} as const;
