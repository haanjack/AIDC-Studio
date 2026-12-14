import {afterEach, describe, expect, it, vi} from 'vitest';
import * as THREE from 'three';
import {LINK_WAIT_LIMIT_MS, SLOW_GPU_MS, createProgramGate, linkBefore, linkFirst, programGate, programLinks} from '../../web/src/viewer/programGate.ts';

// A context with the behaviour the gate relies on, and none of the rendering. A program is an object; the fake "three.js"
// below links one per program key it has not drawn yet, the key made of what the real one's is made of: the material and its
// state, the geometry's attributes, the object's kind, the lights, the environment, the renderer settings. As the real one, it
// keeps a material's last program and releases the rest, so coming back to an earlier state links again.
function fakeGl(options: {parallel?: boolean} = {}) {
  const gl = {
    parallel: options.parallel ?? true,
    links: [] as {key: string}[],
    finished: new Set<unknown>(),
    syncs: [] as {signalled: boolean}[], released: new Set<unknown>(), polls: 0, flushes: 0, lost: false,
    SYNC_GPU_COMMANDS_COMPLETE: 0x9117, ALREADY_SIGNALED: 0x911a, TIMEOUT_EXPIRED: 0x911b, CONDITION_SATISFIED: 0x911c, WAIT_FAILED: 0x911d,
    linkProgram(program: {key: string}) { gl.links.push(program); },
    getExtension(name: string) { return name === 'KHR_parallel_shader_compile' && gl.parallel ? {COMPLETION_STATUS_KHR: 0x91b1} : null; },
    getProgramParameter(program: unknown, name: number) {
      if (name !== 0x91b1) throw new Error('a query that would wait for the link');
      return gl.finished.has(program);
    },
    fenceSync() { const sync = {signalled: false}; gl.syncs.push(sync); return sync; },
    clientWaitSync(sync: object) {
      if (gl.released.has(sync)) throw new Error('a fence that was released was polled');
      gl.polls++;
      return (sync as {signalled: boolean}).signalled ? gl.CONDITION_SATISFIED : gl.TIMEOUT_EXPIRED;
    },
    deleteSync(sync: unknown) { gl.released.add(sync); },
    flush() { gl.flushes++; },
    isContextLost() { return gl.lost; },
  };
  return gl;
}
type FakeGl = ReturnType<typeof fakeGl>;

// three.js keeps render() and compile() on the renderer's prototype; the gate must put its stand-in back the way it found it.
/** What three.js knows of a program: asked for its uniforms once, by whoever draws with it first. */
function fakeProgram() {
  return {getUniforms: vi.fn(() => 'uniforms'), getAttributes: vi.fn(() => 'attributes')};
}
type FakeProgram = ReturnType<typeof fakeProgram>;

class FakeRenderer {
  debug = {checkShaderErrors: true};
  toneMapping: THREE.ToneMapping = THREE.NoToneMapping;
  outputColorSpace: THREE.ColorSpace = THREE.SRGBColorSpace;
  shadowMap = {enabled: true};
  localClippingEnabled = false;
  clippingPlanes: THREE.Plane[] = [];
  target: unknown = null;
  /** three.js's canvas: its drawing buffer is what a resize reallocates. */
  domElement = { width: 300, height: 150, style: {} as Record<string, string> };
  pixelRatio = 1;
  width = 300;
  height = 150;
  resizes: [number, number][] = [];
  contextLosses = 0;
  compiled: THREE.Object3D[] = [];
  /** Every compile(): the scene, the camera, and the scene it is compiled against. */
  compiledWith: [THREE.Object3D, unknown, THREE.Scene | null | undefined][] = [];
  compiledAt: unknown[] = [];          // the render target bound at the time
  drew: unknown[][] = [];
  /** three.js's: reset by the view when a frame begins; the programs live until nothing uses them. */
  info = {reset() { this.resets++; }, resets: 0, programs: [] as FakeProgram[]};
  constructor(public gl: FakeGl) {}
  getContext() { return this.gl; }
  getRenderTarget() { return this.target; }
  getPixelRatio() { return this.pixelRatio; }
  setSize(width: number, height: number, updateStyle?: boolean) {
    this.resizes.push([width, height]);
    this.width = width; this.height = height;
    this.domElement.width = Math.floor(width * this.pixelRatio); this.domElement.height = Math.floor(height * this.pixelRatio);
    if (updateStyle !== false) { this.domElement.style.width = width + 'px'; this.domElement.style.height = height + 'px'; }
  }
  setPixelRatio(ratio: number) { this.pixelRatio = ratio; this.setSize(this.width, this.height, false); }
  forceContextLoss() { this.contextLosses++; }
  setRenderTarget(target: unknown) { this.target = target; }
  compile(scene: THREE.Object3D, camera?: unknown, target?: THREE.Scene | null) {
    this.compiled.push(scene);
    this.compiledWith.push([scene, camera, target]);
    this.compiledAt.push(this.target);
    if (target === undefined || target === null) linkScenePrograms(this, scene);
    return new Set<THREE.Material>();
  }
  render(scene: THREE.Object3D, camera: unknown) { this.drew.push([scene, camera]); }
}

const passPrograms = new Set<string>();
/** The program a material's object was last linked with. */
const current = new Map<string, string>();
function programKeys(renderer: FakeRenderer, scene: THREE.Scene, object: THREE.Object3D, material: THREE.Material): [own: string, program: string] {
  const geometry = (object as THREE.Mesh).geometry as THREE.BufferGeometry;
  const state = material as THREE.MeshStandardMaterial & THREE.ShaderMaterial;
  const own = [material.uuid, material.version, state.defines ? JSON.stringify(state.defines) : '', state.map?.uuid ?? '',
    `${!!geometry.attributes.tangent}/${!!geometry.attributes.color}/${!!geometry.attributes.uv1}`,
    (object as THREE.InstancedMesh).isInstancedMesh ? 'instanced' : (object as THREE.Mesh).isMesh ? 'mesh' : object.type].join('|');
  let lights = 0;
  scene.traverseVisible(child => { if ((child as THREE.Light).isLight) lights++; });
  return [own, [own, `env=${scene.environment?.uuid ?? ''}`, `lights=${lights}`, `shadows=${renderer.shadowMap.enabled}`, `tm=${renderer.toneMapping}`, `cs=${renderer.outputColorSpace}`].join('|')];
}
function linkScenePrograms(renderer: FakeRenderer, scene: THREE.Object3D) {
  scene.traverse(object => {
    const mesh = object as THREE.Mesh;
    if (!mesh.material) return;
    for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      const [own, key] = programKeys(renderer, scene as THREE.Scene, object, material);
      if (current.get(own) !== key) { current.set(own, key); renderer.gl.linkProgram({key}); }
    }
  });
}
let composers = 0;
/** An effect composer as far as the gate can tell: each pass has a program of its own and calls render(). */
function makeComposer(renderer: FakeRenderer, scene: THREE.Scene, camera: THREE.Camera) {
  const id = ++composers, inner = new THREE.WebGLRenderTarget(4, 4);
  return {id, render() {
    for (let pass = 0; pass < 2; pass++) {
      const key = `pass ${pass} of composer ${id}`;
      if (!passPrograms.has(key)) { passPrograms.add(key); renderer.gl.linkProgram({key}); }
      renderer.setRenderTarget(pass === 1 ? null : inner);
      renderer.render(scene, camera);
    }
  }};
}
function rig(options: {parallel?: boolean} = {}) {
  passPrograms.clear();
  current.clear();
  composers = 0;
  const gl = fakeGl(options);
  const renderer = new FakeRenderer(gl);
  const link = gl.linkProgram;
  gl.linkProgram = (program: {key: string}) => { link(program); renderer.info.programs.push(fakeProgram()); };
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  const composer = makeComposer(renderer, scene, camera);
  return {gl, renderer, scene, camera, composer, gate: createProgramGate(renderer as unknown as THREE.WebGLRenderer)};
}
const mesh = () => new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
const linkAll = (gl: FakeGl) => { for (const program of gl.links) gl.finished.add(program); };
/** Two passes call render() each, so one survey of the composer is two compile() calls. */
const surveys = (r: FakeRenderer) => r.compiled.length / 2;

afterEach(() => { vi.restoreAllMocks(); });

describe('linkFirst: a run that links what a draw would use and draws nothing', () => {
  it('turns every render() of the run into compile(), then leaves the renderer as it found it', () => {
    const {renderer, scene, camera} = rig();
    const own = Object.hasOwn(renderer, 'render');
    const before = renderer.debug.checkShaderErrors;
    const target = new THREE.WebGLRenderTarget(2, 2);
    renderer.setRenderTarget(target);
    const answer = linkFirst(renderer as unknown as THREE.WebGLRenderer, () => {
      // while linking, three.js must not ask whether each shader has compiled: that answer waits for the compile
      expect(renderer.debug.checkShaderErrors).toBe(false);
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
      return 42;
    });
    expect(answer).toBe(42);
    expect(renderer.compiled).toEqual([scene]);
    expect(renderer.drew).toEqual([]);
    expect(Object.hasOwn(renderer, 'render')).toBe(own);
    expect(renderer.debug.checkShaderErrors).toBe(before);
    expect(renderer.getRenderTarget()).toBe(target);
  });

  it('leaves the renderer as it found it when the run throws', () => {
    const {renderer} = rig();
    expect(() => linkFirst(renderer as unknown as THREE.WebGLRenderer, () => { throw new Error('a pass failed'); })).toThrow('a pass failed');
    expect(Object.hasOwn(renderer, 'render')).toBe(false);
    expect(renderer.debug.checkShaderErrors).toBe(true);
  });
});

describe('linkBefore: a filter drawn once, outside the frames', () => {
  it('its programs are linked, drawing nothing; the real filter runs once they are, before the first frame', () => {
    const {gl, renderer, scene, camera, composer, gate} = rig();
    const order: string[] = [];
    scene.add(mesh());
    linkBefore(renderer as unknown as THREE.WebGLRenderer, () => { renderer.gl.linkProgram({key: 'environment filter'}); renderer.render(scene, camera); }, () => order.push('the real filter'));
    expect(renderer.drew).toEqual([]);                    // the first run drew nothing
    expect(gl.links.map(program => program.key)).toEqual(['environment filter', expect.stringMatching(/^[0-9a-f-]{36}\|/)]);
    expect(order).toEqual([]);
    // the gate asks for these links as it does for its own: no frame, and not the real filter, until they are done
    expect(gate.ready(composer, scene, camera)).toBe(false);
    expect(order).toEqual([]);
    linkAll(gl);
    expect(gate.ready(composer, scene, camera)).toBe(false);   // the frame's own programs (the passes') are linked next
    expect(order).toEqual(['the real filter']);               // and the filter ran before any frame
    linkAll(gl);
    expect(gate.ready(composer, scene, camera)).toBe(true);
  });

  it('with nothing new to link the real filter runs at once', () => {
    const {gl, renderer, scene, camera, composer, gate} = rig();
    const order: string[] = [];
    scene.add(mesh());
    linkBefore(renderer as unknown as THREE.WebGLRenderer, () => { renderer.render(scene, camera); }, () => order.push('the real filter'));
    linkAll(gl);
    gate.ready(composer, scene, camera);                   // the passes' programs are linked too
    linkAll(gl);
    expect(gate.ready(composer, scene, camera)).toBe(true);
    expect(order).toEqual(['the real filter']);
    const made = gl.links.length;
    linkBefore(renderer as unknown as THREE.WebGLRenderer, () => { renderer.render(scene, camera); }, () => order.push('again'));
    expect(gl.links.length).toBe(made);
    expect(order).toEqual(['the real filter', 'again']);
  });
});

describe('the program gate', () => {
  it("a scene first drawn: its programs and the passes' are linked without a draw, the frame is held until they are, then it may be drawn", () => {
    const {gl, renderer, scene, camera, composer, gate} = rig();
    scene.add(mesh());
    expect(gate.ready(composer, scene, camera)).toBe(false);
    expect(renderer.drew).toEqual([]);                // nothing was drawn while the programs were being linked
    // the passes' programs and the scene's, each once
    expect(gl.links.map(program => program.key)).toEqual(['pass 0 of composer 1', expect.stringMatching(/^[0-9a-f-]{36}\|/), 'pass 1 of composer 1']);
    expect(gl.syncs).toHaveLength(0);                  // the parallel extension answers; no fence is needed
    expect(gate.ready(composer, scene, camera)).toBe(false);
    linkAll(gl);
    expect(gate.ready(composer, scene, camera)).toBe(true);
    expect(renderer.drew).toEqual([]);                 // the gate draws nothing itself
    composer.render();
    expect(renderer.drew).toHaveLength(2);
  });

  it('frames that change nothing do not survey for links again', () => {
    const {gl, renderer, scene, camera, composer, gate} = rig();
    scene.add(mesh());
    gate.ready(composer, scene, camera);
    linkAll(gl);
    gate.ready(composer, scene, camera);
    const done = [surveys(renderer), gl.links.length];
    for (let frame = 0; frame < 50; frame++) expect(gate.ready(composer, scene, camera)).toBe(true);
    expect([surveys(renderer), gl.links.length]).toEqual(done);
  });

  it('a material drawn before, put on another object on hover: nothing to link, nothing surveyed', () => {
    const {gl, renderer, scene, camera, composer, gate} = rig();
    const object = mesh(), highlight = new THREE.MeshStandardMaterial({emissive: '#ff0'});
    const model = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial(), 2);
    scene.add(object, new THREE.Mesh(new THREE.BoxGeometry(), highlight), model);
    gate.ready(composer, scene, camera);
    linkAll(gl);
    gate.ready(composer, scene, camera);
    const done = surveys(renderer);
    // the pointer enters: the same attributes, another material that was linked before
    object.material = highlight;
    expect(gate.ready(composer, scene, camera)).toBe(true);
    expect(surveys(renderer)).toBe(done);
    // another kind of object takes it: instancing is in the program
    model.material = highlight;
    expect(gate.ready(composer, scene, camera)).toBe(false);
  });

  it('a geometry with other attributes (a tangent, a colour, a second uv set) is another program', () => {
    const {gl, renderer, scene, camera, composer, gate} = rig();
    const material = new THREE.MeshStandardMaterial();
    const geometry = new THREE.BoxGeometry();
    geometry.setAttribute('tangent', new THREE.BufferAttribute(new Float32Array(24 * 4), 4));
    scene.add(new THREE.Mesh(geometry, material));
    gate.ready(composer, scene, camera);
    linkAll(gl);
    gate.ready(composer, scene, camera);
    const done = surveys(renderer);
    geometry.deleteAttribute('tangent');
    expect(gate.ready(composer, scene, camera)).toBe(false);
    expect(surveys(renderer)).toBe(done + 1);
  });

  it('an object never drawn before is linked first, though it is not visible yet', () => {
    const {gl, scene, camera, composer, gate} = rig();
    scene.add(mesh());
    gate.ready(composer, scene, camera);
    linkAll(gl);
    gate.ready(composer, scene, camera);
    const later = mesh();
    later.visible = false;
    scene.add(later);
    expect(gate.ready(composer, scene, camera)).toBe(false);
  });

  it('an object taken out of the scene links nothing and holds no frame', () => {
    const {gl, renderer, scene, camera, composer, gate} = rig();
    const gone = mesh();
    scene.add(mesh(), gone);
    gate.ready(composer, scene, camera);
    linkAll(gl);
    gate.ready(composer, scene, camera);
    scene.remove(gone);
    const done = surveys(renderer);
    expect(gate.ready(composer, scene, camera)).toBe(true);
    expect(surveys(renderer)).toBe(done);
  });

  it('a material changed (its version), its defines changed, a map added: linked first', () => {
    const {gl, scene, camera, composer, gate} = rig();
    const object = mesh();
    const shader = new THREE.ShaderMaterial({defines: {SLICES: 4}, vertexShader: 'void main(){}', fragmentShader: 'void main(){}'});
    scene.add(object, new THREE.Mesh(new THREE.BoxGeometry(), shader));
    const settle = () => { gate.ready(composer, scene, camera); linkAll(gl); expect(gate.ready(composer, scene, camera)).toBe(true); };
    settle();
    (object.material as THREE.MeshStandardMaterial).needsUpdate = true;
    expect(gate.ready(composer, scene, camera)).toBe(false);
    settle();
    shader.defines.SLICES = 8;
    expect(gate.ready(composer, scene, camera)).toBe(false);
    settle();
    (object.material as THREE.MeshStandardMaterial).map = new THREE.Texture();
    expect(gate.ready(composer, scene, camera)).toBe(false);
  });

  it('a light added, the environment set or removed, the renderer settings changed: every program is linked first again', () => {
    const {gl, renderer, scene, camera, composer, gate} = rig();
    scene.add(mesh(), new THREE.DirectionalLight());
    const settle = () => { gate.ready(composer, scene, camera); linkAll(gl); expect(gate.ready(composer, scene, camera)).toBe(true); };
    settle();
    scene.add(new THREE.AmbientLight());
    expect(gate.ready(composer, scene, camera)).toBe(false);
    settle();
    scene.environment = new THREE.Texture();
    expect(gate.ready(composer, scene, camera)).toBe(false);
    settle();
    scene.environment = null;
    expect(gate.ready(composer, scene, camera)).toBe(false);
    settle();
    renderer.shadowMap.enabled = false;
    expect(gate.ready(composer, scene, camera)).toBe(false);
    settle();
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    expect(gate.ready(composer, scene, camera)).toBe(false);
    settle();
    renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    expect(gate.ready(composer, scene, camera)).toBe(false);
  });

  it('a light switched off counts as a change; one switched off before the scene was ever drawn does not', () => {
    const {gl, renderer, scene, camera, composer, gate} = rig();
    const sun = new THREE.DirectionalLight();
    scene.add(mesh(), sun);
    gate.ready(composer, scene, camera);
    linkAll(gl);
    gate.ready(composer, scene, camera);
    const done = surveys(renderer);
    const off = new THREE.PointLight();
    off.visible = false;
    scene.add(off);
    expect(gate.ready(composer, scene, camera)).toBe(true);
    expect(surveys(renderer)).toBe(done);
    sun.visible = false;
    expect(gate.ready(composer, scene, camera)).toBe(false);
  });

  it('a material linked before, back after everything else changed: linked again for the state it comes back to', () => {
    const {gl, renderer, scene, camera, composer, gate} = rig();
    const back = mesh();
    scene.add(mesh(), back);
    gate.ready(composer, scene, camera);
    linkAll(gl);
    gate.ready(composer, scene, camera);
    // it leaves, and the scene changes without it
    scene.remove(back);
    scene.add(new THREE.PointLight());
    gate.ready(composer, scene, camera);
    linkAll(gl);
    gate.ready(composer, scene, camera);
    const done = surveys(renderer);
    // it comes back to a scene it was never linked in
    scene.add(back);
    expect(gate.ready(composer, scene, camera)).toBe(false);
    expect(surveys(renderer)).toBe(done + 1);
  });

  it('a new composer has other passes, with programs of their own: linked first', () => {
    const {gl, renderer, scene, camera, composer, gate} = rig();
    scene.add(mesh());
    gate.ready(composer, scene, camera);
    linkAll(gl);
    expect(gate.ready(composer, scene, camera)).toBe(true);
    const next = makeComposer(renderer, scene, camera);
    expect(gate.ready(next, scene, camera)).toBe(false);
    expect(gl.links.slice(-2).map(program => program.key)).toEqual(['pass 0 of composer 2', 'pass 1 of composer 2']);
    linkAll(gl);
    expect(gate.ready(next, scene, camera)).toBe(true);
  });

  it('without the parallel extension the links are followed by a fence, polled without waiting', () => {
    const {gl, scene, camera, composer, gate} = rig({parallel: false});
    scene.add(mesh());
    expect(gate.ready(composer, scene, camera)).toBe(false);
    expect(gl.flushes).toBe(1);                        // the links are sent at once, not with the next frame
    expect(gate.ready(composer, scene, camera)).toBe(false);
    const [fence] = gl.syncs;
    expect(gl.polls).toBe(1);                          // a fence after them, asked of without waiting
    expect(gate.ready(composer, scene, camera)).toBe(false);
    expect(gl.polls).toBe(2);
    fence.signalled = true;
    expect(gate.ready(composer, scene, camera)).toBe(true);
    expect(gl.released.has(fence)).toBe(true);         // released
    expect(gate.ready(composer, scene, camera)).toBe(true);
    expect(gl.polls).toBe(3);                          // asked once more (that one saw the fence), then nothing left to poll
  });

  it('a context that was lost, or a link that never reports, does not hold the view for good', () => {
    const lost = rig();
    lost.scene.add(mesh());
    lost.gate.ready(lost.composer, lost.scene, lost.camera);
    lost.gl.lost = true;
    expect(lost.gate.ready(lost.composer, lost.scene, lost.camera)).toBe(true);

    const stuck = rig();
    stuck.scene.add(mesh());
    const now = vi.spyOn(performance, 'now');
    let time = 1000;
    now.mockImplementation(() => time);
    try {
      stuck.gate.ready(stuck.composer, stuck.scene, stuck.camera);
      time += LINK_WAIT_LIMIT_MS - 1;
      expect(stuck.gate.ready(stuck.composer, stuck.scene, stuck.camera)).toBe(false);
      time += 2;
      expect(stuck.gate.ready(stuck.composer, stuck.scene, stuck.camera)).toBe(true);
    } finally { now.mockRestore(); }
  });

  it('the scene changing while links are made is seen once they are done', () => {
    const {gl, scene, camera, composer, gate} = rig();
    scene.add(mesh());
    gate.ready(composer, scene, camera);
    scene.add(mesh(), new THREE.PointLight());
    linkAll(gl);
    // the object and the light arrived during the wait: their programs are not among those that were linked
    expect(gate.ready(composer, scene, camera)).toBe(false);
    linkAll(gl);
    expect(gate.ready(composer, scene, camera)).toBe(true);
  });

  it('a view drawn without a composer (plain rendering) links the scene through compile()', () => {
    const {gl, renderer, scene, camera, gate} = rig();
    scene.add(mesh());
    expect(gate.ready(null, scene, camera)).toBe(false);
    expect(renderer.compiled).toEqual([scene]);
    expect(renderer.drew).toEqual([]);
    linkAll(gl);
    expect(gate.ready(null, scene, camera)).toBe(true);
  });

  it('reset() makes the gate survey everything again', () => {
    const {gl, renderer, scene, camera, composer, gate} = rig();
    scene.add(mesh());
    gate.ready(composer, scene, camera);
    linkAll(gl);
    gate.ready(composer, scene, camera);
    const done = surveys(renderer);
    gate.reset();
    expect(gate.ready(composer, scene, camera)).toBe(true);
    expect(surveys(renderer)).toBe(done + 1);
  });

  it('reset() drops a wait for links: nothing is owed to it any more', () => {
    const {renderer, scene, camera, composer, gate} = rig();
    scene.add(mesh());
    gate.ready(composer, scene, camera);
    expect(programLinks(renderer as unknown as THREE.WebGLRenderer).waiting).toBe(true);
    gate.reset();
    expect(programLinks(renderer as unknown as THREE.WebGLRenderer).waiting).toBe(false);
    const order: string[] = [];
    gate.whenLinked(() => order.push('at once'));
    expect(order).toEqual(['at once']);
  });

  it('an action owed for when the links are done runs before the first frame that may be drawn', () => {
    const {gl, scene, camera, composer, gate} = rig();
    const order: string[] = [];
    scene.add(mesh());
    expect(gate.ready(composer, scene, camera)).toBe(false);
    gate.whenLinked(() => order.push('environment filter'));
    gate.ready(composer, scene, camera);
    expect(order).toEqual([]);                         // still linking
    linkAll(gl);
    expect(gate.ready(composer, scene, camera)).toBe(true);
    expect(order).toEqual(['environment filter']);
    composer.render();
    order.push('first frame');
    expect(order).toEqual(['environment filter', 'first frame']);
    // nothing owed any more: a later wait runs nothing
    scene.add(new THREE.PointLight());
    gate.ready(composer, scene, camera);
    linkAll(gl);
    gate.ready(composer, scene, camera);
    expect(order).toEqual(['environment filter', 'first frame']);
  });

  it('held says why a frame was held — the links, or the GPU — and nothing once a frame is let through', () => {
    const {gl, scene, camera, composer, gate} = rig();
    scene.add(mesh());
    expect(gate.ready(composer, scene, camera)).toBe(false);
    expect(gate.held).toBe('links');               // the links were started by this frame
    expect(gate.ready(composer, scene, camera)).toBe(false);
    expect(gate.held).toBe('links');               // and are still being made
    linkAll(gl);
    expect(gate.ready(composer, scene, camera)).toBe(true);
    expect(gate.held).toBe(null);
    composer.render();
    gate.submitted();
    expect(gate.ready(composer, scene, camera)).toBe(false);
    expect(gate.held).toBe('gpu');
  });

  it('an action owed when nothing is being linked runs at once', () => {
    const {gl, scene, camera, composer, gate} = rig();
    scene.add(mesh());
    gate.ready(composer, scene, camera);
    linkAll(gl);
    gate.ready(composer, scene, camera);
    const order: string[] = [];
    gate.whenLinked(() => order.push('at once'));
    expect(order).toEqual(['at once']);
  });
});

describe('the frame the gate lets through', () => {
  it('each program is asked for its uniforms before the frame, not in it: in the frame the answer waits for the frame\'s own earlier draws', () => {
    const {gl, renderer, scene, camera, composer, gate} = rig();
    scene.add(mesh());
    gate.ready(composer, scene, camera);
    // the GPU is still linking: nothing may be asked of the programs
    gate.ready(composer, scene, camera);
    expect(renderer.info.programs).toHaveLength(gl.links.length);
    expect(renderer.info.programs.every(program => program.getUniforms.mock.calls.length === 0 && program.getAttributes.mock.calls.length === 0)).toBe(true);
    linkAll(gl);
    expect(gate.ready(composer, scene, camera)).toBe(true);
    expect(renderer.info.programs.map(program => [program.getUniforms.mock.calls.length, program.getAttributes.mock.calls.length])).toEqual(gl.links.map(() => [1, 1]));
    for (let frame = 0; frame < 5; frame++) gate.ready(composer, scene, camera);
    // asked once: three.js keeps the answer
    expect(renderer.info.programs.every(program => program.getUniforms.mock.calls.length === 1)).toBe(true);
  });

  it('the statistics start with the frame that is drawn, and framesDrawn counts the frames drawn', () => {
    const {gl, renderer, scene, camera, composer, gate} = rig();
    scene.add(mesh());
    expect(gate.ready(composer, scene, camera)).toBe(false);
    expect(gate.framesDrawn).toBe(0);
    expect(renderer.info.resets).toBe(0);                // no frame was begun
    linkAll(gl);
    expect(gate.ready(composer, scene, camera)).toBe(true);
    expect(renderer.info.resets).toBe(1);
    composer.render();
    gate.submitted();
    expect(gate.framesDrawn).toBe(1);
    gl.syncs.at(-1)!.signalled = true;                // the GPU is done with that frame
    expect(gate.ready(composer, scene, camera)).toBe(true);
    expect(renderer.info.resets).toBe(2);
    gate.submitted();
    expect(gate.framesDrawn).toBe(2);
  });
});

describe('what reaches the GPU from outside the frames', () => {
  const buffer = (r: FakeRenderer) => [r.domElement.width, r.domElement.height];
  /** A view with nothing left to link, so that only the GPU's room decides a frame. */
  const settled = () => { const r = rig(); r.gate.ready(null, r.scene, r.camera); return r; };

  it('a resize that reallocates the drawing buffer waits for the GPU to have room; the last one asked for is made', () => {
    const {gl, renderer, scene, camera, gate} = settled();
    gate.submitted();                              // the GPU has a frame
    renderer.setSize(800, 600);
    renderer.setSize(1000, 700);
    expect(buffer(renderer)).toEqual([300, 150]);  // not yet
    expect(renderer.resizes).toEqual([]);
    // its style is set at once: the canvas takes the place it is given while the drawing buffer waits
    expect([renderer.domElement.style.width, renderer.domElement.style.height]).toEqual(['1000px', '700px']);
    expect(gate.ready(null, scene, camera)).toBe(false);
    expect(buffer(renderer)).toEqual([300, 150]);
    gl.syncs[0].signalled = true;
    expect(gate.ready(null, scene, camera)).toBe(true);
    expect(buffer(renderer)).toEqual([1000, 700]);
    expect(renderer.resizes).toEqual([[1000, 700]]);
  });

  it('with a fast GPU and one frame still with it, a resize waits for that frame: the GPU may be busy with it for long', () => {
    const {gl, renderer, scene, camera, gate} = settled();
    const now = vi.spyOn(performance, 'now');
    let at = 0;
    now.mockImplementation(() => at);
    try {
      gate.submitted();
      at += 10; gl.syncs[0].signalled = true;
      expect(gate.ready(null, scene, camera)).toBe(true);
      gate.submitted();                              // a frame with this quick GPU
      renderer.setSize(1000, 700);
      expect(gate.ready(null, scene, camera)).toBe(false);   // has room for a frame, not for a resize
      expect(buffer(renderer)).toEqual([300, 150]);
      gl.syncs[1].signalled = true;
      expect(gate.ready(null, scene, camera)).toBe(true);
      expect(buffer(renderer)).toEqual([1000, 700]);
    } finally { now.mockRestore(); }
  });

  it('a resize to the size the buffer already has is made as it comes', () => {
    const {renderer, scene, camera, gate} = settled();
    renderer.setSize(300, 150);
    expect(renderer.resizes).toEqual([[300, 150]]);
    expect(buffer(renderer)).toEqual([300, 150]);
    expect(gate.ready(null, scene, camera)).toBe(true);
  });

  it('a new pixel ratio is a resize too: it waits, keeps the size that was waiting, and is made with the ratio', () => {
    const {gl, renderer, scene, camera, gate} = settled();
    gate.submitted();
    renderer.setSize(1000, 700);
    renderer.setPixelRatio(2);                      // three.js asks with the size it last applied: older than the one waiting
    expect(buffer(renderer)).toEqual([300, 150]);
    gl.syncs[0].signalled = true;
    expect(gate.ready(null, scene, camera)).toBe(true);
    expect(buffer(renderer)).toEqual([2000, 1400]);
    expect(renderer.resizes).toEqual([[1000, 700]]);
  });

  it('a pixel ratio on its own reallocates the buffer, and waits as much', () => {
    const {gl, renderer, scene, camera, gate} = settled();
    gate.submitted();
    renderer.setPixelRatio(2);
    expect(buffer(renderer)).toEqual([300, 150]);
    gl.syncs[0].signalled = true;
    gate.ready(null, scene, camera);
    expect(buffer(renderer)).toEqual([600, 300]);
  });

  it('losing the context — the view closing — waits for the GPU to be done with its frames', () => {
    vi.useFakeTimers();
    try {
      const {gl, renderer, scene, camera, gate} = settled();
      gate.submitted();
      renderer.forceContextLoss();
      vi.advanceTimersByTime(1000);
      expect(renderer.contextLosses).toBe(0);        // the GPU still has the frame
      gl.syncs[0].signalled = true;
      vi.advanceTimersByTime(200);
      expect(renderer.contextLosses).toBe(1);
      vi.advanceTimersByTime(1000);
      expect(renderer.contextLosses).toBe(1);        // once
    } finally { vi.useRealTimers(); }
  });

  it('losing the context with nothing with the GPU is at once', () => {
    const {renderer, scene, camera} = settled();
    renderer.forceContextLoss();
    expect(renderer.contextLosses).toBe(1);
  });
});

describe('the shadow-map pass', () => {
  const depthMaterials = (stage: THREE.Scene) => stage.children.map(child => (child as THREE.Mesh).material as THREE.MeshDepthMaterial);

  it('a caster is linked with the depth material three.js would draw it with: the other side, its maps, its alpha test', () => {
    const {renderer, scene, camera, composer, gate} = rig();
    const texture = new THREE.Texture();
    const caster = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ map: texture, alphaTest: .5, side: THREE.DoubleSide }));
    caster.castShadow = true;
    const plain = mesh();
    plain.castShadow = true;
    // alpha-to-coverage is a shadow's alpha test of one half (three.js's approximation)
    const covered = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ alphaToCoverage: true }));
    covered.castShadow = true;
    scene.add(caster, plain, covered, new THREE.DirectionalLight());
    expect(gate.ready(composer, scene, camera)).toBe(false);
    const stage = renderer.compiledWith.at(-1)![0] as THREE.Scene;
    // compiled against the real scene — its lights and shadows are in every program — with a render target bound, as in the pass
    expect(renderer.compiledWith.at(-1)!.slice(1)).toEqual([camera, scene]);
    expect(renderer.compiledAt.at(-1)).not.toBe(null);
    expect(renderer.target).toBe(null);                // the renderer's target is left as it was
    const made = depthMaterials(stage);
    expect(made).toHaveLength(3);                        // one per way the casters differ
    expect(made.map(material => [material.side, material.map, material.alphaTest, material.isMeshDepthMaterial])).toEqual([[THREE.DoubleSide, texture, .5, true], [THREE.BackSide, null, 0, true], [THREE.BackSide, null, .5, true]]);
    // again, with nothing new among the casters: no stand-in is added, nothing is compiled again for them
    const compiled = renderer.compiled.length;
    linkAll(renderer.gl);
    gate.ready(composer, scene, camera);
    const before = renderer.compiled.length;
    caster.material = new THREE.MeshStandardMaterial({ alphaMap: texture, alphaTest: .25, side: THREE.FrontSide });
    renderer.compiled.length = 0;
    renderer.compiledWith.length = 0;
    gate.ready(composer, scene, camera);
    // the stage keeps what it linked before: the new caster is the last one
    expect(depthMaterials(renderer.compiledWith.at(-1)![0] as THREE.Scene).slice(-1).map(material => [material.side, material.alphaMap, material.alphaTest])).toEqual([[THREE.BackSide, texture, .25]]);
  });

  it('casters of other kinds — instanced, coloured instances, with morphs — and a depth material of the object\'s own', () => {
    const {renderer, scene, camera, composer, gate} = rig();
    const geometry = new THREE.BoxGeometry();
    const coloured = new THREE.InstancedMesh(geometry, new THREE.MeshStandardMaterial(), 1);
    coloured.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(3), 3);
    const instanced = new THREE.InstancedMesh(geometry, new THREE.MeshStandardMaterial(), 1);
    const own = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial());
    own.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
    const morphGeometry = new THREE.BoxGeometry();
    morphGeometry.morphAttributes.position = [new THREE.BufferAttribute(new Float32Array(72), 3)];
    const morph = new THREE.Mesh(morphGeometry, new THREE.MeshStandardMaterial());
    for (const object of [coloured, instanced, own, morph]) { object.castShadow = true; scene.add(object); }
    const notACaster = mesh();
    scene.add(notACaster);
    gate.ready(composer, scene, camera);
    const stage = renderer.compiledWith.at(-1)![0] as THREE.Scene;
    const standIns = stage.children as THREE.Mesh[];
    expect(standIns.map(object => [!!(object as THREE.InstancedMesh).isInstancedMesh, !!(object as THREE.InstancedMesh).isInstancedMesh && (object as THREE.InstancedMesh).instanceColor !== null, object.geometry])).toEqual([[true, true, geometry], [true, false, geometry], [false, false, geometry], [false, false, morphGeometry]]);
    expect(depthMaterials(stage).map(material => material.depthPacking)).toEqual([THREE.BasicDepthPacking, THREE.BasicDepthPacking, THREE.RGBADepthPacking, THREE.BasicDepthPacking]);
  });

  it('nothing is linked for shadows while they are off', () => {
    const {renderer, scene, camera, composer, gate} = rig();
    const caster = mesh();
    caster.castShadow = true;
    scene.add(caster);
    renderer.shadowMap.enabled = false;
    gate.ready(composer, scene, camera);
    expect(renderer.compiledWith.filter(([, , target]) => target === scene)).toEqual([]);
  });
});

describe('the GPU pacer: frames do not run ahead of the GPU', () => {
  /** A clock the test turns: the pacer measures the GPU by it. */
  function clock() {
    const now = vi.spyOn(performance, 'now');
    let time = 0;
    now.mockImplementation(() => time);
    return { tick: (ms: number) => { time += ms; }, get at() { return time; }, restore: () => now.mockRestore() };
  }
  /** A view with nothing left to link, so that only the GPU's room decides a frame. */
  function settled(options: {parallel?: boolean} = {}) {
    const r = rig(options);
    r.gate.ready(null, r.scene, r.camera);
    return r;
  }

  it('while the GPU is on the last frame nothing more is submitted, until it has shown how long a frame takes it', () => {
    const {gl, renderer, scene, camera, gate} = settled();
    const time = clock();
    try {
      expect(gate.gpuIdle()).toBe(true);
      gate.ready(null, scene, camera);
      gate.submitted();                              // frame 1
      const surveyed = renderer.compiled.length;
      expect(gate.gpuIdle()).toBe(false);
      for (let frame = 0; frame < 10; frame++) expect(gate.ready(null, scene, camera)).toBe(false);
      expect(renderer.compiled.length).toBe(surveyed);   // a frame that is not submitted is not surveyed either
      time.tick(4000);                               // a GPU that takes four seconds for the frame
      gl.syncs[0].signalled = true;
      expect(gate.ready(null, scene, camera)).toBe(true);
    } finally { time.restore(); }
  });

  it('a fast GPU may hold one frame more: the CPU draws while it works, and never further ahead than that', () => {
    const {gl, scene, camera, gate} = settled();
    const time = clock();
    try {
      gate.submitted();                              // frame 1
      time.tick(8); gl.syncs[0].signalled = true;
      expect(gate.ready(null, scene, camera)).toBe(true);
      gate.submitted();                              // frame 2: the GPU has shown a frame to be quick
      expect(gate.ready(null, scene, camera)).toBe(true);    // one frame with the GPU: the next may be submitted
      gate.submitted();                              // frame 3
      expect(gate.ready(null, scene, camera)).toBe(false);   // two with the GPU: not a third
      gl.syncs[1].signalled = true;                  // frame 2 is done
      expect(gate.ready(null, scene, camera)).toBe(true);
      // the fences of frames that are done are let go: at most two are alive
      expect([gl.released.has(gl.syncs[0]), gl.released.has(gl.syncs[1]), gl.released.has(gl.syncs[2])]).toEqual([true, false, false]);
      gate.submitted();                              // frame 4
      expect([gl.released.has(gl.syncs[1]), gl.released.has(gl.syncs[2]), gl.released.has(gl.syncs[3])]).toEqual([true, false, false]);
      // the GPU is done with everything: no fence is kept back (one kept per frame would be a leak of one per frame)
      for (const sync of gl.syncs) sync.signalled = true;
      expect(gate.ready(null, scene, camera)).toBe(true);
      expect(gl.syncs.filter(sync => !gl.released.has(sync))).toEqual([]);
    } finally { time.restore(); }
  });

  it('a frame queued behind another does not count as a slow one: it waited, and the GPU was not slow', () => {
    const {gl, scene, camera, gate} = settled();
    const time = clock();
    try {
      gate.submitted();
      time.tick(10); gl.syncs[0].signalled = true;
      gate.ready(null, scene, camera);
      gate.submitted();                              // frame 2, to an idle GPU: 10 ms so far
      gate.ready(null, scene, camera);
      gate.submitted();                              // frame 3, queued behind 2
      time.tick(400);                                // the two take a while together
      gl.syncs[1].signalled = true;
      gl.syncs[2].signalled = true;
      expect(gate.ready(null, scene, camera)).toBe(true);
      expect(gate.gpuLatency).toBeLessThan(SLOW_GPU_MS);   // the GPU has not shown itself slow
    } finally { time.restore(); }
  });

  it('the line is at 100 ms a frame: 60 is quick, 200 is slow', () => {
    const cases: [number, boolean][] = [[60, true], [200, false]];
    for (const [frameMs, mayQueue] of cases) {
      const {gl, scene, camera, gate} = settled();
      const time = clock();
      try {
        gate.submitted();
        time.tick(frameMs); gl.syncs[0].signalled = true;
        expect(gate.ready(null, scene, camera)).toBe(true);
        gate.submitted();
        expect(gate.ready(null, scene, camera)).toBe(mayQueue);
      } finally { time.restore(); }
    }
  });

  it('a slow GPU gets one frame at a time, each after it has finished the last', () => {
    const {gl, scene, camera, gate} = settled();
    const time = clock();
    try {
      gate.submitted();
      time.tick(SLOW_GPU_MS + 1); gl.syncs[0].signalled = true;
      expect(gate.ready(null, scene, camera)).toBe(true);
      gate.submitted();
      // a frame takes this GPU longer than SLOW_GPU_MS: the next waits for it, however long
      for (const ms of [1, 100, 1000]) { time.tick(ms); expect(gate.ready(null, scene, camera)).toBe(false); }
      gl.syncs[1].signalled = true;
      expect(gate.ready(null, scene, camera)).toBe(true);
    } finally { time.restore(); }
  });

  it('a lost context is no reason to hold a frame; its fences are let go', () => {
    const {gl, scene, camera, gate} = settled();
    const time = clock();
    try {
      gate.submitted();
      expect(gate.gpuIdle()).toBe(false);
      gl.lost = true;
      expect(gate.gpuIdle()).toBe(true);
      expect(gate.ready(null, scene, camera)).toBe(true);
      expect(gl.released.has(gl.syncs[0])).toBe(true);
    } finally { time.restore(); }
  });

  it('reset() forgets what the GPU had shown: the next frame waits for the one after it', () => {
    const {gl, scene, camera, gate} = settled();
    const time = clock();
    try {
      gate.submitted();
      time.tick(8); gl.syncs[0].signalled = true;
      gate.ready(null, scene, camera);
      gate.submitted();
      expect(gate.ready(null, scene, camera)).toBe(true);
      gate.reset();
      gate.submitted();
      expect(gate.ready(null, scene, camera)).toBe(false);
    } finally { time.restore(); }
  });
});

describe('what the links are shared by', () => {
  it('one gate and one link tracker per renderer; the tracker counts every program the context links', () => {
    const {renderer} = rig();
    const r = renderer as unknown as THREE.WebGLRenderer;
    expect(programGate(r)).toBe(programGate(r));
    const links = programLinks(r);
    const before = links.version;
    renderer.getContext().linkProgram({key: 'linked by whoever'});
    expect(links.version).toBe(before + 1);
  });

  it('a link the gate is waiting for is asked of the GPU, never waited for', () => {
    const {gl, scene, camera, composer, gate} = rig();
    scene.add(mesh());
    gate.ready(composer, scene, camera);
    const query = vi.spyOn(gl, 'getProgramParameter');
    gate.ready(composer, scene, camera);
    expect(query.mock.calls.map(call => call[1])).toEqual(gl.links.map(() => 0x91b1));
  });

  it('disposing of the tracker gives the context its linkProgram back', () => {
    const {renderer} = rig();
    const context = renderer.getContext() as FakeGl & {linkProgram: unknown};
    expect(Object.hasOwn(context, 'linkProgram')).toBe(true);
    programLinks(renderer as unknown as THREE.WebGLRenderer).dispose();
    expect(Object.hasOwn(context, 'linkProgram')).toBe(false);
  });
});
