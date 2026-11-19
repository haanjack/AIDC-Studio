import {useEffect,useRef,useState,type PointerEvent,type KeyboardEvent} from 'react';
const KEY='aidc.resourceInspectorWidth';
export const inspectorWidth=(value:number,available:number)=>Math.min(Math.max(240,available*0.4),640,Math.max(280,Number.isFinite(value)?value:360));
export function useInspectorWidth(){
 const panelRef=useRef<HTMLElement>(null),drag=useRef<{x:number;width:number}|null>(null);
 const [width,setWidth]=useState(()=>{try{return Number(localStorage.getItem(KEY))||360;}catch{return 360;}});
 const available=()=>panelRef.current?.closest('.viewport')?.getBoundingClientRect().width??1200;
 const save=(w:number)=>{try{localStorage.setItem(KEY,String(w));}catch{}};
 useEffect(()=>{const parent=panelRef.current?.closest<HTMLElement>('.viewport');if(!parent)return;const apply=()=>parent.style.setProperty('--resource-inspector-width',`${inspectorWidth(width,parent.clientWidth)}px`);apply();const observer=new ResizeObserver(apply);observer.observe(parent);return()=>{observer.disconnect();parent.style.removeProperty('--resource-inspector-width');};},[width]);
 const down=(e:PointerEvent<HTMLDivElement>)=>{if(e.button!==0)return;e.preventDefault();e.stopPropagation();drag.current={x:e.clientX,width:panelRef.current?.getBoundingClientRect().width??width};e.currentTarget.setPointerCapture(e.pointerId);};
 const move=(e:PointerEvent<HTMLDivElement>)=>{if(drag.current)setWidth(inspectorWidth(drag.current.width+drag.current.x-e.clientX,available()));};
 const up=(e:PointerEvent<HTMLDivElement>)=>{if(!drag.current)return;drag.current=null;save(width);if(e.currentTarget.hasPointerCapture(e.pointerId))e.currentTarget.releasePointerCapture(e.pointerId);};
 const key=(e:KeyboardEvent<HTMLDivElement>)=>{const step=e.shiftKey?50:10;const next=e.key==='ArrowLeft'?width+step:e.key==='ArrowRight'?width-step:e.key==='Home'?280:e.key==='End'?640:null;if(next===null)return;e.preventDefault();e.stopPropagation();const w=inspectorWidth(next,available());setWidth(w);save(w);};
 return {panelRef,width,down,move,up,key,reset:()=>{setWidth(360);save(360);}};
}
