import {expect,it} from 'vitest';
import {CABLE_APPEARANCE,cableVisualKind} from '../../web/src/viewer/cableAppearance.ts';
it('uses role precedence so RoCE, general Ethernet, storage and management cannot collapse into one color',()=>{
 expect(cableVisualKind('Scale-out · SU01','scale-out','roce-generic-400')).toBe('roce');
 expect(cableVisualKind('Ethernet','oob','roce-generic-400')).toBe('oob');
 expect(cableVisualKind('Front-end · RoCE','frontend','roce-generic-400')).toBe('ethernet');
 expect(cableVisualKind('Storage','storage','roce-generic-400')).toBe('storage');
 expect(cableVisualKind('Scale-out · IB XDR','scale-out','ib-xdr-800')).toBe('ib');
 expect(cableVisualKind('unknown')).toBe('other');expect(new Set(Object.values(CABLE_APPEARANCE).map(s=>s.color)).size).toBe(6);
});

it('builds finite tube, socket and connector meshes from the same detailed terminations the viewer consumes',async()=>{
 const {createShowcaseProject,analyzeProject}=await import('../../../packages/core/src/index.ts'),{buildRackCableGeometry}=await import('../../web/src/viewer/rackCableGeometry.ts');
 const p=createShowcaseProject({nodesPerRack:4}),a=analyzeProject(p),rack=p.equipment.find(e=>e.catalogId==='amd-mi355x-dlc-4x')!,geometry=buildRackCableGeometry(p,a,rack.hallId,[rack.id]);
 expect(geometry.groups).toHaveLength(52);expect(geometry.buckets.length).toBeGreaterThanOrEqual(3);expect(geometry.groups.every(g=>g.connectedToRoute)).toBe(true);
 const all=[geometry.sockets,geometry.collars,geometry.copper,...geometry.buckets.flatMap(b=>[b.tubes,b.boots])];
 for(const g of all){expect(g).not.toBeNull();expect([...g!.attributes.position.array].every(Number.isFinite)).toBe(true);g!.dispose();}
 geometry.optics?.dispose();
 geometry.contacts?.dispose();
 geometry.supports?.parts.forEach(p=>p.geometry.dispose());
});
