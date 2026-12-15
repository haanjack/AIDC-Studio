import type {HydraulicGraph,HydraulicResult,HydraulicSolution} from '../hydraulics/types.ts';
export interface EnergyPoint {hour:number;loadPct:number;outdoorC:number}
export interface DryChwTemperatureLimit {
  outdoorC: number;
  minSupplyC: number;
  targetC: number;
}
/** All defaults are editable planning assumptions. Units are explicit; no control outputs. */
export interface EnergySettings {
 points:EnergyPoint[];durationHours:number;
 loadSource?:'manual'|'workloads';
 workloadStarts?:Record<string,number>;
 workloadTargets?:Record<string,string>;
 dryCoolerOutageUnits?:number;
 chillerOutageUnits?:number;
 primaryLengthM:number;primaryDnMM:number;primaryBranchDnMM:number;primaryPumpSpeedPct:number;primaryPumpDpKPa:number;primaryEfficiency:number;hxDpKPa:number;primaryMinorK:number;
 dryCoolerUnits:number;chillerUnits:number;dryApproachK:number;dryRatedOutdoorC:number;dryRatedSupplyC:number;dryRatedReturnC:number;chwSupplyC:number;chillerCop:number;chillerDeratePctPerK:number;chillerCopPenaltyPctPerK:number;minFanPct:number;
 upsEfficiency:number;distributionLossPct:number;transformerLossPct:number;auxiliaryKW:number;
 /** COP of the electrical rooms' cooling, which takes out the UPS and transformer losses made there */
 electricalRoomCop:number;
}
export interface EnergyScenario {settings:EnergySettings}
export interface PrimaryCircuit {
 id:string;hallId:string;kind:'fws'|'chw';graph:HydraulicGraph;solution:HydraulicSolution;flowLpm:number;dpKPa:number;pumpKW:number;
 group?:number;
 siteRoute?:ReturnType<typeof import('../facility/connections.ts').facilityThermalRoutes>[number];
 disconnectedAssetId?:string;
 branches:{equipmentId:string;flowLpm:number;referenceFlowLpm:number;dpKPa:number}[];
}
export interface EnergySnapshot {
 hour:number;loadPct:number;outdoorC:number;itKW:number;networkKW:number;liquidITKW:number;airITKW:number;
 tcsPumpKW:number;tcsHydraulicKW:number;primaryPumpKW:number;primaryHydraulicKW:number;crahFanKW:number;dryFanKW:number;chillerKW:number;electricalRoomCoolingKW:number;
 upsLossKW:number;distributionLossKW:number;transformerLossKW:number;auxiliaryKW:number;facilityKW:number;pue:number|null;
 fwsSupplyC:number|null;fwsReturnC:number|null;tcsSupplyMaxC:number|null;tcsReturnMaxC:number|null;
 liquidCoolingDemandKW:number;airCoolingDemandKW:number;liquidCollectedKW:number;airCollectedKW:number;
 fwsFlowLpm:number;chwFlowLpm:number;dryRemovedKW:number;chillerRemovedKW:number;
 dryCapacityKW:number;chillerCapacityKW:number;unremovedKW:number;externalHeatKW:number;directHeatKW:number;plantHeatKW:number;heatResidualKW:number;
 gridLimitKW:number|null;overBudgetKW:number;electricalResidualKW:number;lowFlowRacks:number;isolatedRacks:number;overTempRacks:number;hydraulicConverged:boolean;
 workloadInput?:{activeIds:string[];computeKW:number;unservedKW:number;byUnit?:{target:string;kw:number}[]};
 warnings:string[];
}
export interface EnergyResult {
 model:'aidc-energy-thermal/1';sourceProjectId:string;settings:EnergySettings;
 linkedPlant?:{assetId:string;catalogId:string;circuit:string;capacityKW:number}[];references:string[];assumptions:string[];samples:EnergySnapshot[];
 circuits:PrimaryCircuit[];selected:{index:number;hydraulics:HydraulicResult[]};
 summary:{facilityKWh:number;itKWh:number;coolingKWh:number;lossKWh:number;auxiliaryKWh:number;externalHeatKWh:number;unremovedKWh:number;peakKW:number;pue:number|null;maxElectricalResidualKW:number;maxHeatResidualKW:number;overBudgetHours:number;thermalIssueHours:number};
}
