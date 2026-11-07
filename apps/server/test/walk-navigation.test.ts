import {expect,it} from 'vitest';
import {walkElevation,walkPitch} from '../../web/src/viewer/walkNavigation.ts';
import {createShowcaseProject,createNvidiaReferenceProject,upgradeProject} from '../../../packages/core/src/index.ts';
it('supports independent rise and pitch, cancels opposing inputs and bounds pitch / stalled frames',()=>{
 expect(walkElevation(1,true)).toBe(1);
 expect(walkElevation(-1,true)).toBe(-1);
 expect(walkElevation(1,false)).toBe(0);
 expect(walkElevation(0,true)).toBe(0);
 expect(walkPitch(84,1,1)).toBe(85);expect(walkPitch(-84,-1,1)).toBe(-85);
 expect(walkPitch(0,1,10)).toBe(7);expect(walkPitch(20,0,.1)).toBe(20);
});
it('keeps legacy IDs and custom project names while upgrading exact old sample names',()=>{
 const p=createShowcaseProject({nodesPerRack:4});expect(p.name).toBe('MI355X cluster');expect(p.site.name).toBe('MI355X cluster');
 const old={...p,name:'MIRAE Compute Campus — Kimi K3'};expect(upgradeProject(old)).toMatchObject({id:p.id,name:'MI355X cluster'});
 expect(upgradeProject({...p,name:'Custom lab'}).name).toBe('Custom lab');
 expect(upgradeProject({...p,name:'toString'}).name).toBe('toString');
 expect(createNvidiaReferenceProject({pods:1}).project.name).toBe('GB300 NVL72 cluster');
});
