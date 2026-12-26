import type {Project} from '../model/types.ts';
import {findCatalogItem} from '../catalog/catalog.ts';
import type {DryChwTemperatureLimit, EnergySettings} from './types.ts';
import { builtHallIds, ELECTRICAL_ROOM_COOLING_SHARE } from '../engines/context.ts';

const DRY_CHW_DEFAULTS = { dryApproachK: 6, chwSupplyC: 18 };
const DRY_APPROACH_RANGE: [number, number] = [1, 30];
const CHW_SUPPLY_RANGE: [number, number] = [2, 25];
export const CHW_SETPOINT_TOLERANCE_C = .01;

/** A dry coil with any number of units cannot cool below outdoor temperature plus its minimum approach. */
export function dryChwTemperatureLimit(
  outdoorC: number,
  input: Partial<Pick<EnergySettings, 'dryApproachK' | 'chwSupplyC'>> = {},
): DryChwTemperatureLimit | undefined {
  const inRange = (value: number | undefined, [min, max]: [number, number]) =>
    typeof value === 'number' && value >= min && value <= max ? value : undefined;
  const approachK = inRange(input.dryApproachK, DRY_APPROACH_RANGE) ?? DRY_CHW_DEFAULTS.dryApproachK;
  const targetC = inRange(input.chwSupplyC, CHW_SUPPLY_RANGE) ?? DRY_CHW_DEFAULTS.chwSupplyC;
  const minSupplyC = outdoorC + approachK;
  if (minSupplyC > targetC + CHW_SETPOINT_TOLERANCE_C) return { outdoorC, minSupplyC, targetC };
}

export function defaultEnergySettings(project:Project):EnergySettings {
 const liquid=project.equipment.reduce((s,e)=>{const i=findCatalogItem(e.catalogId);return s+(i?.power?.nameplateKW??0)*(i?.cooling?.liquidFraction??0);},0);
 const total=project.equipment.reduce((s,e)=>{const i=findCatalogItem(e.catalogId);return s+(i?.category.endsWith('-rack')?i.power?.nameplateKW??0:0);},0);
 const installedAir=project.equipment.reduce((sum,e)=>{const i=findCatalogItem(e.catalogId);return sum+(i&&['crah','fan-wall'].includes(i.category)?i.capacity?.coolingKW??0:0);},0);
 const air=Math.max(0,total-liquid,installedAir);
 const extra=project.cooling.heatRejection==='hybrid'?air:project.cooling.heatRejection==='dry-cooler'?0:air+liquid;
 const chiller=findCatalogItem(project.cooling.chillerCatalogId)?.capacity?.coolingKW??1500;
 return {points:[{hour:0,loadPct:30,outdoorC:18},{hour:8,loadPct:80,outdoorC:25},{hour:13,loadPct:100,outdoorC:32},{hour:20,loadPct:50,outdoorC:24}],durationHours:24,
  primaryLengthM:80,primaryDnMM:0,primaryBranchDnMM:0,primaryPumpSpeedPct:100,primaryPumpDpKPa:100,primaryEfficiency:.72,hxDpKPa:40,primaryMinorK:4,
  dryCoolerUnits:project.cooling.heatRejection==='hybrid'||project.cooling.heatRejection==='dry-cooler'?Math.ceil((project.cooling.heatRejection==='dry-cooler'?total:liquid)*1.15/2000)+(total>0?1:0):0,
   chillerUnits:extra>0?Math.ceil(extra*1.25/chiller)+1:0,...DRY_CHW_DEFAULTS,dryRatedOutdoorC:20,dryRatedSupplyC:30,dryRatedReturnC:40,
  chillerCop:project.cooling.heatRejection==='water-cooled-chiller'?6:3.3,chillerDeratePctPerK:1,chillerCopPenaltyPctPerK:2,minFanPct:30,
  upsEfficiency:.97,distributionLossPct:1,transformerLossPct:1.5,auxiliaryKW:total>0?50*builtHallIds(project).size:0,electricalRoomCop:1/ELECTRICAL_ROOM_COOLING_SHARE};
}
// Validated points start at hour zero and hold each value until the next change.
export function energyConditionAtHour(settings: EnergySettings, hour: number) {
 const points = settings.points;
 for (let i = points.length - 1; i > 0; i--) {
  if (hour >= points[i].hour) return points[i];
 }
 return points[0];
}

export function energySettings(project:Project,input:Partial<EnergySettings>=project.power.energyStudy??{}):EnergySettings {
 const defaults=defaultEnergySettings(project);
 const durationHours=input.durationHours??defaults.durationHours;
 const s={...defaults,...input,points:input.points??defaults.points.filter(point=>point.hour<durationHours)};
  const ranges:Partial<Record<keyof EnergySettings,[number,number]>>={durationHours:[1,168],primaryLengthM:[0,10000],primaryDnMM:[0,1000],primaryBranchDnMM:[0,1000],primaryPumpSpeedPct:[0,120],primaryPumpDpKPa:[1,2000],primaryEfficiency:[.05,1],hxDpKPa:[.1,5000],primaryMinorK:[0,500],dryCoolerUnits:[0,10000],chillerUnits:[0,10000],dryApproachK:DRY_APPROACH_RANGE,dryRatedOutdoorC:[-30,50],dryRatedSupplyC:[0,80],dryRatedReturnC:[1,95],chwSupplyC:CHW_SUPPLY_RANGE,chillerCop:[1,12],electricalRoomCop:[1,12],chillerDeratePctPerK:[0,5],chillerCopPenaltyPctPerK:[0,10],minFanPct:[0,100],upsEfficiency:[.5,1],distributionLossPct:[0,10],transformerLossPct:[0,10],auxiliaryKW:[0,1e6]};
 for(const [key,[lo,hi]] of Object.entries(ranges)){const value=s[key as keyof EnergySettings];if(typeof value!=='number'||!Number.isFinite(value)||value<lo||value>hi)throw Error(`energy-input:${key}`);}
 if(!Number.isInteger(s.durationHours)||!Number.isInteger(s.dryCoolerUnits)||!Number.isInteger(s.chillerUnits)||s.dryRatedReturnC<=s.dryRatedSupplyC||s.dryRatedSupplyC<=s.dryRatedOutdoorC)throw Error('energy-rating');
 if([s.dryCoolerOutageUnits??0,s.chillerOutageUnits??0].some(n=>!Number.isInteger(n)||n<0||n>10000))throw Error('energy-outage');
 if(s.loadSource!==undefined&&s.loadSource!=='manual'&&s.loadSource!=='workloads')throw Error('energy-load-source');
 if(s.workloadStarts!==undefined&&(typeof s.workloadStarts!=='object'||s.workloadStarts===null||Array.isArray(s.workloadStarts)||Object.values(s.workloadStarts).some(hour=>!Number.isFinite(hour)||hour<0||hour>168)))throw Error('energy-workload-start');
 if(s.workloadTargets!==undefined&&(typeof s.workloadTargets!=='object'||s.workloadTargets===null||Array.isArray(s.workloadTargets)||Object.values(s.workloadTargets).some(target=>typeof target!=='string'||target.length>600)))throw Error('energy-workload-target');
 if(!Array.isArray(s.points)||!s.points.length||s.points.length>168)throw Error('energy-points');
 s.points=s.points.map(p=>({...p})).sort((a,b)=>a.hour-b.hour);
 if(s.points[0].hour!==0||s.points.some((p,i)=>!Number.isInteger(p.hour)||p.hour<0||p.hour>=s.durationHours||i>0&&p.hour===s.points[i-1].hour||!Number.isFinite(p.loadPct)||p.loadPct<0||p.loadPct>100||!Number.isFinite(p.outdoorC)||p.outdoorC< -40||p.outdoorC>55))throw Error('energy-point');
 return s;
}
