/** Optional delivery constraints. A reference design needs none of these inputs. */
export interface PlanningSettings {
  mode: 'reference' | 'delivery';
  asOf?: string;
  supplyPolicy?: 'normal' | 'n-1';
  reservePct?: number;
  serviceGroups?: FacilityServiceGroup[];
  incidents?: FacilityIncident[];
}
export interface FacilityServiceGroup {
  id: string;
  name: string;
  source?: string;
  service: 'power' | 'liquid' | 'air';
  rackIds: string[];
  /** Explicitly reconciled units. A spatial icon alone never adds capacity. */
  units: {assetId: string; capacityKW: number; availableFrom?: string}[];
  redundancy: 'none' | 'n+1';
}
export interface FacilityIncident {
  id: string;
  assetId: string;
  start: string;
  end?: string;
  reason: string;
  source: string;
}
export interface ScheduleAdjustment {
  id: string;
  taskId: string;
  kind: 'utility' | 'delivery' | 'permit' | 'installation' | 'maintenance' | 'manual' | 'other';
  delayDays?: number;
  notBefore?: string;
  durationDays?: number;
  actualStart?: string;
  actualEnd?: string;
  reason: string;
  source: string;
  recordedAt: string;
}
export interface ScheduleBaseline {
  capturedAt: string;
  readyForServiceDate: string;
  tasks: {id: string; start: string; end: string}[];
  capacityRamp: {date: string; gpus: number; itKW: number}[];
}
