import { Html } from '@react-three/drei';
import { cableEndpointKey, findCatalogItem, type CablePlanRow, type EquipmentInstance, type Vec3 } from '@aidc/core';

export interface CableEndLabel {
  side: 'A' | 'B';
  rack: string;
  cableId: string;
  port: string;
  position: Vec3;
}

export function cableEndLabels(row: CablePlanRow, items: ReadonlyMap<string, EquipmentInstance>, portPoints?: ReadonlyMap<string, Vec3>): CableEndLabel[] {
  return ([['A', row.fromEndpoint], ['B', row.toEndpoint]] as const).flatMap(([side, endpoint]) => {
    const equipment = items.get(endpoint.equipmentId);
    if (!equipment) return [];
    const point = portPoints?.get(cableEndpointKey(endpoint));
    return [{side, rack:equipment.tag, cableId:row.cableId, port:endpoint.port, position:point ? {...point,z:point.z+.08} : {
      ...equipment.position, z:(equipment.elevation ?? 0) + (findCatalogItem(equipment.catalogId)?.dims.h ?? 2) + .34,
    }}];
  });
}

export function CableEndLabels({ ends, role, color }: { ends: CableEndLabel[]; role: string; color: string }) {
  return <>{ends.map(({side,rack,port,cableId,position}) =>
    <Html key={side} position={[position.x,position.z,-position.y]} center zIndexRange={[19,0]} style={{pointerEvents:'none'}}>
      <div data-cable-end={side} className="cable-port-label" style={{borderColor:color,whiteSpace:'nowrap'}}>
        <strong>{side} · {role}</strong>
        <small style={{display:'block'}}>{cableId}</small>
        <small style={{display:'block'}}>{rack} · {port}</small>
      </div>
    </Html>
  )}</>;
}
