import type {Vec3} from '../model/types.ts';
/** Steady single-phase secondary-loop model. Inputs are planner estimates unless replaced with measured data. */
export interface HydraulicSettings {
  fluid?: 'treated-water'|'pg25';
  viscosityMPaS?: number;
  roughnessMM?: number;
  headerDnMM?: number;
  branchDnMM?: number;
  rackDpKPa?: number;
  minorLossK?: number;
  pumpSpeedPct?: number;
  pumpEfficiency?: number;
  shutoffRatio?: number;
  offlineCduIds?: string[];
  closedRackIds?: string[];
}
export interface HydraulicNode {id:string;position:Vec3}
export interface HydraulicEdge {
 id:string;from:number;to:number;kind:'pipe'|'rack'|'heat-exchanger'|'pump';
 runIds?:string[];equipmentId?:string;lengthM?:number;dnMM?:number;minorK?:number;
 referenceFlowLpm?:number;referenceDpKPa?:number;shutoffKPa?:number;speed?:number;disabled?:boolean;
}
export interface HydraulicGraph {nodes:HydraulicNode[];edges:HydraulicEdge[]}
export interface HydraulicFluid {densityKgM3:number;cpKJkgK:number;viscosityPaS:number;roughnessM:number}
export interface HydraulicSolution {
 pressureKPa:number[];flowLpm:number[];converged:boolean;iterations:number;maxMassResidualLpm:number;
 activeNodes:boolean[];components:number[][];
}
export interface HydraulicRackResult {
 equipmentId:string;tag:string;podId?:string;heatKW:number;requiredFlowLpm:number;flowLpm:number;flowRatio:number;
 dpKPa:number;supplyC:number|null;returnC:number|null;maxSupplyC?:number;maxReturnC?:number;status:'ok'|'low-flow'|'isolated'|'closed'|'thermal-limit';
}
export interface HydraulicPumpResult {
 equipmentId:string;tag:string;flowLpm:number;externalDpKPa:number;hydraulicKW:number;estimatedInputKW:number;offline:boolean;
}
export type HydraulicPipeStatus = 'normal' | 'check' | 'offline-cdu' | 'no-flow' | 'unverified';
export interface HydraulicPipeResult {
 runId:string;medium?:'hose';flowLpm:number;velocityMs:number;frictionDpKPa:number;relativePressureKPa:number;
 segments:{a:Vec3;b:Vec3;dnMM:number;flowLpm:number;flowDirection?:-1|0|1;relativePressureKPa:number;temperatureC:number|null;velocityMs:number;offlineCduConnection?:true;status:HydraulicPipeStatus}[];
 temperatureC:number|null;system:'tcs-supply'|'tcs-return';points:Vec3[];dnMM:number;
}
export interface HydraulicLoopResult {
 id:string;rackIds:string[];cduIds:string[];heatKW:number;transportedHeatKW:number;uncooledHeatKW:number;flowLpm:number;supplyC:number|null;returnC:number|null;
 capacityKW:number;thermalStatus:'ok'|'no-flow'|'over-capacity'|'warm-supply';heatBalanceResidualKW:number|null;
}
export interface HydraulicResult {
 hallId:string;model:'steady-tcs-1d';settings:Required<HydraulicSettings>;fluid:HydraulicFluid;
 converged:boolean;iterations:number;maxMassResidualLpm:number;
 racks:HydraulicRackResult[];pumps:HydraulicPumpResult[];pipes:HydraulicPipeResult[];loops:HydraulicLoopResult[];
 assumptions:string[];warnings:{code:string;equipmentIds:string[];count:number}[];
 totalFlowLpm:number;heatKW:number;estimatedPumpKW:number;
}
