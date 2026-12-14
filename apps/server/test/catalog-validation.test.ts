import { afterEach, describe, expect, it } from 'vitest';
import { CATALOG, CABLE_TYPES, findCatalogItem } from '../../../packages/core/src/catalog/catalog.ts';
import { cableTypeErrors, catalogItemErrors, catalogLibraryErrors, projectCatalogImageErrors } from '../src/catalogStore.ts';
import { isModelAllowed, setModelIndex } from '../../web/src/viewer/modelIndex.ts';
import { modelUrl } from '../../web/src/viewer/models.ts';

const rack = () => structuredClone(findCatalogItem('cpu-rack-2s-20')!);
const withCurve = (airflowCurve: unknown) => { const base = rack(); return { ...base, cooling: { ...base.cooling!, airflowCurve } }; };

// What the library's checks let through, measured before this was seen to: a cooling curve of [null] (it crashed
// analyzeProject for every project with that rack), negative power, clearance and cost, and a model file of
// "../../api/something/x.glb" — the model allowlist looked at the name after the last slash only, so the URL
// /assets/models/../../api/something/x.glb was allowed.
describe("the library's checks", () => {
  afterEach(() => setModelIndex(null));

  it('a cooling curve is a curve: temperatures and flows, finite, the temperatures in order', () => {
    expect(catalogItemErrors(withCurve([[20, 1], [30, 1.5]]))).toEqual([]);
    expect(catalogItemErrors(withCurve([null]))).toEqual(['item.cooling.airflowCurve: expected [[temperature °C, flow]…] with finite numbers']);
    expect(catalogItemErrors(withCurve([[20, 1], [10, 1.5]]))).toEqual(['item.cooling.airflowCurve: temperatures must increase']);
    expect(catalogItemErrors(withCurve([[20, 1], [20, 1.5]]))).toEqual(['item.cooling.airflowCurve: temperatures must increase']);
    // a point that is not two finite numbers: null passes the range comparisons, and is 0 in the arithmetic
    expect(catalogItemErrors(withCurve([[null, 1]]))).toEqual(['item.cooling.airflowCurve: expected [[temperature °C, flow]…] with finite numbers']);
    expect(catalogItemErrors(withCurve([[20, null]]))).toEqual(['item.cooling.airflowCurve: expected [[temperature °C, flow]…] with finite numbers']);
    expect(catalogItemErrors(withCurve([[Infinity, 1]]))).toEqual(['item.cooling.airflowCurve: expected [[temperature °C, flow]…] with finite numbers']);
    const liquid = rack();
    liquid.cooling!.liquidFlowCurve = [['x', 1]] as unknown as [number, number][];
    expect(catalogItemErrors(liquid)).toEqual(['item.cooling.liquidFlowCurve: expected [[temperature °C, flow]…] with finite numbers']);
    // on the way into a project as well
    expect(projectCatalogImageErrors({ catalogExtensions: [withCurve([null])] })).toEqual(['catalogExtensions[0].cooling.airflowCurve: expected [[temperature °C, flow]…] with finite numbers']);
  });

  it('what cannot be negative is not', () => {
    const negative = (change: (it: ReturnType<typeof rack>) => void) => { const it = rack(); change(it); return catalogItemErrors(it); };
    expect(negative((it) => { it.clearance.front = -1; })).toEqual(['item.clearance: front/rear/sides must be ≥ 0']);
    expect(negative((it) => { it.cost.installHours = -2; })).toEqual(['item.cost: capexUSD/installHours/leadTimeWeeks must be ≥ 0']);
    expect(negative((it) => { it.power!.typicalKW = -1; it.power!.peakKW = -1; })).toEqual(['item.power: nothing negative; voltageV > 0']);
    expect(negative((it) => { it.power!.voltageV = 0; })).toEqual(['item.power: nothing negative; voltageV > 0']);
  });

  it("a cable's numbers are not negative", () => {
    const cable = structuredClone(CABLE_TYPES[0]);
    expect(cableTypeErrors(cable)).toEqual([]);
    expect(cableTypeErrors({ ...cable, transceiverW: -1 })).toEqual(['cable.transceiverW: must be ≥ 0']);
    expect(cableTypeErrors({ ...cable, gbps: 0 })).toEqual(['cable.gbps: must be > 0']);
  });

  it('a model file is a file of the models directory, by its name', () => {
    const withGlb = (glb: string) => { const base = rack(); return { ...base, asset: { ...base.asset!, glb } }; };
    expect(catalogItemErrors(withGlb('../../api/something/generic_rack_eia48_dlc.glb'))).toEqual(['item.asset.glb: a .glb file name — letters, digits, . _ -']);
    expect(catalogItemErrors(withGlb('generic_rack_eia48_dlc.glb'))).toEqual([]);
    expect(projectCatalogImageErrors({ catalogExtensions: [withGlb('../x.glb')] })).toEqual(['catalogExtensions[0].asset.glb: a .glb file name — letters, digits, . _ -']);
  });

  it('everything the app ships with passes the checks', () => {
    const errors = [...CATALOG.flatMap((item) => catalogItemErrors(item)), ...CABLE_TYPES.flatMap((cable) => cableTypeErrors(cable))];
    expect(errors).toEqual([]);
    expect(catalogLibraryErrors({ items: CATALOG.slice(0, 5), cables: CABLE_TYPES.slice(0, 5) })).toEqual([]);
  });
});

describe('the model allowlist', () => {
  afterEach(() => setModelIndex(null));

  it('a model URL is a file of the models directory: not a path that climbs out of it, whatever it ends in', async () => {
    setModelIndex(['generic_rack_eia48_dlc.glb']);
    expect(await isModelAllowed('/assets/models/generic_rack_eia48_dlc.glb?v=1')).toBe(true);
    expect(await isModelAllowed('https://studio.example/assets/models/generic_rack_eia48_dlc.glb')).toBe(true);
    expect(await isModelAllowed('/assets/models/../../api/something/generic_rack_eia48_dlc.glb')).toBe(false);
    expect(await isModelAllowed('/assets/models/%2e%2e/generic_rack_eia48_dlc.glb')).toBe(false);
    expect(await isModelAllowed('/assets/other/generic_rack_eia48_dlc.glb')).toBe(false);
  });

  it('an item whose model file is not a file name has no model URL', () => {
    const withGlb = (glb: string) => { const base = rack(); return { ...base, asset: { ...base.asset!, glb } }; };
    expect(modelUrl(withGlb('../../api/x.glb'))).toBe(null);
    const modelled = CATALOG.find((item) => item.asset?.glb)!;
    expect(modelUrl(modelled)).toMatch(/^\/assets\/models\/[\w.-]+\.glb$/);
  });
});
