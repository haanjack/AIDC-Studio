import { findCatalogItem } from '../catalog/catalog.ts';
import type { CatalogItem, NetworkAnalysis, ScaleOutNetwork, WorkloadAnalysis, WorkloadBlueprint, WorkloadComputePool } from '../model/types.ts';
import type { Ctx, Placed } from './context.ts';
import type { FabricPlan, NetworkResult } from './network.ts';

type ClusterView = Pick<NetworkAnalysis, 'clusters' | 'fabrics' | 'workloadPools'>;

export function workloadClusterId(network: ClusterView, workload?: WorkloadBlueprint): string | undefined {
  return workload?.clusterId ?? network.fabrics.find(fabric => fabric.name.startsWith('Scale-out'))?.clusterId
    ?? network.clusters?.find(cluster => cluster.gpus > 0)?.id;
}

export function workloadPool(network: ClusterView, workload: WorkloadBlueprint): WorkloadComputePool | undefined {
  if (workload.targetHallChoices?.length) return undefined;
  const clusterId = workloadClusterId(network, workload);
  const pools = network.workloadPools?.filter(pool => pool.clusterId === clusterId) ?? [];
  if (!workload.computePoolId) return pools[0];
  const exact = pools.find(pool => pool.id === workload.computePoolId);
  if (exact) return exact;
  // Joining halls changes the physical pool ID. Retain a pinned platform when exactly one pool still covers its racks.
  let identity: unknown;
  try { identity = JSON.parse(workload.computePoolId); } catch { return undefined; }
  if (!Array.isArray(identity) || !Array.isArray(identity[0])) return undefined;
  const [hallIds, fabricId, platform] = identity;
  const candidates = pools.filter(pool => pool.fabricId === (fabricId ?? undefined)
    && workloadPlatform(pool.rackCatalogId) === platform && pool.hallIds.some(id => hallIds.includes(id)));
  return candidates.length === 1 ? candidates[0] : undefined;
}

export function workloadScopeKey(network: ClusterView, workload: WorkloadBlueprint): string | undefined {
  return workloadPool(network, workload)?.id ?? workload.computePoolId ?? workloadClusterId(network, workload);
}

export function workloadClusterPeers(workloads: WorkloadBlueprint[], network: ClusterView, workload: WorkloadBlueprint): WorkloadBlueprint[] {
  const key = workloadScopeKey(network, workload);
  return workloads.filter(other => workloadScopeKey(network, other) === key);
}

export function workloadPlatform(catalogId: string): string {
  const node = findCatalogItem(catalogId)?.meta?.node;
  return typeof node === 'string' ? `node:${node}` : `rack:${catalogId}`;
}

interface Scope {
  pool: WorkloadComputePool;
  plan?: FabricPlan;
  rack?: CatalogItem;
  rackIds: Set<string>;
  scaleOut: ScaleOutNetwork;
  transportId?: string;
  readiness?: WorkloadAnalysis['networkReadiness'];
}

interface PhysicalGroup {
  plans: FabricPlan[];
  racks: Map<string, Placed>;
  clusterId?: string;
}

const byNetwork = new WeakMap<NetworkResult, Map<string, Scope>>();

export function prepareWorkloadPools(ctx: Ctx, network: NetworkResult): void {
  if (byNetwork.has(network)) return;
  const scopes = new Map<string, Scope>();
  const groups = new Map<string, PhysicalGroup>();
  const cablePlan = network.analysis.cablePlan;
  const customWiring = cablePlan?.topologyChanged || cablePlan?.rows.some(row => row.fabricKey === 'scale-out' && row.state !== 'active');
  for (const plan of network.plans) {
    if (plan.key !== 'scale-out') continue;
    const racks = [...plan.endpointsByPod.values()].flatMap(endpoints => endpoints.map(endpoint => endpoint.rack));
    if (!racks.length) continue;
    const key = JSON.stringify([plan.clusterId, racks.map(rack => rack.e.id).sort()]);
    const group: PhysicalGroup = groups.get(key) ?? { plans: [], racks: new Map(), clusterId: plan.clusterId };
    group.plans.push(plan);
    for (const rack of racks) group.racks.set(rack.e.id, rack);
    groups.set(key, group);
  }
  const represented = new Set([...groups.values()].map(group => group.clusterId));
  for (const cluster of network.analysis.clusters ?? []) {
    if (represented.has(cluster.id)) continue;
    groups.set(cluster.id, {
      plans: [], clusterId: cluster.id,
      racks: new Map(cluster.hallIds.flatMap(hallId => (ctx.byHall.get(hallId) ?? []).map(rack => [rack.e.id, rack]))),
    });
  }

  for (const { plans, racks, clusterId } of groups.values()) {
    const eligible = [...racks.values()].filter(({ item, e }) => item.category === 'gpu-rack' && !!item.compute?.gpus && typeof e.meta?.computeSlot !== 'string');
    const platforms = new Map<string, Placed[]>();
    for (const rack of eligible) {
      const key = workloadPlatform(rack.item.id);
      const list = platforms.get(key) ?? [];
      list.push(rack);
      platforms.set(key, list);
    }
    const hallIds = [...new Set(eligible.map(({ e }) => e.hallId))].sort();
    const first = eligible[0]?.e;
    const fabricId = typeof first?.meta?.suFabricId === 'string' && eligible.every(({ e }) => e.meta?.suFabricId === first.meta?.suFabricId)
      ? first.meta.suFabricId : undefined;
    const installed = fabricId && first ? ctx.halls.get(first.hallId)?.installedSuFabrics?.find(fabric => fabric.id === fabricId) : undefined;
    const transportId = JSON.stringify([hallIds, fabricId]);
    const missingLinks = plans.reduce((sum, plan) => sum + (plan.wiring?.missingLinks ?? 0), 0);
    const outOfReach = plans.reduce((sum, plan) => sum + (plan.wiring?.outOfReach ?? 0), 0);
    const readiness = missingLinks || outOfReach ? { status: 'incomplete' as const, missingLinks, outOfReach }
      : customWiring || !plans.length ? { status: 'unverified' as const, missingLinks, outOfReach } : undefined;
    for (const [platform, compatible] of platforms) {
      const counts = new Map<CatalogItem, number>();
      let gpus = 0;
      for (const { item } of compatible) {
        const count = item.compute?.gpus ?? 0;
        counts.set(item, (counts.get(item) ?? 0) + count);
        gpus += count;
      }
      const rack = [...counts].sort((a, b) => b[1] - a[1])[0][0];
      const id = JSON.stringify([hallIds, fabricId, platform]);
      const rackIds = compatible.map(({ e }) => e.id).sort();
      const pool: WorkloadComputePool = {
        id, clusterId, rackIds, hallIds: [...new Set(compatible.map(({ e }) => e.hallId))].sort(),
        fabricId, fabricName: installed?.name, rackCatalogId: rack.id, gpus,
      };
      scopes.set(id, {
        pool, rack, plan: plans[0], rackIds: new Set(rackIds),
        scaleOut: installed?.scaleOut ?? ctx.project.network.scaleOut, transportId, readiness,
      });
    }
  }
  network.analysis.workloadPools = [...scopes.values()].map(scope => scope.pool)
    .sort((a, b) => b.gpus - a.gpus || a.id.localeCompare(b.id));
  byNetwork.set(network, scopes);
}

export function workloadScope(ctx: Ctx, network: NetworkResult, workload: WorkloadBlueprint) {
  prepareWorkloadPools(ctx, network);
  const clusterId = workloadClusterId(network.analysis, workload);
  const pool = workloadPool(network.analysis, workload);
  const scope = pool ? byNetwork.get(network)?.get(pool.id) : undefined;
  return {
    clusterId, poolId: pool?.id, fabricId: pool?.fabricId, hallIds: pool?.hallIds ?? [],
    gpus: pool?.gpus ?? 0, rack: scope?.rack, plan: scope?.plan, rackIds: scope?.rackIds ?? new Set<string>(),
    scaleOut: scope?.scaleOut ?? ctx.project.network.scaleOut, transportId: scope?.transportId, readiness: scope?.readiness,
    fabricName: pool?.fabricName ?? pool?.hallIds.map(id => ctx.halls.get(id)?.name ?? id).join(' + '),
  };
}
