import { validateProjectFile, type Project, type ProjectFileCheck } from '@aidc/core';

export function parseProjectFile(text: string): ProjectFileCheck | undefined {
  try {
    return validateProjectFile(JSON.parse(text));
  } catch { /* invalid JSON */ }
}

const sections = {
  site: ['site', 'halls', 'containments', 'facilitySpaces', 'facilityPlacements', 'facilityEquipment', 'reservations', 'servicesZones'],
  compute: ['scalableUnits', 'clusters', 'planning', 'catalogExtensions', 'templateRegistry'],
  workload: ['workloads', 'workloadTrialRuns', 'designComparisonRuns'],
  power: ['power', 'busways', 'facilityPowerBindings'],
  cooling: ['cooling', 'thermalSnapshots', 'facilityThermalBindings'],
  network: ['network', 'trays', 'cablePlanning', 'cableExtensions', 'cableColorCodes'],
} as const;
const identity = new Set(['id', 'name', 'createdAt', 'updatedAt', 'schemaVersion', 'equipment']);
const groupKeys = new Set<string>(Object.values(sections).flat());
export function equalProjectJson(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length
      && a.every((value, index) => equalProjectJson(value, b[index]));
  }
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
  const own = (object: Record<string, unknown>, key: string) => Object.hasOwn(object, key) ? object[key] : undefined;
  return [...keys].every(key => equalProjectJson(own(left, key), own(right, key)));
}

const different = (a: unknown, b: unknown) => !equalProjectJson(a, b);

export function projectFileChanges(current: Project, incoming: Project) {
  const before = new Map(current.equipment.map(item => [item.id, item]));
  const after = new Map(incoming.equipment.map(item => [item.id, item]));
  const hallNames = new Map(current.halls.map(hall => [hall.id, hall.name]));
  const renamedHalls = incoming.halls.flatMap(hall => {
    const from = hallNames.get(hall.id);
    return from && from !== hall.name ? [{ id: hall.id, from, to: hall.name }] : [];
  });
  let added = 0, removed = 0, changed = 0;
  for (const [id, item] of after) {
    if (!before.has(id)) added++;
    else if (different(before.get(id), item)) changed++;
  }
  for (const id of before.keys()) if (!after.has(id)) removed++;

  const areas = Object.entries(sections)
    .filter(([, keys]) => keys.some(key => different(current[key], incoming[key])))
    .map(([area]) => area);
  if ([...new Set([...Object.keys(current), ...Object.keys(incoming)])].some(key =>
    !identity.has(key) && !groupKeys.has(key) && different(current[key as keyof Project], incoming[key as keyof Project]))) areas.push('other');
  return { added, removed, changed, areas, renamedHalls };
}
