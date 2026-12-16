import type { ExperimentBundle, ExperimentGroup } from '@aidc/core';

/** Window branches, not devices. Keep every parent of each visible group and
 * retain disconnected groups. Physical and workload totals always use the
 * original graph, even when the diagram is showing only a few branches. */
export function branchPages(groups: ExperimentGroup[], bundles: ExperimentBundle[], size: number) {
  const byId = new Map(groups.map(g => [g.id, g]));
  const parents = new Map<ExperimentGroup, Set<ExperimentGroup>>();
  const hasChildren = new Set<ExperimentGroup>();
  const rank = { endpoint: 0, leaf: 1, spine: 2, core: 3 };
  for (const edge of bundles) {
    const a = byId.get(edge.from), b = byId.get(edge.to);
    if (!a || !b || a === b) continue;
    // A peer-to-peer fabric must keep its lateral links in view.
    if (a.role === b.role) return [];
    const [child, parent] = rank[a.role] < rank[b.role] ? [a, b] : [b, a];
    const upper = parents.get(child) ?? new Set();
    upper.add(parent);
    parents.set(child, upper);
    hasChildren.add(parent);
  }
  const roots = groups.filter(g => !hasChildren.has(g));
  if (roots.length <= size) return [];
  // Use equally sized pages when possible (e.g. 4×4 instead of 5+5+5+1).
  const perPage = Math.ceil(roots.length / Math.ceil(roots.length / size));
  const pages = [];
  for (let i = 0; i < roots.length; i += perPage) {
    const batch = roots.slice(i, i + perPage);
    const visible = new Set(batch);
    for (const group of visible) for (const parent of parents.get(group) ?? []) visible.add(parent);
    pages.push({start: i + 1, end: i + batch.length, total: roots.length, first: batch[0], groups: [...visible]});
  }
  return pages;
}
