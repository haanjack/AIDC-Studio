import {expect, it} from 'vitest';
import {CATALOG, findCatalogItem} from '../src/catalog/catalog.ts';
import {rackSlotMap} from '../src/layout/rackContents.ts';
import {rackMountingFrame} from '../src/layout/rackDevices.ts';

// Every rack the catalog ships is placed as it is: its mounting frame is made from its height in units (48 U when it says
// none), and the rack's devices are laid out in that frame. A rack whose frame is taller than the rack can take no device.
it('every rack of the shipped catalog fits its own mounting frame', () => {
  const racks = CATALOG.filter(item => item.category.endsWith('-rack'));
  expect(racks.length).toBeGreaterThan(20);
  // Measured before: the SambaNova SN40L-16 rack is 2.0 m and said no height in units, so it was given 48 U — 2.13 m — and
  // could not be placed in a scalable unit (su-rack-fit), its schematic said "Rack height exceeded", and its cabinet drew empty.
  expect(racks.filter(item => !rackMountingFrame(item, rackSlotMap(item, undefined, findCatalogItem)).fitsHeight).map(item => item.id)).toEqual([]);
});

it('the SambaNova SN40L-16 rack is a 42 U rack', () => {
  const rack = findCatalogItem('sambanova-sn40l-16')!;
  expect(rack.rackUnits).toBe(42);
  expect(rackTotal(rack)).toBe(42);
});

function rackTotal(rack: NonNullable<ReturnType<typeof findCatalogItem>>) {
  return rackSlotMap(rack, undefined, findCatalogItem).totalU;
}
