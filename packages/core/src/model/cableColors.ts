import type { CableColorCodes, CableColorRole, CableType, Project } from './types.ts';

export const CABLE_COLOR_ROLES = ['roce', 'ethernet', 'oob', 'storage', 'ib', 'other'] as const satisfies readonly CableColorRole[];
export const DEFAULT_CABLE_COLORS: Record<CableColorRole, string> = {
  roce: '#29b6ff', ethernet: '#ffb347', oob: '#c49aff', storage: '#f275ba', ib: '#52d6a0', other: '#c8d1db',
};
export type ResolvedCableColors = Record<CableColorRole, { color: string; meaning: string }>;

/** Treat imported conventions as untrusted display data. Invalid fields inherit independently. */
export function normalizeCableColorCodes(value: unknown): CableColorCodes {
  const codes: CableColorCodes = {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) return codes;
  for (const role of CABLE_COLOR_ROLES) {
    const entry = (value as Record<string, unknown>)[role];
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const fields = entry as Record<string, unknown>, code: NonNullable<CableColorCodes[CableColorRole]> = {};
    if (typeof fields.color === 'string' && /^#[0-9a-f]{6}$/i.test(fields.color)) code.color = fields.color.toLowerCase();
    if (typeof fields.meaning === 'string') code.meaning = fields.meaning.normalize('NFC').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 80);
    if (Object.keys(code).length) codes[role] = code;
  }
  return codes;
}

export function resolveCableColorCodes(project: Pick<Project, 'cableColorCodes' | 'halls'>, hallId?: string): ResolvedCableColors {
  const defaults = normalizeCableColorCodes(project.cableColorCodes);
  const overrides = normalizeCableColorCodes(project.halls.find(h => h.id === hallId)?.cableColorCodes);
  return Object.fromEntries(CABLE_COLOR_ROLES.map(role => [role, { color: DEFAULT_CABLE_COLORS[role], meaning: '', ...defaults[role], ...overrides[role] }])) as ResolvedCableColors;
}

/** Mutates the caller's project draft; absence restores inheritance. */
export function setCableColorCode(project: Project, hallId: string | null, role: CableColorRole, code: CableColorCodes[CableColorRole]) {
  const scope = hallId === null ? project : project.halls.find(h => h.id === hallId);
  if (!scope) throw new Error('Unknown data hall');
  const codes = normalizeCableColorCodes(scope.cableColorCodes);
  const normalized = normalizeCableColorCodes({ [role]: code })[role];
  if (normalized) codes[role] = normalized;
  else delete codes[role];
  if (Object.keys(codes).length) scope.cableColorCodes = codes;
  else delete scope.cableColorCodes;
}

const FIBER_JACKET_COLORS = {
  OM1: '#f58220', OM2: '#f58220', OM3: '#55c8c5', OM4: '#55c8c5', OM5: '#a6ce39',
  OS1: '#ffda28', OS2: '#ffda28',
} as const;

export type CableFiberGrade = keyof typeof FIBER_JACKET_COLORS;
export const UNSPECIFIED_CABLE_JACKET = '#4b535a';

/** Indoor patch-cord convention. A catalog jacket color takes precedence. */
export function cableJacket(cable?: CableType) {
  const medium = cable?.medium ?? cable?.kind ?? 'unknown';
  const fiberGrade = cable?.fiberGrade ?? (/\b(OM[1-5]|OS[12])\b/i.exec(cable?.name ?? '')?.[1].toUpperCase() as CableFiberGrade | undefined);
  if (typeof cable?.jacketColor === 'string' && /^#[0-9a-f]{6}$/i.test(cable.jacketColor)) {
    return { color: cable.jacketColor.toLowerCase(), medium, fiberGrade, basis: 'catalog' as const };
  }
  if (medium === 'smf') {
    const grade = fiberGrade === 'OS1' || fiberGrade === 'OS2' ? fiberGrade : undefined;
    return { color: FIBER_JACKET_COLORS.OS2, medium, fiberGrade: grade, basis: 'indoor-fiber' as const };
  }
  if (medium === 'mmf' && fiberGrade?.startsWith('OM') && Object.hasOwn(FIBER_JACKET_COLORS, fiberGrade)) {
    return { color: FIBER_JACKET_COLORS[fiberGrade], medium, fiberGrade, basis: 'indoor-fiber' as const };
  }
  return { color: UNSPECIFIED_CABLE_JACKET, medium, basis: 'unspecified' as const };
}
