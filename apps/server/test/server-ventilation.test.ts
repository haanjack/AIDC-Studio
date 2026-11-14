import {expect,it} from 'vitest';
import {findCatalogItem,rackDeviceLayout,rackDevicePortPanel,rackSlotMap} from '../../../packages/core/src/index.ts';
import {serverVentZones,perforatedVentMaterial} from '../../web/src/viewer/serverVentilation.ts';
import {rackDetailModel} from '../../web/src/viewer/rackDetailModel.ts';
it('provides broad vent fields without covering cable ports and without one mesh per tiny hole',()=>{
  const item=findCatalogItem('amd-mi355x-dlc-8x')!,map=rackSlotMap(item,undefined,findCatalogItem),device=rackDeviceLayout(item,map,findCatalogItem).devices.find(d=>d.kind==='server')!,panel=rackDevicePortPanel(item,device,findCatalogItem),zones=serverVentZones(device,panel);
  expect(zones.length).toBeGreaterThan(0);expect(zones.length).toBeLessThan(100);
  for(const zone of zones){expect(zone.widthM).toBeGreaterThan(0);expect(zone.heightM).toBeGreaterThan(0);for(const port of panel.ports.filter(p=>p.face!=='rear'))expect(Math.abs(zone.x-port.x)>=(zone.widthM+port.widthM)/2||Math.abs(zone.z-port.z)>=(zone.heightM+port.heightM)/2).toBe(true);}
  const model=rackDetailModel(item,map,findCatalogItem),ventParts=model.parts.filter(p=>!Array.isArray(p.material)&&p.material.customProgramCacheKey().includes('perforated-vent'));
  expect(ventParts).toHaveLength(1);
  expect(ventParts[0].geometry.getAttribute('position').count).toBeLessThan(8*100*4);
  for(const part of model.parts){part.geometry.dispose();for(const m of Array.isArray(part.material)?part.material:[part.material])m.dispose();}
});
it('keeps the procedural material independent of a browser canvas or downloaded image',()=>{
  const material=perforatedVentMaterial();expect(material.map).toBeNull();expect(material.alphaMap).toBeNull();material.dispose();
});
