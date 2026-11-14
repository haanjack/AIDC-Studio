import type {LightStrip} from './geometry/primMeshes.ts';

/** The same bounded strip sample used by the browser's detailed preview.
 * These are visual calibration values, not measured lumens, lux or electrical load.
 */
export function hallLightingRig(strips:readonly LightStrip[],clearHeight:number){
  if(!strips.length)return undefined;
  const count=Math.min(9,strips.length);
  const contained=strips.filter(s=>s.containmentId),open=strips.filter(s=>!s.containmentId);
  const enclosedCount=Math.min(contained.length,Math.max(Math.ceil(count/2),count-open.length));
  const sample=(items:readonly LightStrip[],n:number)=>Array.from({length:n},(_,i)=>items[Math.floor((i+.5)*items.length/n)]);
  const selected=[...sample(contained,enclosedCount),...sample(open,count-enclosedCount)];
  return {
    schema:'aidc.lighting-rig/1',revision:'hall-strips/2',calibration:'visual-reference-not-photometric',
    source:'hall-light-primitives',fixtureCount:strips.length,containedFixtureCount:contained.length,selection:'bounded-contained-and-open-sample',
    lights:selected.map(strip=>{
      const depthM=.08;
      return {
        sourceId:strip.primId,
        ...(strip.containmentId?{containmentId:strip.containmentId}:{}),
        position:[strip.x,strip.z-.04,-strip.y] as [number,number,number],
        target:[strip.x,0,-strip.y] as [number,number,number],
        // Local +Y is the narrow dimension; preserve long-axis roll for Y-oriented strips.
        up:(strip.axis==='x'?[0,0,-1]:[-1,0,0]) as [number,number,number],
        widthM:strip.len,depthM,color:'#f1f5ff',browserIntensity:18,
        // Native area calibration from same-source captures; spot remains the lower-cost route.
        energy:1.6,areaEnergy:strip.len*depthM*7,
        cyclesPowerW:strip.len*depthM*437.5,
        rangeM:Math.min(100,Math.max(9,clearHeight*2)),angleDeg:64,
      };
    }),
  };
}
