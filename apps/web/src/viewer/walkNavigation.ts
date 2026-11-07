/** Pitch and dedicated vertical controls share these bounded, frame-rate independent calculations. */
export function walkPitch(pitch:number,direction:number,dt:number):number {
  return Math.max(-85,Math.min(85,pitch+direction*70*Math.max(0,Math.min(.1,dt))));
}
export function walkElevation(forward:number,shift:boolean):number {
  return shift?forward:0;
}
