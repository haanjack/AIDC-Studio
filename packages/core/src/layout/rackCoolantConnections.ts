import {findCatalogItem} from '../catalog/catalog.ts';
import type {PipeNetwork,Project,ProjectAnalysis,RackCoolantConnection,Vec3} from '../model/types.ts';
import {rackSlotMap} from './rackContents.ts';
import {rackDeviceLayout} from './rackDevices.ts';
import {rackCoolantExterior} from './rackCoolantExterior.ts';
import {blockingKeepouts} from './rows.ts';

type Manifolds=ReturnType<typeof rackCoolantExterior>['manifolds'];

/** Proposed exterior hoses only: no extra hydraulic flow, DN, load or procurement quantity.
 * A unique explicit equipment reference is required; proximity never establishes a connection. */
export function rackCoolantConnections(project:Project,analysis:ProjectAnalysis|null|undefined,net:PipeNetwork):RackCoolantConnection[] {
  return collectRackCoolantConnections(project,analysis,net,new Map());
}

function collectRackCoolantConnections(project:Project,analysis:ProjectAnalysis|null|undefined,net:PipeNetwork,manifoldsByLayout:Map<string,Manifolds>):RackCoolantConnection[] {
  const result:RackCoolantConnection[]=[];
  const hall=project.halls.find(h=>h.id===net.hallId);
  if(!hall)return result;
  const direct = hall.tcsRouting?.mode === 'direct-hose';
  const keepouts=blockingKeepouts(hall.keepouts??[],.032);
  const loads=new Map(analysis?.network.rackLoads?.map(load=>[load.rackId,load]));
  const refsByRack=new Map<string,Set<string>>();
  for(const f of net.fittings){
    if(!f.equipmentId||!f.runId)continue;
    const refs=refsByRack.get(f.equipmentId)??new Set<string>();
    refs.add(f.runId);
    refsByRack.set(f.equipmentId,refs);
  }
  const branchesById=new Map<string,PipeNetwork['runs']>();
  for(const run of net.runs){
    if(run.hallId!==net.hallId||run.kind!=='branch')continue;
    const branches=branchesById.get(run.id)??[];
    branches.push(run);
    branchesById.set(run.id,branches);
  }
  for(const rack of project.equipment.filter(e=>e.hallId===net.hallId).sort((a,b)=>a.id.localeCompare(b.id))){
    const refs=refsByRack.get(rack.id);
    if(!refs)continue;
    const item=findCatalogItem(rack.catalogId);
    if(!item?.category.endsWith('-rack'))continue;
    const branches=[...refs].flatMap(id=>branchesById.get(id)??[]);
    if(!branches.length)continue;
    const load=loads.get(rack.id),layoutKey=JSON.stringify([item.id,load?.ruCapacity,load?.switches]);
    let manifolds=manifoldsByLayout.get(layoutKey);
    if(!manifolds){
      const map=rackSlotMap(item,load?.switches,findCatalogItem,{ruCapacity:load?.ruCapacity});
      manifolds=rackCoolantExterior(item,rackDeviceLayout(item,map,findCatalogItem).devices,findCatalogItem).manifolds;
      manifoldsByLayout.set(layoutKey,manifolds);
    }
    const angle=rack.rotationDeg*Math.PI/180;
    for(const manifold of manifolds){
      const candidates=branches.filter(r=>r.system===`tcs-${manifold.circuit}`);
      if(candidates.length!==1)continue;
      const branch=candidates[0],start=branch.points.at(-1);
      if(!start||branch.points.length<2)continue;
      const end:Vec3={x:rack.position.x+Math.cos(angle)*manifold.topX-Math.sin(angle)*manifold.y,
        y:rack.position.y+Math.sin(angle)*manifold.topX+Math.cos(angle)*manifold.y,z:(rack.elevation??0)+manifold.topM};
      const prior=branch.points.at(-2)!,length=Math.hypot(start.x-prior.x,start.y-prior.y,start.z-prior.z);
      if(!Number.isFinite(length)||length<1e-6||![start.x,start.y,start.z,end.x,end.y,end.z].every(Number.isFinite))continue;
      // Complete the horizontal move above the roof before entering its open side gutter.
      const landing={...end,z:direct ? start.z:
        Math.max((rack.elevation??0)+item.dims.h+(manifold.circuit==='supply'?.015:.17),end.z+.06)};
      // Cross the roof on its centre, then turn across the rear service strip.
      // A diagonal would cut through the network side risers.
      const middle={x:end.x-Math.cos(angle)*manifold.topX,y:end.y-Math.sin(angle)*manifold.topX,z:landing.z};
      const offset=(start.x-rack.position.x)*Math.cos(angle)+(start.y-rack.position.y)*Math.sin(angle);
      const detour=!direct && manifold.circuit==='return'?.18:0;
      const behind={x:start.x-Math.sin(angle)*detour,y:start.y+Math.cos(angle)*detour,z:landing.z};
      const back={x:behind.x-Math.cos(angle)*offset,y:behind.y-Math.sin(angle)*offset,z:landing.z};
      // Move the shared return branch clear of the cable collector before raising it.
      // A riser at the branch end would occupy the cable collector's height range.
      const vertices=direct ?[start,landing,end]:
        [{...start},...(detour?[{...behind,z:start.z},behind]:[{...start,z:landing.z}]),back,middle,landing,{...end}];
      const distance=(a:Vec3,b:Vec3)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
      const mix=(a:Vec3,b:Vec3,t:number):Vec3=>({x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t,z:a.z+(b.z-a.z)*t});
      const points:Vec3[]=[{...start}];
      for(let i=1;i<vertices.length-1;i++){
        const p=vertices[i],before=vertices[i-1],after=vertices[i+1],cut=Math.min(.025,distance(p,before)/3,distance(p,after)/3);
        if(cut<1e-8)continue;
        const a=mix(p,before,cut/distance(p,before)),b=mix(p,after,cut/distance(p,after));points.push(a);
        for(let j=1;j<=12;j++){const t=j/12;points.push(mix(mix(a,p,t),mix(p,b,t),t));}
      }
      points.push({...end});
      if(points.some(p=>p.x<.012||p.x>hall.width-.012||p.y<.012||p.y>hall.depth-.012))continue;
      // Slab test on each sampled tube segment, including its radius and a 20 mm planning margin.
      const blocked=keepouts.some(rect=>points.slice(1).some((q,i)=>{
        const p=points[i];let lo=0,hi=1;
        for(const [axis,min,max] of [['x',rect.x,rect.x+rect.w],['y',rect.y,rect.y+rect.d]] as const){
          const delta=q[axis]-p[axis];
          if(Math.abs(delta)<1e-12){if(p[axis]<min||p[axis]>max)return false;}
          else{const a=(min-p[axis])/delta,b=(max-p[axis])/delta;lo=Math.max(lo,Math.min(a,b));hi=Math.min(hi,Math.max(a,b));}
        }
        return lo<=hi;
      }));
      if(blocked)continue;
      const world=(x:number,z:number):Vec3=>({
        x:rack.position.x+Math.cos(angle)*x-Math.sin(angle)*manifold.y,
        y:rack.position.y+Math.sin(angle)*x+Math.cos(angle)*manifold.y,
        z:(rack.elevation??0)+z,
      });
      const manifoldPoints:Vec3[]=[end];
      const neckHeight=manifold.topM-manifold.neckStartM;
      if(neckHeight>1e-6){
        const handle=Math.min(.03,neckHeight/3);
        const control=[end,world(manifold.topX,manifold.topM-handle),
          world(manifold.x,manifold.neckStartM+handle),world(manifold.x,manifold.neckStartM)];
        for(let i=1;i<=12;i++){
          const t=i/12;
          manifoldPoints.push(mix(mix(mix(control[0],control[1],t),mix(control[1],control[2],t),t),
            mix(mix(control[1],control[2],t),mix(control[2],control[3],t),t),t));
        }
      }
      manifoldPoints.push(world(manifold.x,manifold.bottomM));
      result.push({id:`rack-coolant:${rack.id}:${manifold.circuit}`,equipmentId:rack.id,circuit:manifold.circuit,
        branchRunId:branch.id,status:'planned',basis:'equipment-reference-and-circuit',clearance:'not-verified',radiusM:.012,points,manifoldPoints});
    }
  }
  return result;
}

/** Separate the two rack inlets before the last handoff; hydraulic sizes/flow stay unchanged.
 * Existing branch fittings follow the shifted branch at their original elevation. */
export function planRackCoolantNetwork(project:Project,analysis:ProjectAnalysis|null|undefined,network:PipeNetwork):PipeNetwork {
  const manifoldsByLayout=new Map<string,Manifolds>();
  const selected=collectRackCoolantConnections(project,analysis,network,manifoldsByLayout);
  const offsets=new Map<string,{x:number;y:number;start:Vec3;end:Vec3}>();
  const racks=new Map(project.equipment.map(rack=>[rack.id,rack]));
  const branches=new Map(network.runs.map(branch=>[branch.id,branch]));
  for(const connection of selected){
    const rack=racks.get(connection.equipmentId)!,angle=rack.rotationDeg*Math.PI/180;
    const branch=branches.get(connection.branchRunId)!;
    if(branch.cduPort)continue;
    const start=branch.points[0],end=branch.points.at(-1)!;
    const sign=connection.circuit==='supply'?-1:1;
    offsets.set(branch.id,{x:Math.cos(angle)*sign*.045,y:Math.sin(angle)*sign*.045,start,end});
  }
  const runs=network.runs.map(run=>{
    const offset=offsets.get(run.id);if(!offset)return run;
    return {...run,points:run.points.map((p,i)=>i===run.points.length-1?{...p,x:p.x+offset.x,y:p.y+offset.y}:{...p})};
  });
  const fittings=network.fittings.map(f=>{
    const offset=f.runId?offsets.get(f.runId):undefined;if(!offset)return f;
    const dz=offset.end.z-offset.start.z,t=dz?Math.max(0,Math.min(1,(f.at.z-offset.start.z)/dz)):1;
    return {...f,at:{...f.at,x:f.at.x+offset.x*t,y:f.at.y+offset.y*t}};
  });
  const planned={...network,runs,fittings};
  return {...planned,rackConnections:collectRackCoolantConnections(project,analysis,planned,manifoldsByLayout)};
}
