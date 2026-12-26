import type { PipeNetwork, PipeRun } from '../model/types.ts';
import { indexPipeSpans } from './pipeSpans.ts';

interface Span {
  from: number;
  to: number;
  length: number;
  priority: number;
  owner: PipeRun;
  dnMM: number;
  removed?: boolean;
}

function components() {
  const parent: number[] = [];
  const root = (n: number) => {
    parent[n] ??= n;
    while (parent[n] !== n) {
      parent[n] = parent[parent[n]];
      n = parent[n];
    }
    return n;
  };
  return { root, join(from: number, to: number) {
    const a = root(from), b = root(to);
    if (a === b) return false;
    parent[a] = b;
    return true;
  }};
}

/**
 * A CDU can reach a second pod through several feeds, even if no cooling
 * zone was specified. Keep one route between any two tees on the same side
 * of the circuit. Pumps and rack heat exchangers are deliberately absent
 * from this graph. Dedicated hoses never join one another along their route.
 */
export function routePipeForest(network: PipeNetwork, sizing?: {
  diameter: (flow: number) => number;
  pumpFlow: ReadonlyMap<string, number>;
}): PipeNetwork {
  // Most halls are already trees. Only materialize and sort the individual
  // spans when a second path (possibly a retraced span) actually exists.
  const probe = components();
  let repeated = false;
  indexPipeSpans(network, (_, from, to) => {
    if (!repeated && !probe.join(from, to)) repeated = true;
  });
  if (!repeated) return network;
  const physical = new Map<string, Span>();
  const paths = new Map<PipeRun, {span: Span; from: number; to: number}[]>();
  const { nodes, node, group } = indexPipeSpans(network, (run, from, to, length) => {
    const key = from < to ? from + ':' + to : to + ':' + from;
    // Preserve socket connections and row headers before choosing the
    // shortest remaining feeds. Coincident spans are a single pipe.
    const priority = run.kind === 'drop' || run.part === 'link' ? 2 : run.kind === 'header' ? 1 : 0;
    const span = physical.get(key) ?? { from, to, length, priority, owner: run, dnMM: run.dnMM };
    if (priority < span.priority) {
      span.priority = priority;
      span.owner = run;
    }
    span.dnMM = Math.max(span.dnMM, run.dnMM);
    physical.set(key, span);
    const path = paths.get(run) ?? [];
    path.push({span, from, to});
    paths.set(run, path);
  });
  const { join, root } = components();
  const adjacent = nodes.map(() => new Set<Span>());
  const cuts: number[] = [];
  for (const span of [...physical.values()].sort((a, b) => a.priority - b.priority || a.length - b.length)) {
    if (!join(span.from, span.to)) {
      span.removed = true;
      cuts.push(span.from, span.to);
    } else {
      adjacent[span.from].add(span);
      adjacent[span.to].add(span);
    }
  }
  if (!cuts.length) return network;

  // Trim the newly exposed ends back to the next tee, never past an
  // equipment socket, a hose takeoff or an existing clipped end.
  const terminals = new Set<number>();
  for (const [run, path] of paths) {
    if (run.kind === 'branch') terminals.add(path.at(-1)!.to);
    if (run.kind === 'riser' || run.kind === 'drop') terminals.add(path[0].from);
  }
  for (const run of network.runs) {
    if (run.medium === 'hose' && !run.cduPort) terminals.add(node(run.points[0], group(run), run.system));
  }
  for (const n of cuts) {
    if (terminals.has(n) || adjacent[n].size !== 1) continue;
    const [span] = adjacent[n];
    span.removed = true;
    adjacent[span.from].delete(span);
    adjacent[span.to].delete(span);
    cuts.push(n === span.from ? span.to : span.from);
  }

  const rerouted = new Set(cuts.map(root));
  // A link that used to serve just one CDU can become a common feed.
  // Bound transfer in both directions at each cut of the retained tree.
  if (sizing) {
    const load = new Float64Array(nodes.length), capacity = new Float64Array(nodes.length);
    for (const run of network.runs) {
      if (run.kind === 'branch') load[node(run.points[0], group(run), run.system)] += run.flowLpm ?? 0;
      if (run.kind === 'riser' && run.equipmentId) {
        capacity[node(run.points[0], group(run), run.system)] += sizing.pumpFlow.get(run.equipmentId) ?? 0;
      }
    }
    for (const start of rerouted) {
      const order = [start], incoming = new Map<number, Span>();
      for (const n of order) for (const span of adjacent[n]) {
        if (span === incoming.get(n)) continue;
        const other = span.from === n ? span.to : span.from;
        incoming.set(other, span);
        order.push(other);
      }
      for (let i = order.length-1; i > 0; i--) {
        const n = order[i], span = incoming.get(n)!;
        const up = span.from === n ? span.to : span.from;
        load[up] += load[n];
        capacity[up] += capacity[n];
      }
      for (const [n, span] of incoming) {
        // A retained landing between tees can carry the flow of several
        // pumps even when the socket riser originally owned that span.
        const sharedLanding = (span.owner.kind === 'riser' || span.owner.kind === 'drop')
          && adjacent[span.from].size > 1 && adjacent[span.to].size > 1;
        if (span.owner.part !== 'link' && !sharedLanding) continue;
        const transfer = Math.max(Math.min(load[n], capacity[start]-capacity[n]),
          Math.min(load[start]-load[n], capacity[n]));
        span.dnMM = Math.max(span.dnMM, sizing.diameter(transfer));
      }
    }
  }
  const runs = network.runs.flatMap(run => {
    const path = paths.get(run);
    if (!path || !rerouted.has(root(path[0].from))) return [run];
    // Do not leave overlapping copies of a feed in the drawing or bill of
    // materials. The retained owner carries the larger physical bore.
    const redundant = (span: Span) => span.removed || (span.owner !== run && run.part === 'link');
    if (!path.some(p => redundant(p.span) || (p.span.owner === run && p.span.dnMM > run.dnMM))) return [run];
    const parts: PipeRun[] = [];
    let part: PipeRun | undefined;
    for (const { span, from, to } of path) {
      if (redundant(span)) { part = undefined; continue; }
      if (!part || part.dnMM !== span.dnMM) {
        const id = parts.length ? `${run.id}:span${parts.length + 1}` : run.id;
        part = { ...run, id, dnMM: span.dnMM, points: [nodes[from].position] };
        // Only the first section attaches to the CDU flange. Do not count
        // another riser or assign another pump to the shared section.
        if (parts.length && (run.kind === 'riser' || run.kind === 'drop')) {
          part.kind = 'header';
          part.part = 'link';
          delete part.equipmentId;
        }
        parts.push(part);
      }
      part.points.push(nodes[to].position);
    }
    return parts;
  });
  const ids = new Set(runs.map(run => run.id));
  return { ...network, runs, fittings: network.fittings.filter(f => !f.runId || ids.has(f.runId)) };
}
