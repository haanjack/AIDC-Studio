import * as THREE from 'three';

export const DGX_B300_BEZEL_WEAVE_TILE_M = .016;

let bezelWeave: THREE.Texture | undefined;

/** An original fine weave with dark gaps. The ordinary color map also exports to glTF. */
function bezelWeaveMap() {
  if (bezelWeave) return bezelWeave;
  const size = 128, cell = 16;
  const pixels = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const row = Math.floor(y / cell);
    const u = (x + (row % 2) * cell / 2) % cell / cell - .5;
    const v = y % cell / cell - .5;
    const weave = 1 - THREE.MathUtils.smoothstep(Math.hypot(u * .92, v * 1.08), .24, .49);
    const variation = ((Math.imul(x + 1, 8191) ^ Math.imul(y + 1, 131071)) & 31) - 15;
    const value = Math.round(143 + 101 * weave + variation * .68);
    pixels.set([value, value, value, 255], (y * size + x) * 4);
  }
  if (typeof document === 'undefined') {
    bezelWeave = new THREE.DataTexture(pixels, size, size);
  } else {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(pixels), size, size), 0, 0);
    bezelWeave = new THREE.CanvasTexture(canvas);
  }
  bezelWeave.name = 'aidc-dgx-b300-bezel-weave';
  bezelWeave.colorSpace = THREE.SRGBColorSpace;
  bezelWeave.wrapS = bezelWeave.wrapT = THREE.RepeatWrapping;
  bezelWeave.minFilter = THREE.LinearMipmapLinearFilter;
  bezelWeave.magFilter = THREE.LinearFilter;
  bezelWeave.generateMipmaps = true;
  bezelWeave.anisotropy = 8;
  bezelWeave.needsUpdate = true;
  return bezelWeave;
}

export function dgxB300BezelMaterial() {
  return new THREE.MeshStandardMaterial({
    name: 'aidc-dgx-b300-bronze-screen',
    color: '#d3bb9c',
    map: bezelWeaveMap(),
    roughness: .48,
    metalness: .48,
  });
}

const reflectionMaps = new WeakMap<THREE.Texture, THREE.Texture>();

/** SimReady bakes black and gold parts into the same front and rear color atlases.
 * Supply a material mask so metal highlights follow the existing gold surfaces. */
export function finishGb300ReferenceMetal(material: THREE.MeshStandardMaterial) {
  const map = material.map;
  if (!map || !/^SimReady surface [12]$/.test(material.name) || typeof document === 'undefined') return;
  let orm = reflectionMaps.get(map);
  if (!orm) {
    const source = map.image as (CanvasImageSource & {width: number; height: number}) | undefined;
    if (!source?.width || !source.height) return;
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 1024 / Math.max(source.width, source.height));
    canvas.width = Math.max(1, Math.round(source.width * scale));
    canvas.height = Math.max(1, Math.round(source.height * scale));
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
    const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const pixels = image.data;
    for (let i = 0; i < pixels.length; i += 4) {
      const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2];
      const warm = THREE.MathUtils.smoothstep(Math.min(r - g, g - b), 5, 15);
      const lit = THREE.MathUtils.smoothstep(g, 54, 109);
      const gold = warm * lit;
      pixels[i] = 255;
      pixels[i + 1] = Math.round(THREE.MathUtils.lerp(.78, .40, gold) * 255);
      pixels[i + 2] = Math.round(gold * 255);
      pixels[i + 3] = 255;
    }
    ctx.putImageData(image, 0, 0);
    orm = new THREE.CanvasTexture(canvas);
    orm.name = 'aidc-gb300-champagne-metal';
    orm.flipY = map.flipY;
    orm.anisotropy = 8;
    reflectionMaps.set(map, orm);
  }
  material.roughness = 1;
  material.metalness = .70;
  material.roughnessMap = orm;
  material.metalnessMap = orm;
}
