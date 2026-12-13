import type {HydraulicFluid,HydraulicGraph,HydraulicLoopResult,HydraulicSolution} from './types.ts';
import {pipePressureDropKPa} from './solver.ts';

/** Direct Gaussian elimination threshold for cyclic strongly connected components. */
const DIRECT_SCC_LIMIT=64;
const CONVERGENCE_TOL_C=1e-7;

/** Iterative Tarjan SCC on the subgraph induced by `nodes` (returns SCCs in reverse topological order: sinks first, sources last). */
function tarjanSccs(nodes:number[],inSubgraph:Uint8Array,outgoing:number[][]):number[][] {
 const n=inSubgraph.length;
 const index=new Int32Array(n).fill(-1);
 const lowlink=new Int32Array(n);
 const onStack=new Uint8Array(n);
 const stack:number[]=[];
 const sccs:number[][]=[];
 let nextIndex=0;
 // Explicit DFS stack: [node, nextEdgeIdx]
 const callNodes:number[]=[];
 const callEdgeIdx:number[]=[];
 for(const start of nodes){
  if(index[start]!==-1)continue;
  index[start]=lowlink[start]=nextIndex++;
  stack.push(start);onStack[start]=1;
  callNodes.push(start);callEdgeIdx.push(0);
  while(callNodes.length){
   const top=callNodes.length-1;
   const u=callNodes[top];
   const ei=callEdgeIdx[top];
   const adj=outgoing[u];
   if(ei<adj.length){
    callEdgeIdx[top]=ei+1;
    const v=adj[ei];
    if(!inSubgraph[v])continue;
    if(index[v]===-1){
     index[v]=lowlink[v]=nextIndex++;
     stack.push(v);onStack[v]=1;
     callNodes.push(v);callEdgeIdx.push(0);
    }else if(onStack[v]){
     if(index[v]<lowlink[u])lowlink[u]=index[v];
    }
   }else{
    callNodes.pop();callEdgeIdx.pop();
    if(lowlink[u]===index[u]){
     const comp:number[]=[];
     while(true){
      const w=stack.pop()!;
      onStack[w]=0;
      comp.push(w);
      if(w===u)break;
     }
     sccs.push(comp);
    }
    if(callNodes.length){
     const parent=callNodes[callNodes.length-1];
     if(lowlink[u]<lowlink[parent])lowlink[parent]=lowlink[u];
    }
   }
  }
 }
 return sccs;
}

/** Solve A*x = b (row-major m×m) via Gaussian elimination with partial pivoting. Returns null if singular. */
function solveDenseLinear(a:Float64Array,b:Float64Array,m:number):Float64Array|null {
 for(let col=0;col<m;col++){
  let pivotRow=col,pivotAbs=Math.abs(a[col*m+col]);
  for(let r=col+1;r<m;r++){
   const v=Math.abs(a[r*m+col]);
   if(v>pivotAbs){pivotAbs=v;pivotRow=r;}
  }
  if(pivotAbs<1e-12)return null;
  if(pivotRow!==col){
   for(let k=col;k<m;k++){const t=a[col*m+k];a[col*m+k]=a[pivotRow*m+k];a[pivotRow*m+k]=t;}
   const tb=b[col];b[col]=b[pivotRow];b[pivotRow]=tb;
  }
  const diag=a[col*m+col];
  for(let r=col+1;r<m;r++){
   const factor=a[r*m+col]/diag;
   if(factor===0)continue;
   for(let k=col+1;k<m;k++)a[r*m+k]-=factor*a[col*m+k];
   b[r]-=factor*b[col];
  }
 }
 const x=new Float64Array(m);
 for(let r=m-1;r>=0;r--){
  let sum=b[r];
  for(let k=r+1;k<m;k++)sum-=a[r*m+k]*x[k];
  const v=sum/a[r*m+r];
  if(!Number.isFinite(v))return null;
  x[r]=v;
 }
 return x;
}

/** Adiabatic pipe transport, rack heat addition and perfect junction mixing. CDU outlets are the loop thermal boundary. */
export function transportTemperatures(graph:HydraulicGraph,solution:HydraulicSolution,fluid:HydraulicFluid,loops:HydraulicLoopResult[],rackHeat:Map<string,number>) {
 const componentOf=new Map<number,number>();solution.components.forEach((nodes,i)=>nodes.forEach(node=>componentOf.set(node,i)));
 const loopByComponent=new Map(loops.map(loop=>[Number(loop.id.slice(5)),loop]));
 const rhoG=fluid.densityKgM3*9.80665/1000;
 const temperature:(number|null)[]=graph.nodes.map((_,i)=>loopByComponent.get(componentOf.get(i)!)?.supplyC??null),fixed=new Set<number>();
 graph.edges.forEach((edge,i)=>{if(edge.kind==='pump'&&!edge.disabled&&Math.abs(solution.flowLpm[i])>1e-4)fixed.add(edge.to);});
 const incoming:{from:number;flow:number;rise:number}[][]=Array.from({length:graph.nodes.length},()=>[]);
 graph.edges.forEach((edge,i)=>{
  const q=solution.flowLpm[i];if(Math.abs(q)<1e-4||edge.kind==='pump')return;
  const from=q>0?edge.from:edge.to,to=q>0?edge.to:edge.from;
  const hydro=rhoG*(graph.nodes[edge.to].position.z-graph.nodes[edge.from].position.z);
  const friction=edge.kind==='pipe'?Math.abs(pipePressureDropKPa(q,edge.lengthM!,edge.dnMM!,fluid,edge.minorK)):Math.abs(solution.pressureKPa[edge.from]-solution.pressureKPa[edge.to]-hydro);
  const heat=(edge.kind==='rack'?(rackHeat.get(edge.equipmentId!)??0):0)+Math.abs(q)*friction/60000;
  incoming[to].push({from,flow:Math.abs(q),rise:heat*60/(Math.abs(q)*fluid.densityKgM3/1000*fluid.cpKJkgK)});
 });
 const n=temperature.length;
 // Kahn topological ordering solves acyclic flow chains of any length in a single sweep;
 // cyclic remnants are decomposed by Tarjan SCC so downstream acyclic tails still solve in one pass,
 // small cyclic SCCs solve directly (exact even at near-100% recirculation), and larger SCCs sweep in flow BFS order.
 const inDeg=new Int32Array(n);
 const outgoing:number[][]=Array.from({length:n},()=>[]);
 for(let i=0;i<n;i++){
  if(fixed.has(i)||temperature[i]===null)continue;
  for(const edge of incoming[i]){
   inDeg[i]++;
   outgoing[edge.from].push(i);
  }
 }
 const topoOrder:number[]=[];
 for(let i=0;i<n;i++)if(inDeg[i]===0)topoOrder.push(i);
 for(let h=0;h<topoOrder.length;h++){
  const u=topoOrder[h];
  for(const v of outgoing[u])if(--inDeg[v]===0)topoOrder.push(v);
 }
 const cyclicNodes:number[]=[];
 if(topoOrder.length<n){for(let i=0;i<n;i++)if(inDeg[i]>0)cyclicNodes.push(i);}
 const relax=(i:number)=>{
  if(fixed.has(i)||temperature[i]===null||!incoming[i].length)return 0;
  let energy=0,flow=0;for(const edge of incoming[i]){const t=temperature[edge.from];if(t!==null){energy+=edge.flow*(t+edge.rise);flow+=edge.flow;}}
  if(!flow)return 0;const next=energy/flow;const diff=Math.abs(next-temperature[i]!);temperature[i]=next;return diff;
 };
 // Single exact pass along the upstream DAG portion
 for(const i of topoOrder)relax(i);
 let residualC=0,iterations=1;
 if(cyclicNodes.length){
  const inCyclic=new Uint8Array(n);
  for(const u of cyclicNodes)inCyclic[u]=1;
  const sccs=tarjanSccs(cyclicNodes,inCyclic,outgoing);
  const inComp=new Uint8Array(n);
  // Process SCCs in topological order (reverse of Tarjan finish order)
  for(let s=sccs.length-1;s>=0;s--){
   const comp=sccs[s];
   if(comp.length===1&&!incoming[comp[0]].some(e=>e.from===comp[0])){
    // Acyclic node downstream of a cycle: exact in one pass
    relax(comp[0]);
    continue;
   }
   for(const u of comp)inComp[u]=1;
   let hasExternalInflow=false,hasPositiveRise=false;
   for(const u of comp){
    for(const edge of incoming[u]){
     if(temperature[edge.from]===null)continue;
     if(!inComp[edge.from])hasExternalInflow=true;
     if(edge.rise>1e-12)hasPositiveRise=true;
    }
   }
   let solvedDirectly=false;
   if(hasExternalInflow&&comp.length<=DIRECT_SCC_LIMIT){
    const m=comp.length;
    const idxOf=new Map<number,number>();
    for(let k=0;k<m;k++)idxOf.set(comp[k],k);
    const a=new Float64Array(m*m);
    const b=new Float64Array(m);
    for(let r=0;r<m;r++){
     const u=comp[r];
     a[r*m+r]=1;
     if(fixed.has(u)||temperature[u]===null||!incoming[u].length){b[r]=temperature[u]??0;continue;}
     let flow=0;for(const edge of incoming[u])if(temperature[edge.from]!==null)flow+=edge.flow;
     if(!flow){b[r]=temperature[u]!;continue;}
     let rhs=0;
     for(const edge of incoming[u]){
      const tFrom=temperature[edge.from];
      if(tFrom===null)continue;
      const w=edge.flow/flow;
      const col=idxOf.get(edge.from);
      if(col!==undefined){a[r*m+col]-=w;rhs+=w*edge.rise;}
      else rhs+=w*(tFrom+edge.rise);
     }
     b[r]=rhs;
    }
    const x=solveDenseLinear(a,b,m);
    if(x){
     for(let r=0;r<m;r++)temperature[comp[r]]=x[r];
     let sccRes=0;
     for(const u of comp){const d=relax(u);if(d>sccRes)sccRes=d;}
     if(sccRes>residualC)residualC=sccRes;
     solvedDirectly=true;
    }
   }
   if(!solvedDirectly){
    if(!hasExternalInflow&&hasPositiveRise){
     // Isolated cycle with net positive heat and no thermal boundary has no finite steady state
     let sccRes=0;
     for(const u of comp){const d=relax(u);if(d>sccRes)sccRes=d;}
     if(sccRes>residualC)residualC=sccRes;
    }else{
     // Order nodes by flow BFS from external-inflow boundary nodes so each forward sweep propagates around the loop
     const ordered:number[]=[];
     const seen=new Uint8Array(n);
     const queue:number[]=[];
     for(const u of comp){
      if(incoming[u].some(e=>temperature[e.from]!==null&&!inComp[e.from])){seen[u]=1;queue.push(u);}
     }
     for(let h=0;h<queue.length;h++){
      const u=queue[h];
      ordered.push(u);
      for(const v of outgoing[u])if(inComp[v]&&!seen[v]){seen[v]=1;queue.push(v);}
     }
     for(const u of comp)if(!seen[u]){seen[u]=1;ordered.push(u);}
     const maxSweeps=Math.min(20000,Math.max(2000,comp.length*10));
     let sccRes=Infinity,sweeps=0;
     for(let iter=0;iter<maxSweeps;iter++){
      sweeps=iter+1;
      sccRes=0;
      for(let k=0;k<ordered.length;k++){
       const d=relax(ordered[k]);
       if(d>sccRes)sccRes=d;
      }
      if(sccRes<CONVERGENCE_TOL_C)break;
     }
     if(sccRes>residualC)residualC=sccRes;
     if(sweeps>iterations)iterations=sweeps;
    }
   }
   for(const u of comp)inComp[u]=0;
  }
 }
 return {temperature,residualC,iterations,converged:residualC<1e-6};
}
