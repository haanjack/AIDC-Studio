import {expect,it} from 'vitest';
import {rackDevicePortPanel,serverCoolingProfile,hybridGpuRegions} from '../../../packages/core/src/index.ts';
import {referenceServerSpec,referenceViewpoints} from '../../web/src/viewer/assets/referenceServers.ts';
import {serverVentZones} from '../../web/src/viewer/serverVentilation.ts';
import {findCatalogItem} from '../../../packages/core/src/index.ts';

it('uses actual catalog heights and populations: 4U liquid and 10U air planning presets for eight-GPU nodes',()=>{
 const liquid=referenceServerSpec('liquid'),air=referenceServerSpec('air');
 expect(liquid.summary).toMatchObject({units:4,unit:'U',nodeHeightM:.1778,nodesPerRack:8,gpusPerNode:8});
 expect(air.summary).toMatchObject({units:10,unit:'U',nodeHeightM:.4445,nodesPerRack:4,gpusPerNode:8});
 expect(air.device.heightM/liquid.device.heightM).toBeCloseTo(2.5,6);
 expect(referenceViewpoints('air').gpu.target[1]-referenceViewpoints('liquid').gpu.target[1]).toBeCloseTo(air.device.centerM-liquid.device.centerM,6);
});

it.each(['liquid','air'] as const)('puts %s GPU, network and approximately 1U host hardware in separate tiers',cooling=>{
 const {item,device}=referenceServerSpec(cooling),panel=rackDevicePortPanel(item,device,findCatalogItem),r=hybridGpuRegions(device,cooling);
 expect(panel.chassisCooling).toBe(cooling);expect(r.hostTray.heightM).toBeCloseTo(.04445,8);
 expect(r.gpuTray.z-r.gpuTray.heightM/2).toBeGreaterThan(r.nicField.z+r.nicField.heightM/2);
 expect(r.nicField.z-r.nicField.heightM/2).toBeGreaterThan(r.hostTray.z+r.hostTray.heightM/2);
 for(const p of panel.ports){const tier=p.role==='scale-out'?r.nicField:r.hostTray;expect(p.z-p.heightM/2).toBeGreaterThan(tier.z-tier.heightM/2);expect(p.z+p.heightM/2).toBeLessThan(tier.z+tier.heightM/2);}
 const vents=serverVentZones(device,panel);
 expect(vents.some(v=>v.z>r.gpuTray.z-r.gpuTray.heightM/2)).toBe(cooling==='air');
});

it('keeps an air-cooled accelerator profile when rack heat is captured by a rear-door liquid loop',()=>{
 const air=referenceServerSpec('air').item;
 expect(serverCoolingProfile({...air,accelModule:{...air.accelModule!,cooling:'air'},cooling:{...air.cooling!,liquidFraction:.95}})).toBe('air');
});
