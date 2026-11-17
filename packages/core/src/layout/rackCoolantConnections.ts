import {findCatalogItem} from '../catalog/catalog.ts';
import type {PipeNetwork,Project,ProjectAnalysis,RackCoolantConnection,Vec3} from '../model/types.ts';
import {rackSlotMap} from './rackContents.ts';
import {rackDeviceLayout} from './rackDevices.ts';
import {rackCoolantExterior} from './rackCoolantExterior.ts';
import {blockingKeepouts} from './rows.ts';

/** Proposed exterior hoses only: no extra hydraulic flow, DN, load or procurement quantity.
 * A unique explicit equipment reference is required; proximity never establishes a connection. */
export function rackCoolantConnections(project:Project,analysis:ProjectAnalysis|null|undefined,net:PipeNetwork):RackCoolantConnection[] {
  const result:RackCoolantConnection[]=[];
  const hall=project.halls.find(h=>h.id===net.hallId);
  if(!hall)return result;
  for(const rack of project.equipment.filter(e=>e.hallId===net.hallId).sort((a,b)=>a.id.localeCompare(b.id))){
    const item=findCatalogItem(rack.catalogId);
    if(!item?.category.endsWith('-rack'))continue;
    const load=analysis?.network.rackLoads?.find(l=>l.rackId===rack.id);
    const map=rackSlotMap(item,load?.switches,findCatalogItem,{ruCapacity:load?.ruCapacity});
    const exterior=rackCoolantExterior(item,rackDeviceLayout(item,map,findCatalogItem).devices,findCatalogItem);
    const refs=new Set(net.fittings.filter(f=>f.equipmentId===rack.id).map(f=>f.runId));
    const angle=rack.rotationDeg*Math.PI/180;
    for(const manifold of exterior.manifolds){
      const candidates=net.runs.filter(r=>r.hallId===net.hallId&&r.kind==='branch'&&r.system===`tcs-${manifold.circuit}`&&refs.has(r.id));
      if(candidates.length!==1)continue;
      const branch=candidates[0],start=branch.points.at(-1);
      if(!start||branch.points.length<2)continue;
      const end:Vec3={x:rack.position.x+Math.cos(angle)*manifold.topX-Math.sin(angle)*manifold.y,
        y:rack.position.y+Math.sin(angle)*manifold.topX+Math.cos(angle)*manifold.y,z:(rack.elevation??0)+manifold.topM};
      const prior=branch.points.at(-2)!,length=Math.hypot(start.x-prior.x,start.y-prior.y,start.z-prior.z);
      if(!Number.isFinite(length)||length<1e-6||![start.x,start.y,start.z,end.x,end.y,end.z].every(Number.isFinite))continue;
      // Complete the horizontal move above the roof before entering its open side gutter.
      const landing={...end,z:Math.max((rack.elevation??0)+item.dims.h+(manifold.circuit==='supply'?.015:.17),end.z+.06)};
      // Cross the roof on its centre, then turn across the front service strip.
      // A diagonal would cut through the network side risers.
      const middle={x:end.x-Math.cos(angle)*manifold.topX,y:end.y-Math.sin(angle)*manifold.topX,z:landing.z};
      const offset=(start.x-rack.position.x)*Math.cos(angle)+(start.y-rack.position.y)*Math.sin(angle);
      const detour=manifold.circuit==='return'?.18:0;
      const behind={x:start.x-Math.sin(angle)*detour,y:start.y+Math.cos(angle)*detour,z:landing.z};
      const back={x:behind.x-Math.cos(angle)*offset,y:behind.y-Math.sin(angle)*offset,z:landing.z};
      const vertices=[{...start},{...start,z:landing.z},...(detour?[behind]:[]),back,middle,landing,{...end}];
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
      const blocked=blockingKeepouts(hall.keepouts??[],.032).some(rect=>points.slice(1).some((q,i)=>{
        const p=points[i];let lo=0,hi=1;
        for(const [axis,min,max] of [['x',rect.x,rect.x+rect.w],['y',rect.y,rect.y+rect.d]] as const){
          const delta=q[axis]-p[axis];
          if(Math.abs(delta)<1e-12){if(p[axis]<min||p[axis]>max)return false;}
          else{const a=(min-p[axis])/delta,b=(max-p[axis])/delta;lo=Math.max(lo,Math.min(a,b));hi=Math.min(hi,Math.max(a,b));}
        }
        return lo<=hi;
      }));
      if(blocked)continue;
      result.push({id:`rack-coolant:${rack.id}:${manifold.circuit}`,equipmentId:rack.id,circuit:manifold.circuit,
        branchRunId:branch.id,status:'planned',basis:'equipment-reference-and-circuit',clearance:'not-verified',radiusM:.012,points});
    }
  }
  return result;
}

/** Separate the two rack inlets before the last handoff; hydraulic sizes/flow stay unchanged.
 * Existing branch fittings follow the shifted branch at their original elevation. */
export function planRackCoolantNetwork(project:Project,analysis:ProjectAnalysis|null|undefined,network:PipeNetwork):PipeNetwork {
  const selected=rackCoolantConnections(project,analysis,network),offsets=new Map<string,{x:number;y:number;start:Vec3;end:Vec3}>();
  for(const connection of selected){
    const rack=project.equipment.find(e=>e.id===connection.equipmentId)!,angle=rack.rotationDeg*Math.PI/180;
    const branch=network.runs.find(r=>r.id===connection.branchRunId)!,start=branch.points[0],end=branch.points.at(-1)!;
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
  return {...planned,rackConnections:rackCoolantConnections(project,analysis,planned)};
}
