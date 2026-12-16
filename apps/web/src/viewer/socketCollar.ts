import * as THREE from 'three';

/** Folded EMI shield. All four contours are open at the cable axis. Local front is -Z. */
export function socketCollar(width: number, height: number) {
  const vertices: number[] = [], uv: number[] = [];
  // The outer lip must fit the tight horizontal pitch of the 72-cage OSFP bank.
  const contour = (offset: number, z: number, cut: number) => {
    const x = width / 2 + offset, y = height / 2 + offset;
    return [[-x+cut,-y], [x-cut,-y], [x,-y+cut], [x,y-cut],
      [x-cut,y], [-x+cut,y], [-x,y-cut], [-x,-y+cut]].map(([a,b]) => [a,b,z]);
  };
  const rings = [contour(.00034, 0, .001), contour(.00034, -.0036, .001),
    contour(0, -.0042, .0009), contour(-.00085, -.0042, .0007), contour(-.0012, 0, .0004)];
  for (let i=1; i<rings.length; i++) for (let k=0; k<8; k++) {
    const n=(k+1)%8, a=rings[i-1], b=rings[i];
    for (const p of [a[k],b[k],b[n], a[k],b[n],a[n]]) {
      vertices.push(...p);
      uv.push(p[0]/width+.5, p[1]/height+.5);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}
