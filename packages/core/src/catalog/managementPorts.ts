import type { CatalogItem } from '../model/types.ts';

export const FACILITY_ENDPOINT_CATEGORIES: ReadonlySet<string> = new Set(['cdu', 'crah', 'fan-wall', 'rpp', 'ups', 'chiller', 'dry-cooler']);

/** Number of OOB endpoints belonging to the equipment itself, before mounted switches. */
export function managementPortCount(item: CatalogItem): number {
  return item.compute?.oobPorts ?? (item.category === 'mgmt-rack' ? 8 : FACILITY_ENDPOINT_CATEGORIES.has(item.category) ? 1 : 0);
}

export function computeNodeCount(c: NonNullable<CatalogItem['compute']>): number {
  return Math.max(1, c.nodesPerRack ?? (c.gpusPerNode ? Math.round(c.gpus / c.gpusPerNode) : 1));
}

/** Matches the MGMTn addresses left over after the node BMC addresses in the schedule. */
export function standaloneManagementPorts(item: CatalogItem): number {
  const total = managementPortCount(item);
  if (!item.compute) return total;
  const nodes = computeNodeCount(item.compute);
  return Math.max(0, total - nodes * Math.max(1, Math.round(total / nodes)));
}
