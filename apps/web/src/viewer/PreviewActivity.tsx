import {useEffect,useRef,useSyncExternalStore} from 'react';
import {addAfterEffect,useFrame,useThree} from '@react-three/fiber';
import {viewerStatus} from './status.ts';

export type PreviewPauseReason='native'|'hidden';
const activity=()=>document.visibilityState==='hidden'?'hidden':document.hasFocus()?'active':'unfocused';
const subscribe=(changed:()=>void)=>{
 window.addEventListener('focus',changed);window.addEventListener('blur',changed);document.addEventListener('visibilitychange',changed);
 return ()=>{window.removeEventListener('focus',changed);window.removeEventListener('blur',changed);document.removeEventListener('visibilitychange',changed);};
};
export function usePreviewActivity(){return useSyncExternalStore(subscribe,activity,()=> 'active' as const);}

/** Finish a restored, loaded preview frame before freezing its drawing buffer.
 * React is notified once, after rendering; no per-frame React state updates. */
export function PreviewIdleGate({reason,ready}:{reason:PreviewPauseReason|null;ready:(reason:PreviewPauseReason)=>void}){
 const get=useThree(s=>s.get),frames=useRef(0);
 useFrame(()=>{frames.current++;});
 useEffect(()=>{
  if(!reason)return;
  const gl=get().gl;gl.shadowMap.needsUpdate=true;
  let previous=frames.current,settled=0,cancelled=false;
  const stop=addAfterEffect(()=>{
   if(previous===frames.current)return;previous=frames.current;
   if(viewerStatus.glbPending>0){settled=0;gl.shadowMap.needsUpdate=true;return;}
   if(++settled<2)return;
   stop();queueMicrotask(()=>{if(!cancelled)ready(reason);});
  });
  return ()=>{cancelled=true;stop();};
 },[reason,ready,get]);
 return null;
}
