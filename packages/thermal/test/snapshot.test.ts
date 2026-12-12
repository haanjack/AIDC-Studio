import { describe, expect, it } from 'vitest';
import { createNvidiaReferenceProject, exportUsda, findCatalogItem } from '../../core/src/index.ts';
import { buildThermalCase, thermalSnapshotFromResult, type ThermalResult } from '../src/index.ts';

describe('thermalSnapshotFromResult front-vector sampling', () => {
  it('samples the true inlet face (−X at 90°, +X at 270°) outside the solid cell', () => {
    const { project } = createNvidiaReferenceProject({ pods: 1 });
    const hall = project.halls[0];
    const template = project.equipment.find((e) => e.hallId === hall.id && e.catalogId.includes('rack'))!;
    const r90 = { ...template, id: 'r-90', tag: 'R-90', position: { x: 5, y: 5 }, rotationDeg: 90 as const };
    const r270 = { ...template, id: 'r-270', tag: 'R-270', position: { x: 5, y: 9 }, rotationDeg: 270 as const };
    const p = { ...project, equipment: [r90, r270] };

    // 10×14×4 m grid at 0.5 m: x < 5 is 22 °C, x > 5 is 42 °C, and the solid rack cells at x = 5 are 18 °C.
    const cs = 0.5, nx = 20, ny = 28, nz = 8;
    const temp = new Float32Array(nx * ny * nz);
    const solid = new Uint8Array(nx * ny * nz);
    for (let k = 0; k < nz; k++) {
      for (let j = 0; j < ny; j++) {
        for (let i = 0; i < nx; i++) {
          const x = (i + 0.5) * cs;
          const idx = i + nx * (j + ny * k);
          if (Math.abs(x - 5) < 0.6) {
            solid[idx] = 1;
            temp[idx] = 18;
          } else {
            temp[idx] = x < 5 ? 22 : 42;
          }
        }
      }
    }
    const result = {
      grid: { nx, ny, nz, cellSize: cs, origin: { x: 0, y: 0, z: 0 } },
      temperature: temp,
      velocity: new Float32Array(nx * ny * nz * 3),
      solid,
      metrics: {
        step: 100, converged: true, maxInletC: 42, avgInletC: 32, rciHi: 100, rciLo: 100, shi: 0,
        airHeatKW: 10, removedKW: 10, balanceError: 0, residual: 0,
        racks: [
          { id: 'r-90', tag: 'R-90', inletAvgC: 22, inletMaxC: 22, exhaustC: 42, airflowM3s: 1 },
          { id: 'r-270', tag: 'R-270', inletAvgC: 42, inletMaxC: 42, exhaustC: 22, airflowM3s: 1 },
        ],
        coolers: [], hotspots: [],
      },
      options: { hallId: hall.id, cellSize: cs, loadFactor: 1 },
      warnings: [],
    } as unknown as ThermalResult;

    const snap = thermalSnapshotFromResult(p, hall.id, result, '2026-12-12T00:00:00Z');
    const s90 = snap.racks.find((r) => r.id === 'r-90')!;
    const s270 = snap.racks.find((r) => r.id === 'r-270')!;
    // 90° faces −X (x < 5 → 22 °C); 270° faces +X (x > 5 → 42 °C), never blended with the 18 °C solid cell.
    expect(s90.inletBandsC).toEqual([22, 22, 22]);
    expect(s270.inletBandsC).toEqual([42, 42, 42]);
  });

  it('blocks Y-oriented containment walls on X faces, keeps end-door undercut on Y faces, and filters solid plenum sink cells', () => {
    const { project } = createNvidiaReferenceProject({ pods: 1 });
    const hall = project.halls[0];
    const p = structuredClone(project);
    p.containments = [{
      id: 'hac-y', hallId: hall.id, kind: 'hot-aisle',
      rect: { x: 4, y: 2, w: 1.8, d: 8 }, height: 2.4, roof: true, endDoors: true, ductedToPlenum: false,
    }];
    // Place a full-height column overlapping a cooler footprint to verify solid plenum cells are excluded from sinkCells.
    const crah = p.equipment.find((e) => e.hallId === hall.id && findCatalogItem(e.catalogId)?.category === 'crah')!;
    p.halls[0].keepouts = [{ id: 'col-1', kind: 'column', rect: { x: crah.position.x - 0.3, y: crah.position.y - 0.3, w: 0.6, d: 0.6 } }];

    const c = buildThermalCase(p, { hallId: hall.id, cellSize: 0.5, loadFactor: 1 });
    const { nx, ny, origin, cellSize: h } = c.grid;
    const if0 = Math.round((4 - origin.x) / h);
    const jf0 = Math.round((2 - origin.y) / h);
    const midI = Math.floor((4.9 - origin.x) / h);
    const midJ = Math.floor((6.0 - origin.y) / h);
    const uIdx = (i: number, j: number, k: number) => i + (nx + 1) * (j + ny * k);
    const vIdx = (i: number, j: number, k: number) => i + nx * (j + (ny + 1) * k);
    // Long side wall along X (if0) is blocked even at floor k = 0; end door along Y (jf0) has undercut open at k = 0 and blocked at k = 1.
    expect(c.flagU[uIdx(if0, midJ, 0)]).toBe(1);
    expect(c.flagV[vIdx(midI, jf0, 0)]).toBe(0);
    expect(c.flagV[vIdx(midI, jf0, 1)]).toBe(1);

    // Every cooler sinkCell in the plenum must be fluid (not solid).
    let sinkTotal = 0;
    for (const cooler of c.coolers) {
      for (const idx of cooler.sinkCells) {
        sinkTotal++;
        expect(c.solid[idx]).toBe(0);
      }
    }
    expect(sinkTotal).toBeGreaterThan(0);

    // USD export places Y-oriented end doors on South/North ends rather than West/East.
    const usda = exportUsda(p);
    expect(usda).toContain('Door_South');
    expect(usda).toContain('Door_North');
  });
});
