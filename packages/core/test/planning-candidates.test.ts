import {expect,it} from 'vitest';
import {compareCapacityCandidates,createShowcaseProject} from '../src/index.ts';
it('compares real composed rack densities without mutating the reference design or its supply inputs',()=>{
  const p=createShowcaseProject(),pod=p.equipment.find(e=>e.catalogId==='amd-mi355x-dlc-8x')!.podId;
  p.equipment=p.equipment.filter(e=>!e.podId||e.podId===pod);p.network.cableEdits=[];p.planning={mode:'reference'};
  p.site.utility.forEach(f=>{f.status='confirmed';});
  const before=JSON.stringify(p),progress:number[]=[],candidates=compareCapacityCandidates(p,n=>progress.push(n));
  expect(JSON.stringify(p)).toBe(before);
  const current=candidates.find(c=>c.id==='current')!,four=candidates.find(c=>c.id==='density-4')!,six=candidates.find(c=>c.id==='density-6')!;
  expect(four.gpus).toBe(current.gpus/2);expect(six.gpus).toBe(current.gpus*3/4);
  expect(four.requiredMVA).toBeLessThan(current.requiredMVA);expect(four.capexUSD).toBeLessThan(current.capexUSD);
  expect(four.resourceDelta.length).toBeGreaterThan(0);expect(four.availableGPUs).toBeNull();expect(four.serviceableGPUs).toBeNull();
  for(const candidate of candidates)expect(candidate.project.site.utility).toEqual(p.site.utility);
  expect(progress).toEqual([1,2,3]);
});
