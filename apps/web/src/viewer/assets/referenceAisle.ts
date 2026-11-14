export const REFERENCE_ROOM = { schema: 'aidc.reference-room/1', min: [-4.4, 0, -3.6], max: [4.4, 3.6, 3.6], eyeHeightM: 1.7, aisleClearWidthM: 1.5 };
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
