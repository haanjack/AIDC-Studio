import {DN_BORE_MM} from '../layout/pipes.ts';
import type {HydraulicEdge,HydraulicFluid,HydraulicGraph,HydraulicSolution} from './types.ts';
export const boreM=(dn:number)=>(DN_BORE_MM.find(entry=>entry[0]===dn)?.[1]??dn)/1000;
/** Darcy–Weisbach, laminar 64/Re and Haaland turbulent friction. Returns friction + minor loss, not hydrostatic head. */
export function pipePressureDropKPa(flowLpm:number,lengthM:number,dnMM:number,fluid:HydraulicFluid,minorK=0):number {
 const q=Math.abs(flowLpm)/60000,d=boreM(dnMM);if(!q||d<=0)return 0;
 const v=q/(Math.PI*d*d/4),re=fluid.densityKgM3*v*d/fluid.viscosityPaS;
 const turbulent=1/Math.pow(-1.8*Math.log10(Math.pow(fluid.roughnessM/(3.7*d),1.11)+6.9/Math.max(re,1)),2);
 const laminar=64/Math.max(re,1e-12),blend=Math.min(1,Math.max(0,(re-2000)/2000));
 const f=re<2000?laminar:re>4000?turbulent:laminar*(1-blend)+turbulent*blend;
 return Math.sign(flowLpm)*(f*Math.max(0,lengthM)/d+minorK)*fluid.densityKgM3*v*v/2000;
}
function pipeFlow(dp:number,e:HydraulicEdge,f:HydraulicFluid):number {
 if(Math.abs(dp)<1e-12)return 0;
 let hi=1;
 while(pipePressureDropKPa(hi,e.lengthM!,e.dnMM!,f,e.minorK)<Math.abs(dp)&&hi<1e7)hi*=2;
 let lo=0;for(let i=0;i<30;i++){const mid=(lo+hi)/2;if(pipePressureDropKPa(mid,e.lengthM!,e.dnMM!,f,e.minorK)<Math.abs(dp))lo=mid;else hi=mid;}
 return Math.sign(dp)*(lo+hi)/2;
}
function flowAndSlope(dp:number,e:HydraulicEdge,f:HydraulicFluid):[number,number] {
 if(e.disabled)return [0,0];
 if(e.kind==='pump'){
  const h0=e.shutoffKPa!*(e.speed??1)**2,available=h0+dp;
  if(available<=0)return [0,0];
  const k=Math.max(1e-9,(e.shutoffKPa!-e.referenceDpKPa!)/(e.referenceFlowLpm!**2));
  const q=Math.sqrt(available/k);return [q,Math.min(1e5,1/Math.max(1e-8,2*k*q))];
 }
 if(e.kind==='rack'||e.kind==='heat-exchanger'){
  const k=e.referenceDpKPa!/(e.referenceFlowLpm!**2),q=Math.sign(dp)*Math.sqrt(Math.abs(dp)/k);
  return [q,Math.min(1e5,1/Math.max(1e-8,2*k*Math.max(.05,Math.abs(q))))];
 }
 const q=pipeFlow(dp,e,f),eps=Math.max(.01,Math.abs(q)*1e-4);
 const slope=(pipePressureDropKPa(Math.abs(q)+eps,e.lengthM!,e.dnMM!,f,e.minorK)-pipePressureDropKPa(Math.max(0,Math.abs(q)-eps),e.lengthM!,e.dnMM!,f,e.minorK))/(Math.abs(q)>=eps?2*eps:eps);
 return [q,Math.min(1e6,1/Math.max(1e-9,slope))];
}
/** Nodal pressure Newton solve with sparse, preconditioned conjugate-gradient steps. Each closed component has one pressure datum. */
export function solveHydraulicGraph(graph:HydraulicGraph,fluid:HydraulicFluid,maxIterations=100):HydraulicSolution {
 const {nodes,edges}=graph,n=nodes.length;
 const adjacent:number[][]=Array.from({length:n},()=>[]);
 for(const e of edges)if(!e.disabled){adjacent[e.from].push(e.to);adjacent[e.to].push(e.from);}
 const seen=new Set<number>(),components:number[][]=[];
 for(let i=0;i<n;i++)if(!seen.has(i)){const component=[i];seen.add(i);for(let j=0;j<component.length;j++)for(const next of adjacent[component[j]])if(!seen.has(next)){seen.add(next);component.push(next);}components.push(component);}
 const activeNodes=Array(n).fill(false),anchors=new Set<number>();
 for(const component of components){const member=new Set(component),pump=edges.find(e=>e.kind==='pump'&&!e.disabled&&member.has(e.from));if(!pump)continue;anchors.add(pump.from);for(const id of component)activeNodes[id]=true;}
 const pressure=nodes.map(node=>-fluid.densityKgM3*9.80665*node.position.z/1000);
 for(const component of components){const anchor=component.find(id=>anchors.has(id));if(anchor===undefined)continue;const offset=pressure[anchor];for(const id of component)pressure[id]-=offset;}
 const evaluate=(p:number[])=>{
  const residual=Array(n).fill(0),flows:number[]=[],slopes:number[]=[];
  for(const e of edges){const hydro=e.kind==='pipe'?fluid.densityKgM3*9.80665*(nodes[e.to].position.z-nodes[e.from].position.z)/1000:0;
   const [q,g]=activeNodes[e.from]&&activeNodes[e.to]?flowAndSlope(p[e.from]-p[e.to]-hydro,e,fluid):[0,0];
   flows.push(q);slopes.push(g);residual[e.from]+=q;residual[e.to]-=q;
  }
  const norm=residual.reduce((sum,v,i)=>sum+(activeNodes[i]&&!anchors.has(i)?v*v:0),0);
  return {residual,flows,slopes,norm};
 };
 let current=evaluate(pressure),iterations=0;
 const free=(i:number)=>activeNodes[i]&&!anchors.has(i),dot=(a:number[],b:number[])=>a.reduce((sum,v,i)=>sum+(free(i)?v*b[i]:0),0);
 const tolerance=Math.max(.005,current.flows.reduce((s,q,i)=>s+(edges[i].kind==='pump'?q:0),0)*1e-7);
 for(;iterations<maxIterations;iterations++){
  if(Math.max(0,...current.residual.map((v,i)=>activeNodes[i]?Math.abs(v):0))<tolerance)break;
  const diagonal=Array(n).fill(1e-12);edges.forEach((e,i)=>{diagonal[e.from]+=current.slopes[i];diagonal[e.to]+=current.slopes[i];});
  const multiply=(x:number[])=>{const y=Array(n).fill(0);edges.forEach((e,i)=>{const value=current.slopes[i]*(x[e.from]-x[e.to]);y[e.from]+=value;y[e.to]-=value;});return y;};
  const delta=Array(n).fill(0),r=current.residual.map((v,i)=>free(i)?-v:0),z=r.map((v,i)=>v/diagonal[i]);let direction=[...z],rz=dot(r,z);
  for(let k=0;k<Math.min(n*3,1500)&&rz>1e-22;k++){
   const product=multiply(direction),denominator=dot(direction,product);if(denominator<=0)break;
   const alpha=rz/denominator;for(let i=0;i<n;i++)if(free(i)){delta[i]+=alpha*direction[i];r[i]-=alpha*product[i];z[i]=r[i]/diagonal[i];}
   const next=dot(r,z);if(next<1e-18)break;const beta=next/rz;for(let i=0;i<n;i++)direction[i]=z[i]+beta*direction[i];rz=next;
  }
  let accepted=false;
  for(let scale=1;scale>=1/1024;scale/=2){const candidate=pressure.map((v,i)=>free(i)?v+delta[i]*scale:v),trial=evaluate(candidate);if(trial.norm<current.norm){pressure.splice(0,n,...candidate);current=trial;accepted=true;break;}}
  if(!accepted)break;
 }
 const residual=Math.max(0,...current.residual.map((v,i)=>activeNodes[i]?Math.abs(v):0));
 return {pressureKPa:pressure,flowLpm:current.flows,activeNodes,components,iterations,converged:residual<tolerance,maxMassResidualLpm:residual};
}
