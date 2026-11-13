import { resolveCableColorCodes, type Project } from '@aidc/core';

export const CABLE_APPEARANCE={
 roce:{color:'#29b6ff',label:'cabling.visual.roce'},ethernet:{color:'#ffb347',label:'cabling.visual.ethernet'},oob:{color:'#c49aff',label:'cabling.visual.oob'},storage:{color:'#f275ba',label:'cabling.visual.storage'},ib:{color:'#52d6a0',label:'cabling.visual.ib'},other:{color:'#c8d1db',label:'cabling.visual.other'},
} as const;
export type CableVisualKind=keyof typeof CABLE_APPEARANCE;
export function cableAppearance(project: Pick<Project, 'cableColorCodes' | 'halls'>, hallId?: string) {
 const codes=resolveCableColorCodes(project,hallId);
 return Object.fromEntries(Object.entries(codes).map(([role,code])=>[role,{...code,label:CABLE_APPEARANCE[role as CableVisualKind].label}])) as Record<CableVisualKind,{color:string;meaning:string;label:string}>;
}
export type CablePalette = Record<CableVisualKind,{color:string;meaning?:string}>;
export function cableVisualKind(fabric:string,fabricKey?:string,scaleOutFabric=''):CableVisualKind{
 const name=fabric.toLowerCase(),scaleOut=fabricKey==='scale-out'||/scale.?out/.test(name);
 if(fabricKey==='oob'||/oob|mgmt|management/.test(name))return 'oob';
 if(fabricKey==='storage'||/storage/.test(name))return 'storage';
 if(fabricKey==='frontend'||/front.?end/.test(name))return 'ethernet';
 if(/infiniband|\bib\b/.test(name)||scaleOut&&/^ib-/.test(scaleOutFabric))return 'ib';
 if(/roce|spectrum|uec/.test(name)||scaleOut&&/roce|spectrum|uec/.test(scaleOutFabric))return 'roce';
 if(/ethernet/.test(name))return 'ethernet';return 'other';
}
