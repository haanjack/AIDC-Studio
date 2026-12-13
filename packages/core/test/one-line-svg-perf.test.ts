// The one-line diagram of the HTML report (docs/html.ts) and of drawing sheet 611 (per hall). A one-line carries one load node
// per pod, so only a site of thousands of pods shows what this guards: oneLineSvg rebuilt its adjacency lists, the rank buckets
// and the fold groups by spreading the array so far on every node and edge (O(n²) element copies), and recomputed each node's
// barycentre inside the sort comparator. Best of n runs after a warm-up, as in perf-r4, so a busy CI worker does not flake.
import { describe, expect, it } from 'vitest';
import { oneLineSvg } from '../src/docs/svg/oneLine.ts';
import type { PowerAnalysis } from '../src/model/types.ts';

/** A site of `pods` 132 kW pods on one busway: the shape analyzePowerCtx emits for a hall of single-rack pods. */
function siteOf(pods: number): PowerAnalysis['oneLine'] {
  const nodes: NonNullable<PowerAnalysis['oneLine']>['nodes'] = [
    { id: 'util-1', kind: 'utility', label: 'Utility 1 · 200 MVA', ratingKVA: 200_000, path: 'A' },
    { id: 'xfmr-A', kind: 'transformer', label: 'Transformers A · 4 × 2500 kVA', ratingKVA: 10_000, path: 'A' },
    { id: 'swgr-A', kind: 'switchgear', label: 'LV Switchgear A', path: 'A' },
    { id: 'gen', kind: 'generator', label: 'Generators · 4 × 2500 kW', ratingKVA: 12_500 },
    { id: 'bus-A', kind: 'busway', label: 'Busway A', path: 'A' },
    { id: 'mech', kind: 'mech', label: 'Heat rejection plant', loadKW: 900 },
  ];
  const edges = [
    { from: 'util-1', to: 'xfmr-A' }, { from: 'xfmr-A', to: 'swgr-A' }, { from: 'gen', to: 'swgr-A' },
    { from: 'swgr-A', to: 'bus-A' }, { from: 'swgr-A', to: 'mech' },
  ];
  for (let i = 0; i < pods; i++) {
    nodes.push({ id: `load-pod-${i}`, kind: 'load', label: `Pod ${i} · 132 kW`, loadKW: 132, refs: [`eq-${i}`] });
    edges.push({ from: 'bus-A', to: `load-pod-${i}` });
  }
  return { nodes, edges };
}

describe('one-line diagram of a very large site', () => {
  it('is drawn in time that grows with the number of pods, not with its square', () => {
    const oneLine = siteOf(16_000);
    oneLineSvg(oneLine); // warm-up
    let best = Infinity;
    for (let i = 0; i < 5; i++) {
      const started = performance.now();
      const svg = oneLineSvg(oneLine);
      const elapsed = performance.now() - started;
      best = Math.min(best, elapsed);
      // a rank wider than ten folds its identical nodes into one box, so the diagram itself stays small
      expect(svg).toContain('load × 16000');
    }
    // ≈ 15 ms linear on the development machine; the quadratic form took ≈ 550 ms here
    expect(best).toBeLessThan(150);
  }, 60_000);
});
