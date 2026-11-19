import type { Project } from '../../model/types.ts';

/** Two 6U systems per rack. Mirror the documented Rev C 8×16 torus tray/port pairs. */
export function applyGalaxyTorus(project: Project, reference: string) {
  const racks=project.equipment.filter(e=>e.catalogId==='tenstorrent-galaxy-2x').sort((a,b)=>a.tag.localeCompare(b.tag,undefined,{numeric:true}));
  if(racks.length!==2)throw Error('Galaxy torus requires two populated Galaxy racks');
  const links:NonNullable<Project['network']['directCompute']>['links']=[];
  const connect=(fromRack:number,fromHost:number,fromTray:number,toRack:number,toHost:number,toTray:number,ports:number[])=>{
    const endpoint=(rack:number,host:number,tray:number,port:number)=>({equipmentId:racks[rack].id,port:`U${1+host*6}:tray${tray}/port${port}`});
    for(const port of ports)links.push({from:endpoint(fromRack,fromHost,fromTray,port),to:endpoint(toRack,toHost,toTray,port),gbps:800});
  };
  for(const rack of [0,1]){
    for(const host of [0,1]){
      connect(rack,host,2,1-rack,host,1,[3,4,5,6]);
      connect(rack,host,4,1-rack,host,3,[3,4,5,6]);
      connect(rack,host,3,rack,1-host,1,[1,2]);
      connect(rack,host,4,rack,1-host,2,[1,2]);
    }
  }
  project.network.directCompute={hallId:racks[0].hallId,name:'Blackhole Galaxy Rev C · 8×16 torus',reference,links};
}
