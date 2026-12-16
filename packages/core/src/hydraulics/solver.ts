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
 const q=pipeFlow(dp,e,f),qAbs=Math.abs(q),eps=Math.max(.01,qAbs*1e-4),loQ=Math.max(0,qAbs-eps),hiQ=qAbs+eps;
 const slope=(pipePressureDropKPa(hiQ,e.lengthM!,e.dnMM!,f,e.minorK)-pipePressureDropKPa(loQ,e.lengthM!,e.dnMM!,f,e.minorK))/Math.max(1e-9,hiQ-loQ);
 return [q,Math.min(1e6,1/Math.max(1e-9,slope))];
}
/** Nodal pressure Newton solve with sparse, preconditioned conjugate-gradient steps. Each closed component has one pressure datum. */
export function solveHydraulicGraph(graph:HydraulicGraph,fluid:HydraulicFluid,maxIterations=100):HydraulicSolution {
 const {nodes,edges}=graph,n=nodes.length,m=edges.length;
 const adjacent:number[][]=Array.from({length:n},()=>[]);
 for(const e of edges)if(!e.disabled){adjacent[e.from].push(e.to);adjacent[e.to].push(e.from);}
 const seen=new Uint8Array(n),components:number[][]=[];
 for(let i=0;i<n;i++)if(!seen[i]){const component=[i];seen[i]=1;for(let j=0;j<component.length;j++)for(const next of adjacent[component[j]])if(!seen[next]){seen[next]=1;component.push(next);}components.push(component);}
 const activeNodes:boolean[]=Array(n).fill(false),anchors=new Set<number>();
 const freeMask=new Uint8Array(n);
 for(const component of components){
  const member=new Set(component),pump=edges.find(e=>e.kind==='pump'&&!e.disabled&&member.has(e.from));
  if(!pump)continue;
  anchors.add(pump.from);
  for(const id of component){activeNodes[id]=true;if(id!==pump.from)freeMask[id]=1;}
 }
 const rhoG=fluid.densityKgM3*9.80665/1000;
 const pressure=new Float64Array(n);
 for(let i=0;i<n;i++)pressure[i]=-rhoG*nodes[i].position.z;
 for(const component of components){const anchor=component.find(id=>anchors.has(id));if(anchor===undefined)continue;const offset=pressure[anchor];for(const id of component)pressure[id]-=offset;}
 // Piezometric hydrostatic offset on every edge (pipe, rack, heat-exchanger, pump) so elevation head cancels around closed loops.
 const edgeHydro=new Float64Array(m);
 for(let i=0;i<m;i++){const e=edges[i];edgeHydro[i]=rhoG*(nodes[e.to].position.z-nodes[e.from].position.z);}
 const maxResidual=(res:Float64Array)=>{let hi=0;for(let i=0;i<n;i++)if(activeNodes[i]){const a=Math.abs(res[i]);if(a>hi)hi=a;}return hi;};
 const evaluate=(p:Float64Array)=>{
  const residual=new Float64Array(n),flows=new Float64Array(m),slopes=new Float64Array(m);
  for(let i=0;i<m;i++){
   const e=edges[i];
   const [q,g]=activeNodes[e.from]&&activeNodes[e.to]?flowAndSlope(p[e.from]-p[e.to]-edgeHydro[i],e,fluid):[0,0];
   flows[i]=q;slopes[i]=g;residual[e.from]+=q;residual[e.to]-=q;
  }
  let norm=0;for(let i=0;i<n;i++)if(freeMask[i])norm+=residual[i]*residual[i];
  return {residual,flows,slopes,norm};
 };
 let current=evaluate(pressure),iterations=0;
 const dot=(a:Float64Array,b:Float64Array)=>{let sum=0;for(let i=0;i<n;i++)if(freeMask[i])sum+=a[i]*b[i];return sum;};
 let pumpFlowSum=0;for(let i=0;i<m;i++)if(edges[i].kind==='pump')pumpFlowSum+=current.flows[i];
 const tolerance=Math.max(.005,pumpFlowSum*1e-7);
 const diagonal=new Float64Array(n),delta=new Float64Array(n),r=new Float64Array(n),z=new Float64Array(n),direction=new Float64Array(n),product=new Float64Array(n),candidate=new Float64Array(n);
 for(;iterations<maxIterations;iterations++){
  if(maxResidual(current.residual)<tolerance)break;
  diagonal.fill(1e-12);
  for(let i=0;i<m;i++){const e=edges[i],s=current.slopes[i];diagonal[e.from]+=s;diagonal[e.to]+=s;}
  delta.fill(0);
  for(let i=0;i<n;i++){const rv=freeMask[i]?-current.residual[i]:0;r[i]=rv;const zv=rv/diagonal[i];z[i]=zv;direction[i]=zv;}
  let rz=dot(r,z);
  const cgMax=Math.min(n*3,1500);
  for(let k=0;k<cgMax&&rz>1e-22;k++){
   product.fill(0);
   for(let i=0;i<m;i++){const e=edges[i],value=current.slopes[i]*(direction[e.from]-direction[e.to]);product[e.from]+=value;product[e.to]-=value;}
   const denominator=dot(direction,product);if(denominator<=0)break;
   const alpha=rz/denominator;
   for(let i=0;i<n;i++)if(freeMask[i]){delta[i]+=alpha*direction[i];r[i]-=alpha*product[i];z[i]=r[i]/diagonal[i];}
   const next=dot(r,z);if(next<1e-18)break;
   const beta=next/rz;for(let i=0;i<n;i++)direction[i]=z[i]+beta*direction[i];
   rz=next;
  }
  let accepted=false;
  for(let scale=1;scale>=1/1024;scale/=2){
   for(let i=0;i<n;i++)candidate[i]=freeMask[i]?pressure[i]+delta[i]*scale:pressure[i];
   const trial=evaluate(candidate);
   if(trial.norm<current.norm){pressure.set(candidate);current=trial;accepted=true;break;}
  }
  // A pump near shutoff has a very steep flow curve on one side and a
  // closed check valve on the other. A Newton step can cross several such
  // thresholds at once, increasing the residual norm even as it approaches
  // the solution. For these monotone flow laws the directional derivative
  // of the pressure potential is residual · delta. Bisect to its minimum
  // along this step, retaining the original mass-balance stopping criterion.
  if(!accepted && dot(current.residual,delta)<0){
   let low=0,high=1;
   for(let k=0;k<32;k++){
    const scale=(low+high)/2;
    for(let i=0;i<n;i++)candidate[i]=freeMask[i]?pressure[i]+delta[i]*scale:pressure[i];
    const trial=evaluate(candidate);
    if(dot(trial.residual,delta)<0)low=scale;
    else high=scale;
   }
   if(low>0){
    for(let i=0;i<n;i++)if(freeMask[i])pressure[i]+=delta[i]*low;
    current=evaluate(pressure);
    accepted=true;
   }
  }
  if(!accepted)break;
 }
 const residual=maxResidual(current.residual);
 return {pressureKPa:Array.from(pressure),flowLpm:Array.from(current.flows),activeNodes,components,iterations,converged:residual<tolerance,maxMassResidualLpm:residual};
}
