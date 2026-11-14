import { expect, it } from 'vitest';
import { createReferenceProject, findCatalogItem, type Containment, type EquipmentInstance } from '../src/index.ts';
import { containmentPrims } from '../src/scene/shell.ts';
import { primAabb } from '../src/scene/prims.ts';

const project = createReferenceProject({ pods: 1, racksPerRow: 1, calibrate: false }).project;
const hall = project.halls[0];
const rack = project.equipment.find(e => findCatalogItem(e.catalogId)?.category === 'gpu-rack')!;
const { w, d, h } = findCatalogItem(rack.catalogId)!.dims;
const containment: Containment = { ...project.containments[0], rect: { x: 2, y: 2, w: 3*w, d: 1.2 }, height: h+.5, ductedToPlenum: false, roof: true };

it.each([false, true])('fills only equipment gaps, including elevated cabinet gaps, along either aisle axis (rotated=%s)', rotated => {
  let c = structuredClone(containment);
  let equipment: EquipmentInstance[] = [0, 2].map((col, i) => ({ ...rack, id: `rack-${i}`, rotationDeg: 0, position: { x: 2+(col+.5)*w, y: 2-d/2 }, elevation: i === 0 ? .25 : 0 }));
  if (rotated) {
    c.rect = { x: c.rect.y, y: c.rect.x, w: c.rect.d, d: c.rect.w };
    equipment = equipment.map(e => ({ ...e, rotationDeg: 90, position: { x: e.position.y, y: e.position.x } }));
  }
  const panels = containmentPrims(c, hall, equipment).filter(p => p.emitter === 'containment-panel');
  const bounds = panels.map(primAabb);
  // Independent coverage samples: every empty cell is blanked exactly once, every cabinet cell zero times.
  for (let a = .013; a < 3*w; a += .037) for (let z = .011; z < c.height; z += .041) {
    const covered = (a < w && z > .25 && z < .25+h) || (a > 2*w && z < h);
    for (const [side, p] of [1.95, 3.25].entries()) {
      const x = rotated ? p : 2+a, y = rotated ? 2+a : p;
      const count = bounds.filter(b => x > b.min.x && x < b.max.x && y > b.min.y && y < b.max.y && z > b.min.z && z < b.max.z).length;
      expect(count, `side=${side}, a=${a}, z=${z}`).toBe(side === 0 && covered ? 0 : 1);
    }
  }
  expect(panels.every(p => p.meta?.source === 'derived-equipment-envelopes')).toBe(true);
  expect(new Set(panels.map(p => p.id)).size).toBe(panels.length);
  expect(containmentPrims(c, hall, [...equipment].reverse())).toEqual(containmentPrims(c, hall, equipment));
});

it('keeps roof and doors but adds no veil over two fully populated boundary rows', () => {
  const c = { ...containment, height: h, endDoors: true, rect: { ...containment.rect, w: 2*w } };
  const equipment = [0, 1].flatMap(row => [0, 1].map(col => ({ ...rack, id: `r-${row}-${col}`, rotationDeg: 0 as const, position: { x: 2+(col+.5)*w, y: row ? 3.2+d/2 : 2-d/2 }, elevation: 0 })));
  const prims = containmentPrims(c, hall, equipment);
  expect(prims.filter(p => p.emitter === 'containment-panel')).toHaveLength(0);
  expect(prims.filter(p => p.emitter === 'containment-roof')).toHaveLength(1);
  expect(prims.filter(p => p.emitter === 'door')).toHaveLength(2);
});

it('does not remove blanking for a cabinet in another hall or away from the boundary plane', () => {
  const unrelated = [{ ...rack, hallId: 'another-hall', position: { x: 2+w/2, y: 2-d/2 } }, { ...rack, position: { x: 2+w/2, y: 1.9-d/2 } }];
  const panels = (equipment: EquipmentInstance[]) => containmentPrims(containment, hall, equipment).filter(p => p.emitter === 'containment-panel');
  expect(panels(unrelated)).toEqual(panels([]));
});
