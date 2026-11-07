import type {FacilityServiceGroup} from './types.ts';
export const FACILITY_SERVICE_CATEGORIES:Record<FacilityServiceGroup['service'],readonly string[]>={
  power:['ups','transformer','switchgear','generator','battery','rpp'],
  liquid:['cdu','chiller','dry-cooler','cooling-tower'],
  air:['crah','fan-wall','chiller','dry-cooler'],
};
