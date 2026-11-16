import * as THREE from 'three';
import {CABLE_JACKET_TILE_M,CABLE_JACKET_SURFACE_MODEL} from '../cableSurfaceUV.ts';

/** Original, deterministic data maps. Metres, not pixels, determine visible surface scale.
 * The maps can be exported as ordinary glTF images; they do not depend on custom shaders.
 */
export type SurfaceKind = 'powder' | 'brushed' | 'galvanized' | 'epoxy' | 'ribbed-rubber' | 'cable-jacket';
/** Sixteen corrugations per texture tile, each at a generic 3.5 mm pitch. */
export const RIBBED_HOSE_REPEAT_M = 16*.0035;
const cache = new Map<string, { normal: THREE.Texture; roughness: THREE.Texture }>();

/** Periodic value noise: neighbouring tiles share their values and first derivatives.
 * Elongated cells give short, irregular brush marks rather than full-width sine bands.
 */
function periodicGrain(columns: number, rows: number, seed: number) {
  const values = new Float32Array(columns * rows);
  for (let i = 0; i < values.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    values[i] = seed / 4294967296 - .5;
  }
  const phaseX = (seed & 65535) / 65536 * columns, phaseY = (seed >>> 16) / 65536 * rows;
  return (u: number, v: number) => {
    const x = u * columns + phaseX, y = v * rows + phaseY, ix = Math.floor(x), iy = Math.floor(y);
    const sx = x - ix, sy = y - iy, fx = sx * sx * (3 - 2 * sx), fy = sy * sy * (3 - 2 * sy);
    const x0 = ix % columns, x1 = (ix + 1) % columns, y0 = (iy % rows) * columns, y1 = ((iy + 1) % rows) * columns;
    const a = values[y0 + x0] * (1 - fx) + values[y0 + x1] * fx;
    const b = values[y1 + x0] * (1 - fx) + values[y1 + x1] * fx;
    return a * (1 - fy) + b * fy;
  };
}

export function surfaceMaps(kind: SurfaceKind, resolution: 512 | 1024 = 1024) {
  const key = `${kind}:${resolution}`;
  const cached = cache.get(key);
  if (cached) return cached;
  const roughness = new Uint8Array(resolution * resolution * 4);
  const normal = new Uint8Array(roughness.length);
  const height = new Float32Array(resolution * resolution);
  const grain = kind === 'brushed' ? [periodicGrain(24, 160, 2749), periodicGrain(8, 48, 7193), periodicGrain(64, 96, 6101)] : null;
  const jacket=kind==='cable-jacket'?[periodicGrain(8,8,4219),periodicGrain(32,32,9137),periodicGrain(64,64,6299),periodicGrain(4,64,1187)]:null;
  let seed = 2749;
  const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  for (let y = 0; y < resolution; y++) for (let x = 0; x < resolution; x++) {
    const noise = random() - .5;
    const spangle = Math.sin(x * .061 + Math.sin(y * .037) * 3) * Math.cos(y * .049 + Math.cos(x * .043) * 2);
    height[y * resolution + x] = kind === 'galvanized' ? spangle * .2 + noise * .08 : noise * .25;
    const value = Math.round(THREE.MathUtils.clamp((kind === 'ribbed-rubber' ? .92 : .75) + noise * .16 + (kind === 'galvanized' ? spangle * .14 : 0), 0, 1) * 255);
    const i = (y * resolution + x) * 4;
    // glTF-compatible packed ORM: green = roughness, blue = full metalness multiplier.
    roughness.set([255, value, 255, 255], i);
    if (grain) {
      const u = (x + .5) / resolution, v = (y + .5) / resolution;
      const fine = grain[0](u, v), medium = grain[1](u, v), cross = grain[2](u, v);
      // Original generic finish, not an OEM scan. Height is in metres over the
      // same 120 mm tile used by metricSurfaceUV; both resolutions keep its scale.
      height[y * resolution + x] = fine * .000016 + medium * .000006 + cross * .000003;
      roughness[i + 1] = Math.round(THREE.MathUtils.clamp(.75 + fine * .10 + medium * .08 + cross * .04, 0, 1) * 255);
    }
    if(jacket){
      const u=(x+.5)/resolution,v=(y+.5)/resolution,coarse=jacket[0](u,v),medium=jacket[1](u,v),fine=jacket[2](u,v),extrusion=jacket[3](u,v);
      // Original shallow polymer finish over an 8 mm nominal tile, in metres.
      // Short irregular extrusion marks avoid continuous decorative stripe bands.
      height[y*resolution+x]=coarse*.000008+medium*.000004+fine*.0000015+extrusion*.000003;
      roughness[i+1]=Math.round((.58+coarse*.10+medium*.06+extrusion*.02)*255);
    }
  }
  for (let y = 0; y < resolution; y++) for (let x = 0; x < resolution; x++) {
    const dx = height[y * resolution + (x + 1) % resolution] - height[y * resolution + (x + resolution - 1) % resolution];
    const dy = height[((y + 1) % resolution) * resolution + x] - height[((y + resolution - 1) % resolution) * resolution + x];
    const slopeScale = kind === 'brushed' ? resolution / (.12 * 2) : kind==='cable-jacket'?resolution/(CABLE_JACKET_TILE_M*2):1;
    const n = (kind === 'ribbed-rubber' ? new THREE.Vector3(Math.cos(x/resolution*Math.PI*32)*.65,dy*.08,1) : new THREE.Vector3(-dx * slopeScale, -dy * slopeScale, 1)).normalize();
    normal.set([Math.round((n.x * .5 + .5) * 255), Math.round((n.y * .5 + .5) * 255), Math.round((n.z * .5 + .5) * 255), 255], (y * resolution + x) * 4);
  }
  const texture = (data: Uint8Array, suffix: string) => {
    // GLTFExporter bakes normal-map conventions with drawImage. A canvas-backed image
    // supports that path in browsers; typed arrays keep asset generation usable in Node.
    let t: THREE.Texture;
    if (typeof document !== 'undefined') {
      const canvas = document.createElement('canvas'); canvas.width = canvas.height = resolution;
      const context = canvas.getContext('2d')!;
      context.putImageData(new ImageData(new Uint8ClampedArray(data), resolution, resolution), 0, 0);
      t = new THREE.CanvasTexture(canvas);
    } else t = new THREE.DataTexture(data, resolution, resolution, THREE.RGBAFormat);
    t.name = `aidc-${kind}-${suffix}`;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = 8;
    t.colorSpace = THREE.NoColorSpace;
    t.needsUpdate = true;
    return t;
  };
  const maps = { normal: texture(normal, 'normal'), roughness: texture(roughness, 'roughness') };
  cache.set(key, maps);
  return maps;
}

/** Callers own the material; shared data textures live for the application lifetime. */
export function industrialMaterial(kind: SurfaceKind, color: THREE.ColorRepresentation, metalness = .5) {
  const maps = surfaceMaps(kind);
  const material = new THREE.MeshPhysicalMaterial({
    color, metalness, roughness: kind === 'brushed' ? .38 : kind === 'epoxy' ? .42 : kind === 'ribbed-rubber' ? .9 : .62,
    roughnessMap: maps.roughness, metalnessMap: maps.roughness, normalMap: maps.normal,
    normalScale: new THREE.Vector2(kind === 'ribbed-rubber' ? .8 : kind === 'brushed' ? 1 : .18, kind === 'ribbed-rubber' ? .8 : kind === 'brushed' ? 1 : .18),
    clearcoat: kind === 'powder' || kind === 'epoxy' ? .15 : 0,
    clearcoatRoughness: .4,
  });
  material.name = `aidc-${kind}`;
  return material;
}

/** Shared jacket/boot finish for the project and reference aisle. No displacement
 * or baked colour variation: hall role colours and nominal cable bounds remain. */
export function cableJacketMaterial(color:THREE.ColorRepresentation,highlight=false) {
  const maps=surfaceMaps('cable-jacket');
  const material=new THREE.MeshStandardMaterial({color,metalness:0,roughness:1,roughnessMap:maps.roughness,metalnessMap:maps.roughness,normalMap:maps.normal,normalScale:new THREE.Vector2(1,1),emissive:highlight?color:'#000000',emissiveIntensity:highlight?.08:0});
  material.name='aidc-'+CABLE_JACKET_SURFACE_MODEL;
  material.userData={aidcCableSurface:{schema:'aidc.cable-surface/1',surfaceModel:CABLE_JACKET_SURFACE_MODEL,basis:'original-generic-polymer',tileM:CABLE_JACKET_TILE_M,tubeUV:'axial-distance+integer-circumference',mouldedBootUV:'local-planar-metric',geometryDisplacement:false}};
  return material;
}
