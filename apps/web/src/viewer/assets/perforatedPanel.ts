import * as THREE from 'three';

/** A real perforated metal sheet, including hole sidewalls, facing +Z.
 * No discard shader: holes remain open after glTF export / ray tracing in other engines.
 * Pitch is increased when necessary to respect the explicit per-panel triangle budget.
 */
export function perforatedPanel(width: number, height: number, pitch = .006, maxHoles = 600) {
  const requested = Math.max(1, Math.ceil(width / pitch) * Math.ceil(height / pitch));
  const effectivePitch = pitch * Math.max(1, Math.sqrt(requested / maxHoles));
  const columns = Math.max(1, Math.floor(width / effectivePitch));
  const rows = Math.max(1, Math.floor(height / effectivePitch));
  const dx = width / columns, dy = height / rows, radius = Math.min(dx, dy) * .35;
  const positions: number[] = [], uvs: number[] = [];
  const vertex = (x: number, y: number, z: number) => { positions.push(x, y, z); uvs.push(x / width + .5, y / height + .5); };
  const quad = (a: number[], b: number[], c: number[], d: number[]) => {
    for (const v of [a, b, c, a, c, d]) vertex(v[0], v[1], v[2]);
  };
  for (let row = 0; row < rows; row++) for (let col = 0; col < columns; col++) {
    const cx = -width / 2 + (col + .5) * dx, cy = -height / 2 + (row + .5) * dy;
    for (let segment = 0; segment < 8; segment++) {
      const a = segment * Math.PI / 4, b = (segment + 1) * Math.PI / 4;
      const inner = (angle: number, z: number) => [cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius, z];
      const outer = (angle: number, z: number) => {
        const c = Math.cos(angle), s = Math.sin(angle), scale = Math.max(Math.abs(c), Math.abs(s));
        return [cx + c / scale * dx / 2, cy + s / scale * dy / 2, z];
      };
      quad(outer(a, 0), outer(b, 0), inner(b, 0), inner(a, 0));
      quad(outer(b, -.001), outer(a, -.001), inner(a, -.001), inner(b, -.001));
      quad(inner(a, 0), inner(b, 0), inner(b, -.001), inner(a, -.001));
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.computeVertexNormals();
  g.userData = { kind: 'perforated-metal', holes: columns * rows, pitchM: Math.min(dx, dy), units: 'm' };
  return g;
}
