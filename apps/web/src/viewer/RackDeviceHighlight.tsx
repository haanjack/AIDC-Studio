import {useMemo} from 'react';
import {Line} from '@react-three/drei';
import {rackDeviceLayout,rackDeviceCorners,rackSlotMap,resolveCatalog,type Project,type ProjectAnalysis} from '@aidc/core';
import {useRackDeviceFocus} from '../app/resourceNav.ts';
/** One non-interactive, x-ray outline; device selection remains in the inspector tree. Not included in model exports. */
export function RackDeviceHighlight({project,analysis,selection,hallId}:{project:Project;analysis:ProjectAnalysis|null|undefined;selection:string[];hallId:string}){
 const focus=useRackDeviceFocus();
 const points=useMemo(()=>{
  if(focus.projectId!==project.id||selection.length!==1||selection[0]!==focus.rackId||!focus.key)return [];
  const e=project.equipment.find(e=>e.id===focus.rackId&&e.hallId===hallId),catalog=resolveCatalog(project),item=e?catalog.items.get(e.catalogId):undefined;
  if(!e||!item||!item.category.endsWith('-rack'))return [];
  const load=analysis?.network.rackLoads?.find(l=>l.rackId===e.id),map=rackSlotMap(item,load?.switches,id=>catalog.items.get(id),{ruCapacity:load?.ruCapacity});
  const device=rackDeviceLayout(item,map,id=>catalog.items.get(id),e.id).devices.find(d=>d.key===focus.key);if(!device)return [];
  const vertices:[number,number,number][]=rackDeviceCorners(e,device).map(p=>[p.x,p.z,-p.y]);
  const edges=[[0,1],[0,2],[1,3],[2,3],[4,5],[4,6],[5,7],[6,7],[0,4],[1,5],[2,6],[3,7]];
  return edges.flatMap(([a,b])=>[vertices[a],vertices[b]]);
 },[project,analysis,selection,hallId,focus.projectId,focus.rackId,focus.key]);
 return points.length?<Line points={points} segments color="#22d3ee" lineWidth={2} depthTest={false} depthWrite={false} renderOrder={120} toneMapped={false} raycast={()=>null}/>:null;
}
