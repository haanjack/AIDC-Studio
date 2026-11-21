import {expect,it} from 'vitest';
import {findCatalogItem,findNodeSpec,findRackModel,composeRack,rackConfigurationSeed,validateCustomRackFrame,applyRackConfiguration,createReferenceProject,maxNodesPerRack,rackSlotMap} from '../src/index.ts';
it('offers separate 8-node DLC and 4-node air presets without altering legacy counts or scale-up domains',()=>{
 for(const id of ['amd-mi355x-dlc-8x','hgx-b200-dlc-8x','hgx-b300-dlc-8x']){const rack=findCatalogItem(id)!;expect(rack.compute?.nodesPerRack,id).toBe(8);expect(rack.compute?.gpus).toBe(64);expect(rack.compute?.scaleUp.domainSize).toBe(8);const seed=rackConfigurationSeed(rack)!;expect(seed.node.rackUnits).toBe(4);expect(rack.power?.nameplateKW).toBeCloseTo(seed.node.power.nameplateKW*8);expect(rack.cooling?.liquidFlowLpm).toBeCloseTo(seed.node.cooling.liquidFlowLpm*8);expect(rackSlotMap(rack,undefined,findCatalogItem).slots.filter(s=>s.nodeIndex!==undefined)).toHaveLength(8);}
 for(const id of ['amd-mi355x-air-4x','hgx-b200-air-4x','hgx-b300-air-4x']){const rack=findCatalogItem(id)!;expect(rack.compute?.nodesPerRack).toBe(4);expect(rack.cooling?.liquidFraction).toBe(0);}
 expect(findCatalogItem('amd-mi355x-dlc-4x')?.compute?.gpus).toBe(32);expect(findCatalogItem('amd-mi355x-air-2x')?.compute?.gpus).toBe(16);
 const b200 = rackSlotMap(findCatalogItem('hgx-b200-air-4x')!, undefined, findCatalogItem);
 expect(b200.slots.filter(slot => slot.category === 'gpu-node').map(slot => slot.units)).toEqual([10, 10, 10, 10]);
});
it('counts reserved units and switch power independently and rejects physical overflow',()=>{
 const node=findNodeSpec('amd-mi355x-dlc-node')!,rack=findRackModel('rack-48u-600x1200')!;
 expect(maxNodesPerRack(node,rack,16).byRU).toBe(8);expect(maxNodesPerRack(node,rack,0,100).byKW).toBe(Math.floor(100/14.5));
 expect(()=>composeRack({node,nodesPerRack:13,rackModel:rack})).toThrow();
 const air=findNodeSpec('amd-mi355x-air-node')!;expect(maxNodesPerRack(air,rack,2).byRU).toBe(4);expect(maxNodesPerRack(air,rack,2,2).byKW).toBe(3);
});
it('roundtrips a custom frame and existing component positions rather than losing them on reopen',()=>{
 const rack={...structuredClone(findRackModel('rack-48u-600x1200')!),id:'my-custom-frame',name:'Custom 52U',rackUnits:52,dims:{w:.8,d:1.4,h:2.5},formFactor:undefined};
 validateCustomRackFrame(rack);const composed=composeRack({node:findNodeSpec('amd-mi355x-dlc-node')!,nodesPerRack:8,rackModel:rack,id:'custom-mi355x-eight'}),seed=rackConfigurationSeed(composed)!;
 expect(seed.rack.dims).toEqual(rack.dims);expect(seed.rack.rackUnits).toBe(52);expect(Object.keys(seed.positions)).toHaveLength(8);
 expect(()=>validateCustomRackFrame({...rack,dims:{...rack.dims,h:1}})).toThrow();
});
it('applies only the requested racks atomically and retains manual cable edits for conflict review',()=>{
 const p=createReferenceProject({pods:1}).project,ids=p.equipment.slice(0,2).map(e=>e.id),before=structuredClone(p),item=composeRack({node:findNodeSpec('amd-mi355x-dlc-node')!,nodesPerRack:8,id:'custom-density'});
 applyRackConfiguration(p,item,[ids[0]]);expect(p.equipment.find(e=>e.id===ids[0])!.catalogId).toBe(item.id);expect(p.equipment.find(e=>e.id===ids[1])!.catalogId).toBe(before.equipment.find(e=>e.id===ids[1])!.catalogId);expect(p.network.cableEdits).toEqual(before.network.cableEdits);expect(p.catalogExtensions?.some(i=>i.id===item.id)).toBe(true);
 expect(()=>applyRackConfiguration(p,{...item,name:'Changed shared item'},[ids[1]])).toThrow('rack-configuration-shared');
 const snapshot=JSON.stringify(p);expect(()=>applyRackConfiguration(p,item,['missing'])).toThrow();expect(JSON.stringify(p)).toBe(snapshot);
 expect(()=>applyRackConfiguration(p,findCatalogItem('amd-mi355x-dlc-8x')!,ids)).toThrow();
});
