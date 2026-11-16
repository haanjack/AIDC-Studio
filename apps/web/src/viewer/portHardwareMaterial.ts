import type {cablePlugGeometry} from './cablePlugGeometry.ts';
import {industrialMaterial,cableJacketMaterial} from './assets/surfaceMaps.ts';

export type PortHardwareKind=keyof ReturnType<typeof cablePlugGeometry>;
export const PORT_HARDWARE_COLORS={metal:'#c4cdd5',dark:'#111820',optic:'#4387b6',copper:'#dce6eb',contact:'#c2a15e'} as const;

/** Shared by project, selected leads and reference aisle. Callers own materials;
 * cached surface maps are shared. Plastic is lit and opaque in GLB/Godot too. */
export function portHardwareMaterial(kind:PortHardwareKind,color:string) {
  if(kind==='boot')return cableJacketMaterial(color);
  const metallic=kind==='metal'||kind==='contact';
  const material=industrialMaterial(metallic?'brushed':'powder',color,metallic?.8:0);
  material.name=`aidc-pluggable-${kind}`;
  material.roughness=kind==='metal'?.56:kind==='contact'?.46:.76;
  material.normalScale.setScalar(metallic?.35:.06);
  material.clearcoat=0;
  return material;
}
