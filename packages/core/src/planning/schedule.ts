import type {DeploymentWave, EquipmentInstance, Project, ScheduleAnalysis} from '../model/types.ts';
import type {ScheduleAdjustment, ScheduleBaseline} from './types.ts';

// Explicit equipment assignment takes precedence over SU membership.
// An unassigned item is installed with the first wave.
export function scheduleWaveId(waves: readonly DeploymentWave[], e: Pick<EquipmentInstance, 'waveId' | 'podId'>) {
  if (e.waveId && waves.some(w => w.id === e.waveId)) return e.waveId;
  const podId = e.podId;
  const wave = podId ? waves.find(w => w.podIds.includes(podId)) : undefined;
  return wave?.id ?? waves[0]?.id ?? 'wave-all';
}

export const validPlanningDate = (value: unknown): value is string => typeof value === 'string'
  && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value))
  && new Date(value).toISOString().slice(0, 10) === value;
const boundedText = (value: unknown, max: number) => typeof value === 'string' && !!value.trim() && value.length <= max;
export function validateScheduleAdjustments(adjustments: ScheduleAdjustment[]): void {
  if (!Array.isArray(adjustments) || adjustments.length > 500) throw new Error('schedule-adjustments');
  const ids = new Set<string>();
  const actuals=new Map<string,{start?:string;end?:string}>();
  for (const a of adjustments) {
    if (!a || !boundedText(a.id,160) || ids.has(a.id) || !boundedText(a.taskId,160)
      || !['utility','delivery','permit','installation','maintenance','manual','other'].includes(a.kind)
      || !boundedText(a.reason,2000) || !boundedText(a.source,500)
      || typeof a.recordedAt !== 'string' || !Number.isFinite(Date.parse(a.recordedAt))
      || [a.notBefore,a.actualStart,a.actualEnd].some(d => d !== undefined && !validPlanningDate(d))
      || [a.delayDays,a.durationDays].some(n => n !== undefined && (!Number.isInteger(n) || n < 0 || n > 3650))
      || a.actualEnd && a.actualStart && a.actualEnd < a.actualStart
      || [a.delayDays,a.durationDays,a.notBefore,a.actualStart,a.actualEnd].every(v => v === undefined)) throw new Error('schedule-adjustment');
    ids.add(a.id);
    const actual=actuals.get(a.taskId)??{};
    if(a.actualStart)actual.start=a.actualStart;
    if(a.actualEnd)actual.end=a.actualEnd;
    if(actual.start&&actual.end&&actual.end<actual.start)throw new Error('schedule-actual-order');
    actuals.set(a.taskId,actual);
  }
}
/** Snapshot only: later edits never move the baseline. */
export function captureScheduleBaseline(schedule: ScheduleAnalysis, capturedAt: string): ScheduleBaseline {
  if (!Number.isFinite(Date.parse(capturedAt))) throw new Error('schedule-baseline-date');
  return {capturedAt, readyForServiceDate:schedule.readyForServiceDate,
    tasks:schedule.tasks.map(({id,start,end})=>({id,start,end})), capacityRamp:structuredClone(schedule.capacityRamp)};
}
export function scheduleChanges(project: Project, schedule: ScheduleAnalysis) {
  const baseline = project.schedule.baseline;
  const before = new Map(baseline?.tasks.map(t=>[t.id,t]));
  return schedule.tasks.map(task=>({task, baseline:before.get(task.id),
    deltaDays:before.has(task.id) ? Math.round((Date.parse(task.end)-Date.parse(before.get(task.id)!.end))/86400000) : undefined,
    adjustments:(project.schedule.adjustments??[]).filter(a=>a.taskId===task.id)}));
}
