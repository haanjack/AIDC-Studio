import type {EnergySettings} from './types.ts';
const clamp=(x:number,a:number,b:number)=>Math.max(a,Math.min(b,x));
/** Lumped dry coil, infinite air capacity approximation. UA is inferred from explicit rating temperatures, not an OEM curve. */
export function dryCoil(loadKW:number,flowCapacityKWK:number,targetC:number,outdoorC:number,units:number,unitKW:number,unitFanKW:number,s:EnergySettings){
 const ratedKW=units*unitKW,q=Math.max(0,loadKW),c=flowCapacityKWK;
 if(q<1e-9||ratedKW<=0||c<=1e-9)return {removedKW:0,capacityKW:ratedKW,supplyC:targetC,fanKW:0,fanRatio:0};
 const referenceCapacity=unitKW/(s.dryRatedReturnC-s.dryRatedSupplyC);
 const ua=-units*referenceCapacity*Math.log((s.dryRatedSupplyC-s.dryRatedOutdoorC)/(s.dryRatedReturnC-s.dryRatedOutdoorC));
 const delta=targetC-outdoorC;
 const requiredUA=delta>0?c*Math.log1p(Math.min(q,ratedKW)/(c*delta)):Infinity;
 const fanRatio=outdoorC+s.dryApproachK>targetC?1:clamp((requiredUA/ua)**(1/.6),s.minFanPct/100,1);
 const effectiveUA=ua*fanRatio**.6;
 const denom=c*Math.expm1(effectiveUA/c);
 const supplyC=denom>1e-12?Math.max(targetC,outdoorC+s.dryApproachK,outdoorC+Math.min(q,ratedKW)/denom):Math.max(targetC,outdoorC+s.dryApproachK);
 return {removedKW:Math.min(q,ratedKW),capacityKW:ratedKW,supplyC,fanKW:units*unitFanKW*fanRatio**3,fanRatio};
}
/** Editable planning COP/derating approximation. Water-cooled mode omits dry-bulb corrections; no wet-bulb/tower model. */
export function chillerPlant(loadKW:number,outdoorC:number,units:number,unitKW:number,waterCooled:boolean,s:EnergySettings){
 const hot=waterCooled?0:Math.max(0,outdoorC-35),capacityKW=units*unitKW*clamp(1-hot*s.chillerDeratePctPerK/100,0,1);
 const removedKW=Math.min(Math.max(0,loadKW),capacityKW),plr=capacityKW>0?removedKW/capacityKW:0;
 const cop=s.chillerCop/(1+hot*s.chillerCopPenaltyPctPerK/100)*(.85+.15*plr);
 return {removedKW,capacityKW,powerKW:removedKW/Math.max(1,cop),cop};
}
