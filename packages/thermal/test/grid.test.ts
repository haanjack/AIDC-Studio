import { describe, expect, it } from 'vitest';
import { resolveCatalog, withCatalog } from '../../core/src/index.ts';
import { buildThermalCase, type ThermalOptions } from '../src/index.ts';
import { simpleHall } from './simple-hall.ts';

// The grid is laid over the hall (or over the region asked for) with cells of one size, and its extent was rounded to the
// nearest cell. Measured before this was seen to: in a 10.18 m hall at 0.4 m the grid was 10.0 m, and a unit standing at
// x = 10.10 m — inside the hall — fell outside it and was left out without a word (0 racks in the case). And a region
// narrower than four cells was padded to four, the padding being fluid: the crop was open at its side.
describe('the grid over the hall', () => {
  const build = (hall: ReturnType<typeof simpleHall>, options: Partial<ThermalOptions>) =>
    withCatalog(resolveCatalog(hall.project, null), () => buildThermalCase(hall.project, { loadFactor: 1, ...options, hallId: hall.hallId } as ThermalOptions));

  it('reaches past everything in the hall: nothing inside the hall falls outside it', () => {
    const field = build(simpleHall({ hallW: 10.18, rackKW: 10, rackFlow: 1, rackW: .15, rackX: 10.1 }), { cellSize: .4 });
    expect(field.grid.nx * field.grid.cellSize).toBeGreaterThanOrEqual(10.18);
    expect(field.racks.map((rack) => rack.tag)).toEqual(['R1']);
    expect(field.warnings.join('\n')).toMatch(/Grid .* is laid over the declared/);
  });

  it('a hall that is a whole number of cells is left as it is', () => {
    const field = build(simpleHall(), { cellSize: .5 });
    expect([field.grid.nx, field.grid.ny]).toEqual([20, 20]);
    expect(field.warnings.join('\n')).not.toMatch(/Grid .* is laid over the declared/);
  });

  it('a region narrower than the smallest grid is walled at its bounds, not padded with open air', () => {
    const region = { x: 4.5, y: 1, w: 1, d: 8 };
    const field = build(simpleHall({ rackKW: 10, rackFlow: 1 }), { cellSize: .5, region });
    const { nx, ny, nz, cellSize: h, origin } = field.grid;
    expect(nx).toBe(4);                                   // 2.0 m for 1.0 m asked: the smallest grid
    const at = (i: number, j: number, k: number) => i + nx * (j + ny * k);
    const beyond = (i: number, j: number) => origin.x + (i + .5) * h >= region.x + region.w;
    // every cell beyond what was asked for is solid, all the way up; and the region itself has air
    let walled = 0, open = 0;
    for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      if (beyond(i, j)) { if (field.solid[at(i, j, k)] === 1) walled++; else throw new Error(`cell ${i},${j},${k} is beyond the region and is not wall`); }
      else if (field.solid[at(i, j, k)] === 0) open++;
    }
    expect(walled).toBe(2 * ny * nz);
    expect(open).toBeGreaterThan(0);
    // the rack in the region is in the case
    expect(field.racks.map((rack) => rack.tag)).toEqual(['R1']);
  });
});
