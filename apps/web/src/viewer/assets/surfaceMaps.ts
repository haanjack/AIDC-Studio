import * as THREE from 'three';

/** Original, deterministic data maps. Metres, not pixels, determine visible surface scale.
 * The maps can be exported as ordinary glTF images; they do not depend on custom shaders.
 */
export type SurfaceKind = 'powder' | 'brushed' | 'galvanized' | 'epoxy' | 'ribbed-rubber';
/** Sixteen corrugations per texture tile, each at a generic 3.5 mm pitch. */
export const RIBBED_HOSE_REPEAT_M = 16*.0035;
const cache = new Map<string, { normal: THREE.Texture; roughness: THREE.Texture }>();

export function surfaceMaps(kind: SurfaceKind, resolution: 512 | 1024 = 1024) {
  const key = `${kind}:${resolution}`;
  const cached = cache.get(key);
  if (cached) return cached;
  const roughness = new Uint8Array(resolution * resolution * 4);
  const normal = new Uint8Array(roughness.length);
  const height = new Float32Array(resolution * resolution);
  let seed = 2749;
  const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  for (let y = 0; y < resolution; y++) for (let x = 0; x < resolution; x++) {
    const noise = random() - .5;
    const striation = Math.sin(y * Math.PI * 2 / 7) * .3 + Math.sin(y * Math.PI * 2 / 19) * .12;
    const spangle = Math.sin(x * .061 + Math.sin(y * .037) * 3) * Math.cos(y * .049 + Math.cos(x * .043) * 2);
    height[y * resolution + x] = kind === 'brushed' ? striation + noise * .1 : kind === 'galvanized' ? spangle * .2 + noise * .08 : noise * .25;
    const value = Math.round(THREE.MathUtils.clamp((kind === 'ribbed-rubber' ? .92 : .75) + noise * .16 + (kind === 'galvanized' ? spangle * .14 : 0), 0, 1) * 255);
    const i = (y * resolution + x) * 4;
    // glTF-compatible packed ORM: green = roughness, blue = full metalness multiplier.
    roughness.set([255, value, 255, 255], i);
  }
  for (let y = 0; y < resolution; y++) for (let x = 0; x < resolution; x++) {
    const dx = height[y * resolution + (x + 1) % resolution] - height[y * resolution + (x + resolution - 1) % resolution];
    const dy = height[((y + 1) % resolution) * resolution + x] - height[((y + resolution - 1) % resolution) * resolution + x];
    const n = (kind === 'ribbed-rubber' ? new THREE.Vector3(Math.cos(x/resolution*Math.PI*32)*.65,dy*.08,1) : new THREE.Vector3(-dx, -dy, 1)).normalize();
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
    normalScale: new THREE.Vector2(kind === 'ribbed-rubber' ? .8 : .18, kind === 'ribbed-rubber' ? .8 : .18),
    clearcoat: kind === 'powder' || kind === 'epoxy' ? .15 : 0,
    clearcoatRoughness: .4,
  });
  material.name = `aidc-${kind}`;
  return material;
}
