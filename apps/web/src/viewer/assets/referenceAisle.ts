import type { NativeReflectionVolumes } from '@aidc/core';

export const REFERENCE_ROOM = { schema: 'aidc.reference-room/1', min: [-4.4, 0, -3.6], max: [4.4, 3.6, 3.6], eyeHeightM: 1.7, aisleClearWidthM: 1.5 };
export const REFERENCE_TRAY_HEIGHT_M=2.70;
export const REFERENCE_LIGHTING = {
  schema: 'aidc.lighting-rig/1', revision: 'aisle-crosslight/2', calibration: 'visual-reference-not-photometric',
  lights: [
    ...[-.9,0,.9].flatMap(x=>[-1,1].map(side=>({position:[x,3.40,side*.50] as [number,number,number],target:[x,1.25,-side*.82] as [number,number,number],color:'#eaf1ff',energy:1.6,rangeM:8,angleDeg:48,cyclesPowerW:35,widthM:.80,depthM:.10}))),
    ...[-3,3].map(x=>({position:[x,3.40,0] as [number,number,number],target:[x,0,0] as [number,number,number],color:'#eaf1ff',energy:1.1,rangeM:8,angleDeg:64,cyclesPowerW:35,widthM:.80,depthM:.10})),
  ],
};
export function referenceRows(rackDepthM: number) {
  return [1, -1].map((side, row) => ({ id: row ? 'B' : 'A', z: side * (REFERENCE_ROOM.aisleClearWidthM / 2 + rackDepthM / 2), rotation: row ? Math.PI : 0 }));
}
export function referenceReflections(rackDepthM:number):NativeReflectionVolumes {
  const height=REFERENCE_ROOM.max[1],inner=REFERENCE_ROOM.aisleClearWidthM,face=inner/2+rackDepthM;
  const volumes:NativeReflectionVolumes['volumes']=[{id:'reference:aisle',kind:'aisle',sourceIds:['reference-row-A','reference-row-B'],center:[0,(height-.08)/2,0],size:[2.4,height+.08,inner+.2],rotationYRad:0,capture:[0,1.5,0]}];
  for(const side of [-1,1]) {
    const width=REFERENCE_ROOM.max[2]-face-.15;
    if(width<.6)continue;
    volumes.push({id:`reference:service:${side}`,kind:'service',sourceIds:[side>0?'reference-row-A':'reference-row-B'],center:[0,(height-.08)/2,side*(face+(width-.12)/2)],size:[2.4,height+.08,width+.12],rotationYRad:0,capture:[0,1.5,side*(face+width*.55)]});
  }
  return {schema:'aidc.reflection-volumes/1',units:'m',axes:'glTF-y-up',hallId:null,volumes};
}
