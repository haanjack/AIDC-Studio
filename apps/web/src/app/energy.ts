import {create} from 'zustand';
import {energyNetworkInput,type EnergyResult,type InferenceXBaseline,type Project} from '@aidc/core';
import {libraryCache,useApp} from '../store/appStore.ts';
import {useHydraulics} from './hydraulics.ts';
interface EnergyState {
 status:'idle'|'running'|'done'|'stale'|'error';result:EnergyResult|null;source:Project|null;sourceLibrary:number;sourceBenchmark?:InferenceXBaseline;error:string|null;progress:number;elapsedMs:number;index:number;selecting:boolean;
 run():void;cancel():void;select(index:number):void;show3D():void;
}
let worker:Worker|null=null,revision=0,selectionRequest=0;
export const useEnergy=create<EnergyState>((set,get)=>({
 status:'idle',result:null,source:null,sourceLibrary:0,error:null,progress:0,elapsedMs:0,index:0,selecting:false,
 run(){
  const app=useApp.getState();if(!app.analysis||app.analysisPending)return;
  worker?.terminate();const job=++revision,{project,libraryVersion}=app;
  const sourceBenchmark=project.power.energyStudy?.loadSource==='workloads'?app.benchmarkBaseline:undefined;selectionRequest++;
  set({status:'running',source:project,sourceLibrary:libraryVersion,sourceBenchmark,result:null,error:null,progress:0,index:0,selecting:false});
  try{const task=new Worker(new URL('../workers/energy.worker.ts',import.meta.url),{type:'module'});worker=task;
   const current=()=>job===revision&&useApp.getState().project===project&&useApp.getState().libraryVersion===libraryVersion
    &&(project.power.energyStudy?.loadSource!=='workloads'||useApp.getState().benchmarkBaseline===sourceBenchmark);
   task.onmessage=event=>{if(!current())return;const data=event.data;
    if(data.kind==='progress')set({progress:data.completed/data.total});
    else if(data.kind==='done')set({status:'done',result:data.result,progress:1,elapsedMs:data.elapsedMs});
    else if(data.kind==='selected'&&data.request===selectionRequest){const result=get().result;if(result)set({result:{...result,selected:{index:data.index,hydraulics:data.hydraulics}},index:data.index,selecting:false});}
    else if(data.kind==='error'){task.terminate();worker=null;set({status:'error',error:data.error,selecting:false});}
   };
   task.onerror=event=>{if(current()){task.terminate();worker=null;set({status:'error',error:event.message,selecting:false});}};
   task.postMessage({kind:'run',project,settings:project.power.energyStudy??{},network:energyNetworkInput(project,app.analysis),library:libraryCache});
  }catch(error){worker?.terminate();worker=null;set({status:'error',error:String(error)});}
 },
 cancel(){++revision;++selectionRequest;worker?.terminate();worker=null;set({status:'idle',result:null,source:null,error:null,selecting:false});},
 select(index){const r=get().result;if(get().status!=='done'||!r||!worker)return;index=Math.max(0,Math.min(r.samples.length-1,index));const request=++selectionRequest;set({index,selecting:index!==r.selected.index});if(index!==r.selected.index)worker.postMessage({kind:'select',index,request});},
 show3D(){const s=get(),app=useApp.getState();if(s.status!=='done'||!s.result||s.selecting||s.source!==app.project)return;
  const result=s.result.selected.hydraulics.find(h=>h.hallId===app.hallId);if(!result)return;
  const sample=s.result.samples[s.index];
  useHydraulics.getState().adopt(result,{hour:sample.hour,loadPct:sample.loadPct,outdoorC:sample.outdoorC});
 },
}));
useApp.subscribe(app=>{const s=useEnergy.getState();if(s.source&&(app.project!==s.source||app.libraryVersion!==s.sourceLibrary||(s.source.power.energyStudy?.loadSource==='workloads'&&app.benchmarkBaseline!==s.sourceBenchmark))&&['running','done'].includes(s.status)){++revision;++selectionRequest;worker?.terminate();worker=null;useEnergy.setState({status:'stale',selecting:false});}});
