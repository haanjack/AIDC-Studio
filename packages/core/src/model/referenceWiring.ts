import type { CatalogItem, ClosWiringPolicy, ScaleOutNetwork } from './types.ts';

/** Use the same fabric for the SU preview, hall sizing and installed equipment.
 * A new port mode invalidates a spine and plane split chosen for the old mode. */
export function scaleOutForSwitch(current:ScaleOutNetwork, previous:CatalogItem|undefined, next:CatalogItem) {
  const sw=next.switch!;
  const fabric=sw.alternateFabrics?.includes(current.fabric)?current.fabric:sw.fabric;
  const compatible=current.fabric===fabric&&previous?.switch?.portGbps===sw.portGbps;
  return {...current,switchCatalogId:next.id,fabric,...(compatible?{}:{
    spineSwitchCatalogId:undefined,planes:undefined,planesPerNic:undefined,loadBalancing:undefined,
  })};
}

// NVIDIA NVL72 Enterprise network architecture, Tables 5–6: two racks share a leaf
// group, with paired spines per plane. Rail count and port speeds come from the equipment.
export const NVL72_ENTERPRISE_WIRING: Readonly<ClosWiringPolicy> = {
  racksPerLeafGroup: 2, uplinksFromDemand: true, uniformSpineLinks: true, spineGroupSize: 2,
};

export function validClosWiring(value: unknown): value is ClosWiringPolicy {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const w = value as Record<string, unknown>;
  return [w.racksPerLeafGroup, w.spineGroupSize].every(n => n === undefined || (typeof n === 'number' && Number.isSafeInteger(n) && n >= 1))
    && [w.singleChassis, w.uplinksFromDemand, w.uniformSpineLinks].every(v => v === undefined || typeof v === 'boolean');
}

/** Decode the implicit wiring policy in older saved network designs. */
export function wiringForDesign(so: ScaleOutNetwork): ClosWiringPolicy {
  if (so.closWiring) return so.closWiring;
  if (so.topology !== 'rail-optimized' || so.accessPlacement === 'rack-top') return {};
  if (so.referenceDesign && so.switchCatalogId === 'nvidia-q3400' && (so.planes ?? 1) === 1
    && (!so.spineSwitchCatalogId || so.spineSwitchCatalogId === so.switchCatalogId)) return {uniformSpineLinks: true};
  if (so.switchCatalogId === 'nvidia-sn5600-128x400' && so.planes === 2 && so.planesPerNic === 2
    && so.oversubscription === 1) return {...NVL72_ENTERPRISE_WIRING};
  return {};
}
