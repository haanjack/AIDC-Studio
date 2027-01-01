import {describe,expect,it} from 'vitest';
import {analyzeProject,createShowcaseProject,validateScheduleAdjustments,captureScheduleBaseline,utilityTargets,hallBudgetTargets,type ScheduleAdjustment} from '../src/index.ts';
const p=createShowcaseProject(),a=analyzeProject(p);
const adjustment=(taskId:string,patch:Partial<ScheduleAdjustment>):ScheduleAdjustment=>({id:'change',taskId,kind:'manual',reason:'Synthetic schedule exercise',source:'Test fixture',recordedAt:'2026-11-07T00:00:00Z',...patch});
describe('delivery schedule changes',()=>{
  it('unblocks an independently supplied first wave while retaining the late final feed milestone',()=>{
    const q=structuredClone(p);q.site.utility[1].availableFrom='2030-01-01';
    q.schedule.waves[0].targetReadyDate='2029-01-01';
    const delayed=analyzeProject(q);q.schedule.waves[0].utilityFeedIds=[q.site.utility[0].id];
    const phased=analyzeProject(q),id=q.schedule.waves[0].id;
    expect(phased.schedule.tasks.find(t=>t.id===id+'-cx-l3')?.dependsOn).toContain(id+'-energize');
    expect(phased.schedule.tasks.find(t=>t.id===id+'-handover')!.end<delayed.schedule.tasks.find(t=>t.id===id+'-handover')!.end).toBe(true);
    expect(phased.schedule.milestones.find(m=>m.id==='ms-utility-'+q.site.utility[1].id)!.date>='2030-01-01').toBe(true);
    const lateFeed = 'schedule-utility-'+q.site.utility[1].id+'-'+id;
    expect(delayed.issues.some(issue=>issue.id===lateFeed)).toBe(true);
    expect(phased.issues.some(issue=>issue.id===lateFeed)).toBe(false);
  });
  it('uses actual completion for successors and reports the actual duration',()=>{
    const q=structuredClone(p);q.schedule.adjustments=[adjustment('design',{actualStart:'2027-01-01',actualEnd:'2027-01-21'})];
    const result=analyzeProject(q),design=result.schedule.tasks.find(t=>t.id==='design')!,permits=result.schedule.tasks.find(t=>t.id==='permits')!;
    expect(design.start).toBe('2027-01-01');expect(design.end).toBe('2027-01-21');expect(design.durationDays).toBe(20);expect(permits.start).toBe('2027-01-21');
  });
  it('preserves a baseline snapshot and moves only downstream work for a not-before restriction',()=>{
    const q=structuredClone(p);q.schedule.baseline=captureScheduleBaseline(a.schedule,'2026-11-07T00:00:00Z');
    q.schedule.adjustments=[adjustment('proc-xfmr',{notBefore:'2029-01-01'})];const result=analyzeProject(q);
    expect(result.schedule.tasks.find(t=>t.id==='proc-xfmr')!.start).toBe('2029-01-01');
    expect(result.schedule.tasks.find(t=>t.id==='design')).toMatchObject({start:a.schedule.tasks.find(t=>t.id==='design')!.start,end:a.schedule.tasks.find(t=>t.id==='design')!.end});
    expect(q.schedule.baseline.readyForServiceDate).toBe(a.schedule.readyForServiceDate);
  });
  it('rejects impossible actual records across separate changes and invalid inputs',()=>{
    expect(()=>validateScheduleAdjustments([adjustment('design',{actualStart:'2028-01-20'}),adjustment('design',{id:'second',actualEnd:'2028-01-01'})])).toThrow();
    expect(()=>validateScheduleAdjustments([adjustment('design',{delayDays:NaN})])).toThrow();
    expect(()=>validateScheduleAdjustments([adjustment('design',{notBefore:'2028-02-30'})])).toThrow();
  });
  it('offers no automatic budget expansion for a delivery plan or confirmed supply',()=>{
    const q=structuredClone(p);q.planning={mode:'delivery'};
    expect(hallBudgetTargets(q,a,q.halls[0].id)).toBeUndefined();expect(utilityTargets(q,a)).toBeUndefined();
    q.planning.mode='reference';q.site.utility[0].status='confirmed';expect(utilityTargets(q,a)).toBeUndefined();
  });
});
