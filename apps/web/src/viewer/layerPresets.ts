import type {ViewerOverlays} from './types.ts';
export const LAYER_PRESETS = {
 equipment: {containment:false,ceiling:false,trays:false,cables:false,labels:true,airflow:false,powerPaths:false,heatmapFloor:false},
 network: {containment:false,ceiling:false,trays:true,cables:true,labels:false,airflow:false,powerPaths:false,heatmapFloor:false},
 cooling: {containment:true,ceiling:false,trays:false,cables:false,labels:false,airflow:true,powerPaths:false,heatmapFloor:false},
 architecture: {containment:true,ceiling:true,trays:false,cables:false,labels:false,airflow:false,powerPaths:false,heatmapFloor:false},
} satisfies Record<string,Partial<ViewerOverlays>>;
export type LayerPreset = keyof typeof LAYER_PRESETS;
export function activeLayerPreset(overlays:ViewerOverlays):LayerPreset|'custom' {
 if(overlays.thermal.mode!=='off')return 'custom';
 return (Object.keys(LAYER_PRESETS) as LayerPreset[]).find(key=>Object.entries(LAYER_PRESETS[key]).every(([field,value])=>!!overlays[field as keyof ViewerOverlays]===value))??'custom';
}
