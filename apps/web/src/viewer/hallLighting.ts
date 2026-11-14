import type {LightStrip} from './geometry/primMeshes.ts';

/** The same bounded strip sample used by the browser's detailed preview.
 * These are visual calibration values, not measured lumens, lux or electrical load.
 */
export function hallLightingRig(strips:readonly LightStrip[],clearHeight:number){
  if(!strips.length)return undefined;
  const count=Math.min(6,strips.length);
  return {
    schema:'aidc.lighting-rig/1',revision:'hall-strips/1',calibration:'visual-reference-not-photometric',
    source:'hall-light-primitives',fixtureCount:strips.length,selection:'bounded-even-strip-sample',
    lights:Array.from({length:count},(_,i)=>{
      const strip=strips[Math.floor((i+.5)*strips.length/count)],depthM=.08;
      return {
        sourceId:strip.primId,
        position:[strip.x,strip.z-.04,-strip.y] as [number,number,number],
        target:[strip.x,0,-strip.y] as [number,number,number],
        // Local +Y is the narrow dimension; preserve long-axis roll for Y-oriented strips.
        up:(strip.axis==='x'?[0,0,-1]:[-1,0,0]) as [number,number,number],
        widthM:strip.len,depthM,color:'#f1f5ff',browserIntensity:18,
        energy:1.6,areaEnergy:strip.len*depthM*20,
        cyclesPowerW:strip.len*depthM*437.5,
        rangeM:Math.min(100,Math.max(9,clearHeight*2)),angleDeg:64,
      };
    }),
  };
}
