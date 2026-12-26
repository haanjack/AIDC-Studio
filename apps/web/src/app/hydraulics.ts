import {create} from 'zustand';
import type {HydraulicResult,Project} from '@aidc/core';
import type {ViewerOverlays} from '../viewer/types.ts';
import {isDesignOf,libraryCache,useApp} from '../store/appStore.ts';
export const HYDRAULIC_COLOR_MODES = ['status', 'temperature', 'flow', 'pressure'] as const;
export type HydraulicColorMode = typeof HYDRAULIC_COLOR_MODES[number];
// A higher return temperature can carry the load even below the rack flow target.
// Keep thermal balance separate from the operating limits in the result heading.
export function hydraulicOutcome(result:HydraulicResult,unservedKW:number){
 const codes=new Set(result.warnings.map(w=>w.code));
 if(!result.converged||codes.has('thermal-not-converged'))return 'hydraulics.operatingUncertain';
 if(result.heatKW>0&&result.totalFlowLpm<=1e-6)return 'hydraulics.noCirculation';
 if(unservedKW>0.05)return 'hydraulics.coolingShortfall';
 if(codes.has('thermal-limit')||codes.has('temperature')||codes.has('warm-supply'))return 'hydraulics.thermalLimit';
 if(codes.has('low-flow')||codes.has('isolated')||codes.has('closed'))return 'hydraulics.flowShortfall';
 if(codes.has('velocity'))return 'hydraulics.velocityLimit';
 return 'hydraulics.heatCovered';
}
interface HydraulicStudyState {
 status:'idle'|'running'|'done'|'stale'|'error';result:HydraulicResult|null;error:string|null;elapsedMs:number;
 source:Project|null;sourceHallId:string;sourceLibrary:number;overlay:boolean;colorMode:HydraulicColorMode;
 origin:{hour:number;loadPct:number;outdoorC:number}|null;
 focusRunId?:string;
 animateFlow:boolean;
 run():void;cancel():void;show(mode?:HydraulicColorMode,focusRunId?:string):void;hide():void;
 adopt(result:HydraulicResult,origin:{hour:number;loadPct:number;outdoorC:number}):void;
}
let task:Worker|null=null,revision=0;
/** the viewer layers as they were before the pipe results were shown, and as the overlay set them */
let layersBefore:ViewerOverlays|null=null,layersShown:ViewerOverlays|null=null;
/**
 * The pipe results take over the viewer: showing them turns the other layers off. Closing them gives those layers back — a
 * layer the user changed meanwhile stays as the user left it. Used for every way the overlay closes (hide, cancel, stale,
 * another hall), not only for the hide button.
 */
function restoreLayers(){
 const app=useApp.getState(),before=layersBefore,shown=layersShown;
 // cleared first: restoring the layers notifies this module's own store subscription, which must not restore again
 layersBefore=layersShown=null;
 if(before&&shown){
  const patch:Partial<ViewerOverlays>={};
  for(const key of Object.keys(shown) as (keyof ViewerOverlays)[]){
   if(key==='thermal'){if(shown.thermal.mode==='off'&&app.overlays.thermal.mode==='off')patch.thermal=before.thermal;}
   else if(app.overlays[key]===shown[key])patch[key]=before[key];
  }
  if(Object.keys(patch).length)app.setOverlays(patch);
 }
}
export const useHydraulics=create<HydraulicStudyState>((set,get)=>({
 animateFlow:!(typeof window!=='undefined'&&window.matchMedia?.('(prefers-reduced-motion: reduce)').matches),
 status:'idle',result:null,error:null,elapsedMs:0,source:null,sourceHallId:'',sourceLibrary:0,overlay:false,colorMode:'flow',origin:null,
 run(){
  task?.terminate();const job=++revision,{project,hallId,libraryVersion}=useApp.getState();
  restoreLayers();
  set({status:'running',result:null,error:null,overlay:false,source:project,sourceHallId:hallId,sourceLibrary:libraryVersion,origin:null});
  try{
   const worker=new Worker(new URL('../workers/hydraulics.worker.ts',import.meta.url),{type:'module'});task=worker;
   // a record the app stores back into the project while the study runs (a CFD snapshot) does not make the result late
   const current=()=>job===revision&&isDesignOf(useApp.getState().project,project)&&useApp.getState().hallId===hallId&&useApp.getState().libraryVersion===libraryVersion;
   const fail=(msg:string)=>{if(current()){worker.terminate();task=null;set({status:'error',error:msg||'Hydraulics worker failed'});}};
   worker.onmessage=event=>{if(!current())return;worker.terminate();task=null;set(event.data.error?{status:'error',error:event.data.error}:{status:'done',result:event.data.result,elapsedMs:event.data.elapsedMs});};
   worker.onerror=event=>fail(event.message||'Hydraulics worker failed');
   worker.onmessageerror=()=>fail('Hydraulics worker message decode failed');
   worker.postMessage({project,hallId,settings:project.cooling.hydraulics??{},library:libraryCache});
  }catch(error){task?.terminate();task=null;set({status:'error',error:String(error)});}
 },
 cancel(){++revision;task?.terminate();task=null;restoreLayers();set({status:'idle',result:null,overlay:false,error:null});},
 show(mode,focusRunId){
  const s=get(),app=useApp.getState();
  if(s.status!=='done'||!isDesignOf(app.project,s.source)||s.sourceHallId!==app.hallId)return;
  if(!s.overlay){
   layersBefore=structuredClone(app.overlays);
   // Tall aisle chimneys obscure the pipe drops and sockets. Only change visibility on entry.
   layersShown={...app.overlays,trays:false,containment:false,labels:false,ceiling:false,cables:false,
    powerPaths:false,airflow:false,airPaths:false,heatmapFloor:false,thermal:{...app.overlays.thermal,mode:'off'}};
   app.setOverlays(layersShown);
  }
  set({overlay:true,focusRunId,...(mode?{colorMode:mode}:{})});
  app.openAnalysis3D();
 },
 hide(){restoreLayers();set({overlay:false});},
 adopt(result,origin){++revision;task?.terminate();task=null;const app=useApp.getState();set({status:'done',result,origin,source:app.project,sourceHallId:result.hallId,sourceLibrary:app.libraryVersion,error:null});get().show();},
}));
useApp.subscribe((state,prev)=>{
 const study=useHydraulics.getState();
 if(state.project.id!==prev.project.id){
  ++revision;task?.terminate();task=null;
  if(study.status!=='idle'||study.result||study.error||study.overlay||study.source){
   restoreLayers();
   useHydraulics.setState({status:'idle',result:null,error:null,elapsedMs:0,source:null,sourceHallId:'',overlay:false,origin:null,focusRunId:undefined});
  }
  return;
 }
 if(study.source&&(!isDesignOf(state.project,study.source)||state.hallId!==study.sourceHallId||state.libraryVersion!==study.sourceLibrary)){
  if(['running','done'].includes(study.status)){++revision;task?.terminate();task=null;restoreLayers();useHydraulics.setState({status:'stale',overlay:false});}
  else if(study.status==='error'){useHydraulics.setState({status:'idle',error:null,source:null});}
 }
});
