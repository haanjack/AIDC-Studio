import { findCatalogItem, scalableUnitDraft, serviceRackCount, type Project, type ScalableUnitPlan } from '@aidc/core';

export function suSummary(plan: ScalableUnitPlan) {
  const service = (role: keyof ScalableUnitPlan['services']) => {
    const { catalogId, perUnit, shared } = plan.services[role];
    return { catalogId, perUnit, shared, total: serviceRackCount(plan, role) };
  };
  const compute = findCatalogItem(plan.platformId)?.compute;
  const racks = plan.computeRacks * plan.count;
  return {
    count: plan.count, platformId: plan.platformId, racksPerUnit: plan.computeRacks, racks,
    gpusPerRack: compute?.gpus, plannedGpus: compute ? racks * compute.gpus : undefined,
    storage: service('storage'), cpu: service('cpu'), management: service('management'),
    switchCatalogId: plan.network.switchCatalogId, topology: plan.network.topology,
    cduCatalogId: plan.cooling.catalogId, cdusPerUnit: plan.cooling.unitsPerSU,
  };
}

// Share project definitions, never the transient contents of the SU editor.
// A derived grouping is meaningful only if it accounts for all installed primary racks.
export function hallUnitSummaries(project: Project, hallId: string) {
  const saved = project.scalableUnits?.filter(p => p.hallId === hallId);
  if (saved?.length) return saved.map(plan => ({ source: 'definition' as const, ...suSummary(plan) }));
  const racks = project.equipment.filter(e => e.hallId === hallId && typeof e.meta?.computeSlot !== 'string' &&
    findCatalogItem(e.catalogId)?.category === 'gpu-rack');
  if (!racks.length) return [];
  const plan = scalableUnitDraft(project, hallId);
  if (racks.length !== plan.computeRacks * plan.count || racks.some(e => e.catalogId !== plan.platformId)) return [];
  return [{ source: 'derived' as const, ...suSummary(plan) }];
}
