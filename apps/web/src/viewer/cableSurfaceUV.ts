import * as T from 'three';

export const CABLE_JACKET_TILE_M=.008;
export const CABLE_JACKET_SURFACE_MODEL='generic-jacket-micrograin/1';

/** Portable tube UVs: measured centreline chords along the cable and whole
 * texture periods around it. Whole wraps keep the two seam vertices consistent.
 * Circumferential grain scale is quantized to the nearest whole wrap, not an OEM
 * surface measurement. Positions, normals, indices and jacket radius are untouched. */
export function cableJacketUV<G extends T.BufferGeometry>(geometry:G,path:T.Curve<T.Vector3>,segments:number,radialSegments:number,radius:number):G {
  const uv=geometry.getAttribute('uv'),wraps=Math.max(1,Math.round(2*Math.PI*radius/CABLE_JACKET_TILE_M));
  const current=new T.Vector3(),previous=new T.Vector3();let length=0;
  for(let i=0;i<=segments;i++) {
    path.getPointAt(i/segments,current);if(i)length+=current.distanceTo(previous);previous.copy(current);
    for(let j=0;j<=radialSegments;j++)uv.setXY(i*(radialSegments+1)+j,length/CABLE_JACKET_TILE_M,j/radialSegments*wraps);
  }
  uv.needsUpdate=true;return geometry;
}
