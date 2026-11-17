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
      const end:Vec3={x:rack.position.x+Math.cos(angle)*manifold.x-Math.sin(angle)*manifold.y,
        y:rack.position.y+Math.sin(angle)*manifold.x+Math.cos(angle)*manifold.y,z:(rack.elevation??0)+manifold.topM};
      const prior=branch.points.at(-2)!,length=Math.hypot(start.x-prior.x,start.y-prior.y,start.z-prior.z);
      if(!Number.isFinite(length)||length<1e-6||![start.x,start.y,start.z,end.x,end.y,end.z].every(Number.isFinite))continue;
      const a={...start},b={x:start.x+(start.x-prior.x)/length*.04,y:start.y+(start.y-prior.y)/length*.04,z:start.z+(start.z-prior.z)/length*.04};
      const c={...end,z:Math.max(start.z,end.z)+.16},d=end;
      const points=Array.from({length:33},(_,i)=>{const t=i/32,u=1-t;return {
        x:u**3*a.x+3*u*u*t*b.x+3*u*t*t*c.x+t**3*d.x,
        y:u**3*a.y+3*u*u*t*b.y+3*u*t*t*c.y+t**3*d.y,
        z:u**3*a.z+3*u*u*t*b.z+3*u*t*t*c.z+t**3*d.z};});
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
