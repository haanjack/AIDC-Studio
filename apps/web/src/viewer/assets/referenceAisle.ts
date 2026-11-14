export const REFERENCE_ROOM = { schema: 'aidc.reference-room/1', min: [-4.4, 0, -3.6], max: [4.4, 3.6, 3.6], eyeHeightM: 1.7, aisleClearWidthM: 1.5 };
export const REFERENCE_LIGHTING = {
  schema: 'aidc.lighting-rig/1', revision: 'aisle-strips/1', calibration: 'visual-reference-not-photometric',
  lights: [-3, -1.8, -.6, .6, 1.8, 3].map(x => ({ position: [x, 3.40, 0] as [number,number,number], color: '#eaf1ff', energy: 1.1, rangeM: 8, angleDeg: 66, cyclesPowerW: 35, widthM: 1.1, depthM: .1 })),
};
export function referenceRows(rackDepthM: number) {
  return [1, -1].map((side, row) => ({ id: row ? 'B' : 'A', z: side * (REFERENCE_ROOM.aisleClearWidthM / 2 + rackDepthM / 2), rotation: row ? Math.PI : 0 }));
}
