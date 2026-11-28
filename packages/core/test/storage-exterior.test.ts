import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createEmptyProject, exportUsda, findCatalogItem, rackDeviceLayout, rackDevicePortPanel, rackSlotMap } from '../src/index.ts';
import { defaultStorageExteriors, storageAssetLayer, STORAGE_NODE_ASSET, STORAGE_RACK_ASSET } from '../src/export/storageAsset.ts';

describe('24-bay NVMe storage exterior', () => {
  const rack = findCatalogItem('storage-rack-afa')!;
  const map = rackSlotMap(rack, undefined, findCatalogItem);
  it('mounts eight physical 2U servers and keeps the provisioned front-end link count', () => {
    const devices = rackDeviceLayout(rack,map,findCatalogItem).devices.filter(d => d.kind === 'storage');
    expect(devices.map(d => d.slot.uStart)).toEqual([15,13,11,9,7,5,3,1]);
    for (const d of devices) {
      expect(d).toMatchObject({depthM:.780,widthM:.445,heightM:.087,slot:{units:2},mounting:{fits:true}});
      const ports = rackDevicePortPanel(rack,d,findCatalogItem).ports;
      expect(ports.map(p=>p.name).sort()).toEqual(['bmc','fe0','fe1','st0','st1']);
      expect(ports.every(p=>p.face==='rear')).toBe(true);
    }
    expect(rack.compute?.frontendPorts).toBe(8);
  });

  it('reserves the two ToR positions even when the requested storage population overflows', () => {
    const full = {...rack,compute:{...rack.compute!,nodesPerRack:24}};
    const result = rackSlotMap(full,undefined,findCatalogItem);
    expect(result.rejected?.map(s=>s.label)).toEqual(['ST24']);
    expect(result.slots.filter(s=>s.category==='reserved').map(s=>s.uStart)).toEqual([48,47]);
    expect(result.slots.find(s=>s.nodeIndex===0)?.uStart).toBe(1);
  });

  it('honours explicit storage positions in a saved rack', () => {
    const custom = {...rack,meta:{umap:[{u:27,units:2,kind:'node',label:'Custom NVMe',ref:'node-storage-nvme-24'}]}};
    expect(rackSlotMap(custom,undefined,findCatalogItem).slots.find(s=>s.nodeIndex===0)?.uStart).toBe(27);
  });

  it('keeps standalone layers in sync with the exported rack and node', () => {
    const {node,rack} = defaultStorageExteriors();
    expect(node.boxes.filter(b => /^Bay\d+$/.test(b.name))).toHaveLength(24);
    expect(node.boxes.filter(b => /^PSU\d+_AC$/.test(b.name))).toHaveLength(2);
    for (const [name,exterior] of [[STORAGE_NODE_ASSET,node],[STORAGE_RACK_ASSET,rack]] as const) {
      const path = new URL('../../../apps/web/public/assets/usd/Generic/'+name+'.usda',import.meta.url);
      expect(readFileSync(path,'utf8')).toBe(storageAssetLayer(name,exterior));
    }
  });

  it('shares node geometry and respects actual ToR placement, blanking and rack rotation', () => {
    const p = createEmptyProject(), hallId=p.halls[0].id;
    const first = {id:'a',tag:'A',catalogId:rack.id,hallId,position:{x:1,y:1},rotationDeg:0 as const};
    p.equipment=[first,{...first,id:'b',tag:'B',position:{x:3,y:1},rotationDeg:90,blanking:false}];
    const text=exportUsda(p,{rackLoads:[{rackId:'a',ru:1,ruCapacity:48,kw:1,kwCapacity:10,
      switches:[{catalogId:'generic-test-switch',role:'leaf',fabric:'storage',count:1}]}]});
    expect(text.match(/class Xform "AIDC_NVMe24"/g)).toHaveLength(1);
    expect(text.match(/prepend references = <\/AIDC_NVMe24>/g)).toHaveLength(16);
    expect(text.match(/def Cube "Device_U48"/g)).toHaveLength(1);
    expect(text.match(/def Cube "Blank_U17"/g)).toHaveLength(1);
    expect(text).toContain('double xformOp:rotateZ = 90');
  });
});
