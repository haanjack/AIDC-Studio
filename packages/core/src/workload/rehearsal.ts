import { resolveCatalog } from '../catalog/registry.ts';
import { buildComputeInventory, type ComputeNode } from '../deploy/computeInventory.ts';
import { workloadPool } from '../engines/workloadScope.ts';
import { analyzeHydraulics } from '../hydraulics/index.ts';
import { analyzeReadiness } from '../planning/readiness.ts';
import type { Project, ProjectAnalysis, WorkloadBlueprint } from '../model/types.ts';

export interface RehearsalRequest {
  replicas: number;
  gpusPerReplica: number;
  reservedGpusPerNode: number;
  topology: 'rack' | 'su' | 'cluster';
  prefill?: { replicas: number; gpusPerReplica: number };
  offlineRackId?: string;
  offlineCduId?: string;
}

export interface PlacementTrial {
  placedReplicas: number;
  waitingReplicas: number;
  eligibleGpus: number;
  assignedGpus: number;
  assignedHosts: number;
  byRack: { id: string; gpus: number; hosts: number }[];
  hosts: { id: string; hostname: string; rackId: string; gpus: number }[];
  prefill?: { placed: number; waiting: number; hosts: number };
  primary: { placed: number; waiting: number; hosts: number };
  reason?: 'topology' | 'capacity';
  servedRequestsPerSec?: number;
}

type ReplicaPlacement = Omit<RehearsalRequest, 'topology'> & { topology: RehearsalRequest['topology'] | 'node' };

function groupKey(node: ComputeNode, topology: ReplicaPlacement['topology']): string {
  if (topology === 'node') return node.id;
  if (topology === 'rack') return node.rackId;
  if (topology === 'su') return JSON.stringify([node.hallId, node.fabricId, node.podId ?? node.rackId]);
  return node.fabricScope;
}

export function placeReplicas(nodes: ComputeNode[], request: ReplicaPlacement,
  onAssign?: (node: ComputeNode, stage: 'primary' | 'prefill', replica: number, gpus: number) => void): PlacementTrial {
  const tasks = [
    { id: 'primary' as const, replicas: request.replicas, gpusPerReplica: request.gpusPerReplica },
    ...(request.prefill ? [{ id: 'prefill' as const, ...request.prefill }] : []),
  ].sort((a, b) => b.gpusPerReplica - a.gpusPerReplica);
  if (!tasks.every(task => [task.replicas, task.gpusPerReplica].every(value => Number.isSafeInteger(value) && value > 0))
    || !Number.isSafeInteger(request.reservedGpusPerNode) || request.reservedGpusPerNode < 0
    || !['node', 'rack', 'su', 'cluster'].includes(request.topology)) throw new Error('rehearsal-input');

  type Host = { node: ComputeNode; free: number };
  type Group = { hosts: Host[]; free: number; cursor: number };
  const groups = new Map<string, Group>();
  let eligibleGpus = 0;
  for (const node of nodes) {
    const free = Math.max(0, node.gpus - request.reservedGpusPerNode);
    if (!free) continue;
    const key = groupKey(node, request.topology);
    const group = groups.get(key) ?? { hosts: [], free: 0, cursor: 0 };
    group.hosts.push({ node, free });
    group.free += free;
    groups.set(key, group);
    eligibleGpus += free;
  }

  const hostLoads = new Map<string, { node: ComputeNode; gpus: number }>();
  const stageLoads = new Map<string, { placed: number; waiting: number; hosts: number }>();
  let assignedGpus = 0;
  for (const task of tasks) {
    let placed = 0;
    const stageHosts = new Set<string>();
    const candidates = [...groups.values()].sort((a, b) => a.free - b.free);
    for (const group of candidates) {
      while (placed < task.replicas && group.free >= task.gpusPerReplica) {
        let needed = task.gpusPerReplica;
        while (needed > 0) {
          const host = group.hosts[group.cursor];
          const assigned = Math.min(needed, host.free);
          const load = hostLoads.get(host.node.id) ?? { node: host.node, gpus: 0 };
          onAssign?.(host.node, task.id, placed, assigned);
          load.gpus += assigned;
          hostLoads.set(host.node.id, load);
          stageHosts.add(host.node.id);
          host.free -= assigned;
          needed -= assigned;
          if (host.free === 0) group.cursor++;
        }
        placed++;
        group.free -= task.gpusPerReplica;
        assignedGpus += task.gpusPerReplica;
      }
      if (placed === task.replicas) break;
    }
    stageLoads.set(task.id, { placed, waiting: task.replicas - placed, hosts: stageHosts.size });
  }
  const byRack = new Map<string, { id: string; gpus: number; hosts: number }>();
  for (const { node, gpus } of hostLoads.values()) {
    const rack = byRack.get(node.rackId) ?? { id: node.rackId, hosts: 0, gpus: 0 };
    rack.gpus += gpus;
    rack.hosts++;
    byRack.set(node.rackId, rack);
  }
  const primary = stageLoads.get('primary')!;
  const prefill = stageLoads.get('prefill');
  const waitingReplicas = primary.waiting + (prefill?.waiting ?? 0);
  const minWaiting = Math.min(...tasks.filter(task => stageLoads.get(task.id)!.waiting > 0).map(task => task.gpusPerReplica));
  return {
    primary, prefill, placedReplicas: primary.placed + (prefill?.placed ?? 0), waitingReplicas, eligibleGpus,
    assignedGpus, assignedHosts: hostLoads.size, byRack: [...byRack.values()],
    hosts: [...hostLoads.values()].map(({ node, gpus }) => ({ id: node.id, hostname: node.hostname, rackId: node.rackId, gpus })),
    ...(waitingReplicas ? { reason: eligibleGpus - assignedGpus >= minWaiting ? 'topology' : 'capacity' } : {}),
  };
}

export function workloadComputeNodes(project: Project, analysis: ProjectAnalysis, workload: WorkloadBlueprint) {
  const pool = workloadPool(analysis.network, workload);
  if (!pool) return [];
  const catalog = resolveCatalog(project);
  const item = catalog.items.get(pool.rackCatalogId);
  const platform = typeof item?.meta?.node === 'string' ? `node:${item.meta.node}` : `rack:${pool.rackCatalogId}`;
  return buildComputeInventory(project, { clusterAnalysis: analysis.network.clusters }).flatMap(scope => scope.nodes).filter(node =>
    node.clusterId === pool.clusterId && node.fabricId === pool.fabricId && node.platform === platform && pool.hallIds.includes(node.hallId));
}

export function rehearseWorkload(project: Project, analysis: ProjectAnalysis, workload: WorkloadBlueprint, request: RehearsalRequest) {
  const nodes = workloadComputeNodes(project, analysis, workload);
  const delivery = project.planning?.mode === 'delivery'
    ? new Set(analyzeReadiness(project, analysis).racks.filter(row => !row.serviceable).map(row => row.id)) : new Set<string>();
  const baselineExcluded = new Set(delivery);
  const maintenanceExcluded = new Set(delivery);
  let hydraulics: 'not-requested' | 'checked' | 'unverified' = 'not-requested';
  if (request.offlineRackId) maintenanceExcluded.add(request.offlineRackId);
  if (request.offlineCduId) {
    hydraulics = 'unverified';
    const catalog = resolveCatalog(project);
    const cdu = project.equipment.find(e => e.id === request.offlineCduId && catalog.items.get(e.catalogId)?.category === 'cdu');
    if (cdu && nodes.some(node => node.hallId === cdu.hallId)) {
      const settings = project.cooling.hydraulics ?? {};
      const before = analyzeHydraulics(project, cdu.hallId, settings);
      const after = analyzeHydraulics(project, cdu.hallId, { ...settings, offlineCduIds: [...new Set([...(settings.offlineCduIds ?? []), cdu.id])] });
      if (before.converged && after.converged && before.pumps.some(pump => pump.equipmentId === cdu.id)) {
        hydraulics = 'checked';
        for (const rack of before.racks) if (rack.status !== 'ok') baselineExcluded.add(rack.equipmentId);
        for (const rack of after.racks) if (rack.status !== 'ok') maintenanceExcluded.add(rack.equipmentId);
      }
    }
  }
  const predicted = analysis.workloads.find(row => row.workloadId === workload.id);
  const deployed = Number(predicted?.details?.decodeReplicas ?? 0);
  const deployedPrefill = Number(predicted?.details?.prefillReplicas ?? 0);
  const matchesPrefill = workload.inference?.disaggregated
    ? deployedPrefill > 0 && request.prefill?.gpusPerReplica === Number(predicted?.details?.prefillInstanceGpus)
    : !request.prefill;
  const canScale = workload.inference && matchesPrefill && deployed > 0
    && Number(predicted?.details?.instanceGpus) === request.gpusPerReplica && predicted?.maxRequestsPerSec !== undefined
    && !predicted.networkReadiness;
  const result = (excluded: Set<string>) => {
    const placed = placeReplicas(nodes.filter(node => !excluded.has(node.rackId)), request);
    if (canScale) placed.servedRequestsPerSec = Math.min(workload.inference!.requestsPerSec,
      predicted!.maxRequestsPerSec! * Math.min(1, placed.primary.placed / deployed,
        placed.prefill ? placed.prefill.placed / deployedPrefill : 1));
    return placed;
  };
  return {
    hydraulics, nodes: nodes.length, normal: result(baselineExcluded),
    maintenance: hydraulics !== 'unverified' ? result(maintenanceExcluded) : undefined,
    baselineExcludedRackIds: [...baselineExcluded], maintenanceExcludedRackIds: [...maintenanceExcluded],
  };
}
