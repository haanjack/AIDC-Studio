import { describe, expect, it } from 'vitest';
import { Line3, Plane, Vector3 } from 'three';
import {
  analyzeProject, buildHallPrims, cduWorldPorts, createGpuExampleProject, duplicateHall,
  estimateTrayThermals, evaluateHydraulics, EXAMPLE_TRAY_THERMAL_ASSUMPTIONS, findCatalogItem, heliosManifoldInlet, pipeOdM, prepareHydraulics, rehearseCduOutage, type PipeRun,
} from '../../../packages/core/src/index.ts';

function sample() {
  const project = createGpuExampleProject('mi355x', 128);
  const [hall] = project.halls;
  const aRack = project.equipment.find(e => e.tag === 'SU01-A-01')!;
  const bRack = project.equipment.find(e => e.tag === 'SU01-B-01')!;
  const aCdu = project.equipment.find(e => e.tag === 'SU01-A-CDU1')!;
  const bCdu = project.equipment.find(e => e.tag === 'SU01-B-CDU1')!;
  hall.tcsRouting = { mode: 'direct-hose', rackCdus: { [aRack.id]: aCdu.id, [bRack.id]: bCdu.id } };
  return { project, hall, aRack, bRack, aCdu, bCdu };
}

function expectSeparatedHoses(hoses: PipeRun[], minGapM = 0) {
  const segments = hoses.map(hose => {
    const points = hose.points.map(point => new Vector3(point.x, point.y, point.z));
    return points.slice(1).map((point, index) => new Line3(points[index], point));
  });
  const a = new Vector3(), b = new Vector3();
  for (const [i, hose] of hoses.entries()) for (let j = i + 1; j < hoses.length; j++) {
    const clearance = (pipeOdM(hose.dnMM) + pipeOdM(hoses[j].dnMM)) / 2 + minGapM - 1e-7;
    const overlap = segments[i].some(p => segments[j].some(q => p.distanceSqToLine3(q, a, b) < clearance ** 2));
    expect(overlap, `${hose.id} / ${hoses[j].id}`).toBe(false);
  }
  return segments;
}

describe('hall cooling routing', () => {
  it('uses the same assigned CDU and hose endpoints in scene geometry and the hydraulic graph', () => {
    const { project, hall, aRack, bRack, aCdu, bCdu } = sample();
    const analysis = analyzeProject(project);
    const scene = buildHallPrims(project, analysis, { hallId: hall.id, detail: 'hall' });
    const prepared = prepareHydraulics(project, hall.id);
    const hoses = scene.pipes!.runs.filter(run => run.medium === 'hose');
    expect(hoses).toHaveLength(4);
    expect(scene.pipes!.runs).toHaveLength(4);
    expect(scene.prims.filter(prim => prim.emitter === 'pipe' && prim.meta?.medium === 'hose').length).toBeGreaterThanOrEqual(4);
    for (const run of hoses) {
      expect(run.cduIds).toEqual([run.equipmentId === aRack.id ? aCdu.id : bCdu.id]);
      const calculated = prepared.network.runs.find(pipe => pipe.id === run.id)!;
      expect(calculated.points.slice(0, run.points.length)).toEqual(run.points);
      const handoff = scene.pipes?.rackConnections?.find(connection => connection.branchRunId === run.id);
      expect(calculated.points.at(-1)).toEqual(handoff?.points.at(-1) ?? run.points.at(-1));
    }
    const result = evaluateHydraulics(project, prepared);
    expect(result.converged).toBe(true);
    expect(result.loops.map(loop => [loop.rackIds, loop.cduIds])).toEqual([
      [[aRack.id], [aCdu.id]], [[bRack.id], [bCdu.id]],
    ]);
    for (const rack of result.racks) {
      expect(rack.flowLpm).toBeGreaterThan(0);
      expect(rack.dpKPa).toBeGreaterThan(0);
    }
  });

  it('limits a CDU outage to its assigned racks while the shared header can redistribute flow', () => {
    const { project, hall, aRack, bRack, aCdu, bCdu } = sample();
    const input = { hallId: hall.id, cduId: aCdu.id, beforeSec: 20, outageSec: 90, recoverySec: 60,
      coolantLitersPerRack: 120, returnLimitC: 55, outageLoadPct: 100, jobs: [] };
    const run = rehearseCduOutage(project, input);
    const a = run.racks.find(rack => rack.id === aRack.id)!;
    const b = run.racks.find(rack => rack.id === bRack.id)!;
    expect(a.onSelectedLoop).toBe(true);
    expect(a.outageFlowLpm).toBe(0);
    expect(a.recoveredFlowLpm).toBeCloseTo(a.normalFlowLpm);
    expect(b.onSelectedLoop).toBe(false);
    expect(b.outageFlowLpm).toBeCloseTo(b.normalFlowLpm);
    expect(run.trayThermalRacks.map(rack => rack.id)).toEqual([aRack.id]);
    const trays = estimateTrayThermals(run.trayThermalRacks[0], EXAMPLE_TRAY_THERMAL_ASSUMPTIONS);
    expect(trays.length).toBeGreaterThan(0);
    expect(trays.every(tray => tray.minimumFlowLpm === 0 && tray.thermal === null)).toBe(true);
    expect(trays.every(tray => tray.flowPoints.some(point => point.second === input.outageSec && point.flowLpm > 0))).toBe(true);
    expect(() => rehearseCduOutage(project, { ...input, reserveCduId: bCdu.id })).toThrow('maintenance-reserve');
    hall.tcsRouting!.mode = 'shared-header';
    const shared = rehearseCduOutage(project, input);
    expect(shared.racks.every(rack => rack.onSelectedLoop && rack.outageFlowLpm > 0)).toBe(true);
  });

  it('uses actual hose crossings to sleeve a mechanical gallery divider', () => {
    const { project, hall, aRack, bRack, aCdu } = sample();
    hall.tcsRouting!.rackCdus = { [aRack.id]: aCdu.id, [bRack.id]: aCdu.id };
    aCdu.position.y = 2;
    const id = `cdu-gallery-wall:${hall.id}:0:front`;
    const wall = {
      id, hallId: hall.id, kind: 'room-partition', axis: 'x', rect: { x: 0, y: 3.7, w: hall.width, d: 0.2 },
      galleryBoundary: 'front', dividerHeightM: hall.clearHeight, positions: 0, zone: 'separate-room',
    } satisfies NonNullable<typeof project.reservations>[number];
    project.reservations = [wall];
    const scene = buildHallPrims(project, null, { hallId: hall.id });
    const hoses = scene.pipes!.runs.filter(run => run.medium === 'hose');
    expect(hoses).toHaveLength(4);
    expectSeparatedHoses(hoses, .02);
    const launchXs = [...hoses].sort((a, b) => a.points[0].x - b.points[0].x);
    expect(launchXs.map(hose => hose.system)).toEqual(['tcs-supply', 'tcs-supply', 'tcs-return', 'tcs-return']);
    const panels = scene.prims.filter(prim => prim.refId === id && prim.emitter === 'partition');
    expect(panels.length).toBeGreaterThan(1);
    for (const hose of hoses) {
      const j = hose.points.findIndex(point => point.y > 3.9);
      const start = hose.points[j - 1], end = hose.points[j];
      expect(start.y).toBeLessThan(3.7);
      expect(start.x).toBeCloseTo(end.x, 6);
      expect(start.z).toBeCloseTo(end.z, 6);
      expect(panels.some(panel => panel.a.x < start.x && panel.b.x > start.x
        && panel.a.z < start.z && panel.b.z > start.z)).toBe(false);
    }
    project.reservations = [{ ...wall, galleryBoundary: 'end' }];
    expect(prepareHydraulics(project, hall.id).network.runs).toHaveLength(0);
  });

  it('keeps missing assignments isolated and remaps valid assignments on hall duplication', () => {
    const { project, hall, aRack, bRack, aCdu } = sample();
    hall.tcsRouting!.rackCdus[bRack.id] = 'missing-cdu';
    const prepared = prepareHydraulics(project, hall.id);
    const result = evaluateHydraulics(project, prepared);
    expect(prepared.network.runs.filter(run => run.medium === 'hose').every(run => run.equipmentId === aRack.id)).toBe(true);
    expect(result.racks.find(rack => rack.equipmentId === bRack.id)).toMatchObject({ status: 'isolated', flowLpm: 0 });
    const copied = duplicateHall(project, hall.id, { withLayout: true });
    const copiedHall = copied.project.halls.find(item => item.id === copied.hallId)!;
    const clonedRack = copied.project.equipment.find(item => item.hallId === copied.hallId && item.tag === aRack.tag)!;
    const clonedCdu = copied.project.equipment.find(item => item.hallId === copied.hallId && item.tag === aCdu.tag)!;
    expect(copiedHall.tcsRouting?.rackCdus).toEqual({ [clonedRack.id]: clonedCdu.id });
  });

  it('feeds individual rack hoses from the shared header and keeps the remaining CDU connected during an outage', () => {
    const { project, hall, aCdu } = sample();
    hall.tcsRouting = { mode: 'header-hose', rackCdus: {} };
    const prepared = prepareHydraulics(project, hall.id);
    const scene = buildHallPrims(project, analyzeProject(project), { hallId: hall.id });
    const hoses = prepared.network.runs.filter(run => run.medium === 'hose');
    expect(hoses).toHaveLength(4);
    for (const hose of hoses) {
      expect(hose.cduPort).toBeUndefined();
      const drawn = scene.pipes!.runs.find(run => run.id === hose.id)!;
      expect(hose.points.slice(0, drawn.points.length)).toEqual(drawn.points);
      const branchStart = prepared.graph.edges.find(edge => edge.runIds?.includes(hose.id))!.from;
      expect(prepared.graph.edges.some(edge => edge.runIds?.some(id => id.endsWith(':row')) &&
        (edge.to === branchStart || edge.from === branchStart))).toBe(true);
    }
    expect(evaluateHydraulics(project, prepared).racks.every(rack => rack.flowLpm > 0)).toBe(true);
    const rehearsal = rehearseCduOutage(project, { hallId: hall.id, cduId: aCdu.id, beforeSec: 20,
      outageSec: 90, recoverySec: 60, coolantLitersPerRack: 120, returnLimitC: 55, outageLoadPct: 100, jobs: [] });
    expect(rehearsal.racks.every(rack => rack.onSelectedLoop && rack.outageFlowLpm > 0)).toBe(true);
  });

  it('lands Helios header hoses on the two modeled rear manifold inlets', () => {
    const project = createGpuExampleProject('helios-mi455x', 216);
    const [hall] = project.halls;
    hall.tcsRouting = { mode: 'header-hose', rackCdus: {} };
    const { network } = prepareHydraulics(project, hall.id);
    const hoses = network.runs.filter(run => run.medium === 'hose');
    expect(hoses).toHaveLength(6);
    for (const rackId of new Set(hoses.map(hose => hose.equipmentId))) {
      expectSeparatedHoses(hoses.filter(hose => hose.equipmentId === rackId), .02);
    }
    for (const hose of hoses) {
      const rack = project.equipment.find(item => item.id === hose.equipmentId)!;
      const model = findCatalogItem(rack.catalogId)!;
      const angle = rack.rotationDeg * Math.PI / 180;
      const circuit = hose.system === 'tcs-supply' ? 'supply' : 'return';
      const local = heliosManifoldInlet(model.dims, circuit);
      expect(hose.points.at(-1)).toEqual({
        x: rack.position.x + Math.cos(angle) * local.x - Math.sin(angle) * local.y,
        y: rack.position.y + Math.sin(angle) * local.x + Math.cos(angle) * local.y,
        z: (rack.elevation ?? 0) + local.z,
      });
    }
  });

  it.each(['shared-header', 'header-hose'] as const)(
    'keeps the in-hall Helios return row headers at the cross-header elevation in %s mode',
    mode => {
      const project = createGpuExampleProject('helios-mi455x', 216);
      const [hall] = project.halls;
      hall.tcsRouting = { mode, rackCdus: {} };
      const prepared = prepareHydraulics(project, hall.id);
      const returns = prepared.network.runs.filter(run => run.system === 'tcs-return');
      const rows = returns.filter(run => run.part === 'row');
      const links = returns.filter(run => run.part === 'link');
      const cross = returns.find(run => run.part === 'cross')!;
      const elevation = cross.points[0].z;
      expect(rows.length).toBeGreaterThan(0);
      expect(links.length).toBeGreaterThan(0);
      for (const run of [...rows, ...links]) {
        expect(run.points.every(point => point.z === elevation)).toBe(true);
      }
      for (const branch of returns.filter(run => run.kind === 'branch')) {
        expect(branch.points[0].z).toBe(elevation);
        expect(branch.points.at(-1)!.z).toBeLessThan(elevation);
      }
      const result = evaluateHydraulics(project, prepared);
      expect(result.converged).toBe(true);
      expect(result.racks.every(rack => rack.flowLpm >= rack.requiredFlowLpm)).toBe(true);
    },
  );

  it('keeps hoses independent when two racks share one assigned CDU', () => {
    const { project, hall, aRack, bRack, aCdu } = sample();
    hall.tcsRouting!.rackCdus[bRack.id] = aCdu.id;
    const prepared = prepareHydraulics(project, hall.id);
    const endpointsByRack = new Map<string, Set<number>>();
    for (const run of prepared.network.runs) {
      const nodes = endpointsByRack.get(run.equipmentId!) ?? new Set<number>();
      for (const edge of prepared.graph.edges) if (edge.runIds?.includes(run.id)) {
        nodes.add(edge.from);
        nodes.add(edge.to);
      }
      endpointsByRack.set(run.equipmentId!, nodes);
    }
    const a = endpointsByRack.get(aRack.id)!;
    const b = endpointsByRack.get(bRack.id)!;
    expect([...a].filter(node => b.has(node))).toHaveLength(0);
    expect(prepared.network.runs.every(run => run.medium === 'hose' && run.cduPort)).toBe(true);
    const result = evaluateHydraulics(project, prepared);
    expect(result.converged).toBe(true);
    expect(result.racks.every(rack => rack.flowLpm > 0)).toBe(true);
  });

  it('routes four hose pairs vertically from CDU roofs in a 512-GPU SU', () => {
    const project = createGpuExampleProject('mi355x', 512);
    const [hall] = project.halls;
    const cdus = project.equipment.filter(item => item.tag.endsWith('-CDU1'));
    const racks = project.equipment.filter(item => /^SU01-[AB]-0[1-4]$/.test(item.tag));
    hall.tcsRouting = { mode: 'direct-hose', rackCdus: Object.fromEntries(racks.map(rack =>
      [rack.id, cdus.find(cdu => cdu.rowId === rack.rowId)!.id])) };
    const prepared = prepareHydraulics(project, hall.id);
    const allHoses = prepared.network.runs.filter(run => run.medium === 'hose');
    expect(allHoses).toHaveLength(16);
    const segments = expectSeparatedHoses(allHoses);
    for (const cdu of cdus) {
      const model = findCatalogItem(cdu.catalogId)!;
      const ports = cduWorldPorts(cdu, model.dims, model.cdu?.pipeConnections);
      // Sample just past both elbows and before the nearest rack peels away.
      const sectionY = Math.max(...ports.filter(port => port.circuit === 'tcs').map(port => port.tip.y)) + .33;
      const section = new Plane(new Vector3(0, 1, 0), -sectionY);
      for (const system of ['tcs-supply', 'tcs-return']) {
        const runs = prepared.network.runs.filter(run => run.cduIds[0] === cdu.id && run.system === system);
        const hoses = runs.filter(run => run.medium === 'hose');
        expect(hoses).toHaveLength(4);
        const packed = hoses.map(hose => {
          const point = new Vector3();
          const path = segments[allHoses.indexOf(hose)];
          expect(path.some(segment => section.intersectLine(segment, point))).toBe(true);
          return point;
        });
        const spread = (axis: 'x' | 'z') => Math.max(...packed.map(point => point[axis])) - Math.min(...packed.map(point => point[axis]));
        expect(spread('x')).toBeCloseTo(.068, 2);
        expect(spread('z')).toBeCloseTo(.068, 2);
        const outlets = hoses.map(run => run.points[0]);
        const flange = ports.find(port => port.id === system)!;
        expect(runs).toHaveLength(4);
        expect(new Set(outlets.map(point => point.z))).toEqual(new Set([model.dims.h]));
        expect(new Set(outlets.map(point => point.x)).size).toBe(2);
        expect(new Set(outlets.map(point => point.y)).size).toBe(2);
        for (const hose of hoses) {
          expect(hose.cduPort).toEqual(flange.tip);
          const [first, next] = hose.points;
          expect(next.x).toBe(first.x);
          expect(next.y).toBe(first.y);
          expect(next.z).toBeGreaterThan(first.z);
        }
      }
    }
    expect(evaluateHydraulics(project, prepared).converged).toBe(true);
    const outage = rehearseCduOutage(project, { hallId: hall.id, cduId: cdus[0].id, beforeSec: 20,
      outageSec: 90, recoverySec: 60, coolantLitersPerRack: 120, returnLimitC: 55, outageLoadPct: 100, jobs: [] });
    const affected = outage.racks.filter(rack => rack.outageFlowLpm === 0);
    expect(affected.map(rack => rack.id).sort()).toEqual(racks.filter(rack => rack.rowId === cdus[0].rowId).map(rack => rack.id).sort());
  });

  it('keeps all hose pairs clear of each other when two CDUs serve a 1024-GPU SU', () => {
    const project = createGpuExampleProject('mi355x', 1024);
    const [hall] = project.halls;
    const racks = project.equipment.filter(item => findCatalogItem(item.catalogId)?.category === 'gpu-rack');
    const cdus = project.equipment.filter(item => findCatalogItem(item.catalogId)?.category === 'cdu');
    const rackCdus = Object.fromEntries(racks.map(rack => {
      const nearest = cdus.filter(cdu => cdu.rowId === rack.rowId)
        .sort((a, b) => Math.abs(a.position.y - rack.position.y) - Math.abs(b.position.y - rack.position.y))[0];
      return [rack.id, nearest.id];
    }));
    hall.tcsRouting = { mode: 'direct-hose', rackCdus };
    const prepared = prepareHydraulics(project, hall.id);
    const hoses = prepared.network.runs.filter(run => run.medium === 'hose');
    const scene = buildHallPrims(project, analyzeProject(project), { hallId: hall.id, detail: 'hall' });
    expect(racks).toHaveLength(16);
    expect(hoses).toHaveLength(32);
    expect(prepared.network.rackConnections).toHaveLength(32);
    expect(scene.pipes?.rackConnections).toEqual(prepared.network.rackConnections);
    expect(prepared.solution.converged).toBe(true);
    expectSeparatedHoses(hoses);
  });
});
