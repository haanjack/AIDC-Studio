import * as THREE from 'three';

/** The viewer draws with WebGL 2 (createViewerRenderer asks for nothing else). */
type GL = WebGL2RenderingContext;

/** How long the view waits for programs to link before it draws anyway, as it did without the gate: a driver that never reports a link done must not leave the view blank. */
export const LINK_WAIT_LIMIT_MS = 10_000;

/**
 * The programs a WebGL context links, and whether the GPU has linked them.
 *
 * three.js makes a program when it first draws with a material and, in the same call, asks the GPU for that program's
 * uniform list and link log. Each answer comes back only once the link is finished, and the main thread waits for it. Measured
 * on a desktop with a discrete GPU, with the shaders new to the machine (nothing in a shader cache yet): 45 programs took
 * 9.2 s at the first opening of the 3D view and 11 more 3.4 s at the first switch of the graphics preset — the page frozen all
 * the while. Linked first and asked for once they are done, the GPU makes them side by side and the page stays free.
 *
 * Completion is asked for, never waited for: program by program with KHR_parallel_shader_compile; without it, by a fence
 * placed after the links, which is signalled once the GPU has processed them.
 */
export class ProgramLinks {
  /** Grows with every program the context links. */
  version = 0;
  private readonly parallel: { COMPLETION_STATUS_KHR: number } | null;
  /** Linked, not yet known to be finished on the GPU. */
  private linked: WebGLProgram[] = [];
  private fence: WebGLSync | null = null;
  /** How many of `linked` were linked before the fence. */
  private beforeFence = 0;
  private since = 0;
  private armed = false;

  constructor(private readonly gl: GL) {
    const link = gl.linkProgram;
    gl.linkProgram = (program: WebGLProgram) => { link.call(gl, program); this.version++; this.linked.push(program); };
    this.parallel = gl.getExtension('KHR_parallel_shader_compile') as { COMPLETION_STATUS_KHR: number } | null;
  }

  /** Whether `done` is being asked about links. */
  get waiting() { return this.armed; }

  /** Starts asking whether the programs linked so far are finished. Says whether there are any. */
  arm(): boolean {
    this.since = performance.now();
    this.armed = this.linked.length > 0;
    // The links are of no use to the GPU until they have been sent; a frame that waits for them sends nothing.
    this.gl.flush();
    return this.armed;
  }

  /** Whether every program linked so far is linked on the GPU too. Asks; never waits. */
  done(): boolean {
    if (!this.armed) return true;
    const gl = this.gl;
    if (gl.isContextLost() || performance.now() - this.since > LINK_WAIT_LIMIT_MS) {
      this.forget();
      return true;
    }
    const parallel = this.parallel;
    if (parallel) {
      this.linked = this.linked.filter((program) => gl.getProgramParameter(program, parallel.COMPLETION_STATUS_KHR) !== true);
    } else {
      if (!this.fence) {
        this.fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        this.beforeFence = this.linked.length;
        if (!this.fence) {       // nothing to ask: draw as before the gate
          this.forget();
          return true;
        }
      }
      const fence = this.fence;
      if (gl.clientWaitSync(fence, 0, 0) !== gl.TIMEOUT_EXPIRED) {
        // Signalled — or of no more use (the context was lost): either way nothing more will be learnt from it.
        this.releaseFence();
        this.linked.splice(0, this.beforeFence);
      }
    }
    if (this.linked.length === 0) this.forget();
    return !this.armed;
  }

  /** Stops asking: what is still linking is left to the next draw, which waits for it as draws did without the gate. */
  forget(): void {
    this.armed = false;
    this.releaseFence();
    this.linked.length = 0;
    this.beforeFence = 0;
  }

  dispose(): void {
    this.forget();
    delete (this.gl as { linkProgram?: unknown }).linkProgram;
  }

  private releaseFence() {
    if (this.fence) this.gl.deleteSync(this.fence);
    this.fence = null;
  }
}

const trackers = new WeakMap<THREE.WebGLRenderer, ProgramLinks>();
/** The link tracker of a renderer's context: one per renderer. */
export function programLinks(renderer: THREE.WebGLRenderer): ProgramLinks {
  let links = trackers.get(renderer);
  if (!links) {
    const gl = renderer.getContext() as GL | null;
    if (!gl) throw new Error('The 3D view has no WebGL context.');
    links = new ProgramLinks(gl);
    trackers.set(renderer, links);
  }
  return links;
}

/**
 * Above this the GPU is slow for the scene. Frames then go to it one at a time, each after it has finished the last.
 *
 * Below it a second frame may be queued while the GPU works, and the CPU draws on: measured on a desktop GPU at the
 * presentation preset, 50–57 ms a frame — the view loses a sixth of its frames if such a GPU is made to wait for its own
 * frame each time. What the one-at-a-time rule is there for is a frame that takes seconds (software rendering: 0.8–5 s),
 * behind which every upload and every question would wait.
 */
export const SLOW_GPU_MS = 100;

/**
 * Keeps the frames from running ahead of the GPU.
 *
 * WebGL calls only queue work; the queue is finite, and every call that needs an answer from the GPU — a program's uniform
 * list the first time it is drawn with, an error query — waits for all the work queued before it. On a GPU that takes seconds
 * per frame (measured: software rendering at the presentation preset, 2–4 s) the page kept queueing frames, and the main
 * thread stood still for 9–20 s at a time in whatever call first needed room or an answer.
 *
 * Each frame drawn ends with a fence. A frame is submitted only when the GPU has room for it: with a fast GPU (a frame of
 * up to `SLOW_GPU_MS`) one frame may still be with it, so that CPU and GPU overlap as they should; with a slow one, or one
 * not known to be fast yet, only once it has finished the last — so nothing is ever queued behind a frame that takes seconds,
 * and an answer from the GPU never waits for more than the frame just drawn.
 */
export class GpuPacer {
  /** Smoothed time the GPU took for a frame it had to itself, in ms; 0 while none is known. */
  latency = 0;
  private current: WebGLSync | null = null;
  private previous: WebGLSync | null = null;
  private submittedAt = 0;
  /** Whether the last frame was submitted to an idle GPU: only then is how long it took the GPU's own doing. */
  private submittedIdle = true;

  constructor(private readonly gl: GL) {}

  /** Whether a frame may be submitted now. */
  hasRoom(): boolean {
    const gl = this.gl;
    if (this.finished(this.current)) {
      // How long the GPU took: told only by a frame it had to itself — one queued behind another waited, and was not slow.
      if (this.current && this.submittedIdle) {
        const took = performance.now() - this.submittedAt;
        this.latency = this.latency ? this.latency * .7 + took * .3 : took;
      }
      this.release();                          // the last frame is done, and so is the one before it
      this.submittedIdle = true;
      return true;
    }
    // The GPU is still on the last frame. It may hold one more only once it has shown that a frame is quick to it.
    this.submittedIdle = false;
    return this.latency > 0 && this.latency <= SLOW_GPU_MS && this.finished(this.previous);
  }

  /** Called after a frame has been submitted. */
  submitted(): void {
    const gl = this.gl;
    if (this.previous) gl.deleteSync(this.previous);
    this.previous = this.current;
    this.current = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    this.submittedAt = performance.now();
  }

  /** Whether the GPU has finished every frame given to it. */
  idle(): boolean {
    return this.finished(this.current);
  }

  forget(): void {
    this.release();
    this.latency = 0;
  }

  /** Signalled, or of no use in telling (none, or the context was lost). */
  private finished(sync: WebGLSync | null): boolean {
    if (!sync) return true;
    return this.gl.isContextLost() || this.gl.clientWaitSync(sync, 0, 0) !== this.gl.TIMEOUT_EXPIRED;
  }

  private release(): void {
    const gl = this.gl;
    if (this.previous) gl.deleteSync(this.previous);
    if (this.current) gl.deleteSync(this.current);
    this.previous = this.current = null;
  }
}

/**
 * Runs `draw` with the renderer linking instead of drawing. Everything `draw` would have drawn with — the scene, each pass's
 * own quad, an environment filter's — gets its program made and linked, none is asked for, and nothing is drawn. The GPU links
 * them side by side while the page goes on; `ProgramLinks.done` tells when they are ready.
 *
 * `renderer.render` is replaced for the run, so whatever calls it — an effect composer's passes, PMREMGenerator — is covered
 * without being known here. The renderer is left as it was found, also when `draw` throws.
 */
export function linkFirst<T>(renderer: THREE.WebGLRenderer, draw: () => T): T {
  const own = Object.hasOwn(renderer, 'render');
  const render = renderer.render, compile = renderer.compile, errors = renderer.debug.checkShaderErrors, target = renderer.getRenderTarget();
  renderer.render = (scene, camera) => { compile.call(renderer, scene, camera); };
  // three.js asks whether a shader has compiled right after starting it, and that answer waits for the compile.
  renderer.debug.checkShaderErrors = false;
  try {
    return draw();
  } finally {
    if (own) renderer.render = render;
    else delete (renderer as { render?: unknown }).render;
    renderer.debug.checkShaderErrors = errors;
    renderer.setRenderTarget(target);
  }
}

/**
 * For what is drawn outside the frames — an environment filter, made once when the view opens. `draw` runs linking instead
 * of drawing (see `linkFirst`); `after` runs once the GPU has linked, before the first frame that may be drawn, or at once
 * when nothing was new to link.
 */
export function linkBefore(renderer: THREE.WebGLRenderer, draw: () => void, after: () => void): void {
  const links = programLinks(renderer);
  const before = links.version;
  linkFirst(renderer, draw);
  if (links.version !== before && links.arm()) programGate(renderer).whenLinked(after);
  else after();
}

const mix = (hash: number, value: number): number => Math.imul(hash ^ (value | 0), 16777619) >>> 0;
function stringCode(text: string): number {
  let hash = 9;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 387420489);
  return hash | 0;
}

const materialPrototype = THREE.Material.prototype;
const defaultCacheKey = materialPrototype.customProgramCacheKey;
const defaultBeforeCompile = materialPrototype.onBeforeCompile;
const identities = new WeakMap<object, number>();
let nextIdentity = 1;
/** A number per object (a material, a texture, a function). Not three.js's own ids: which objects have one differs between its code and its types. */
function identityOf(object: object | null | undefined): number {
  if (!object) return 0;
  let identity = identities.get(object);
  if (identity === undefined) { identity = nextIdentity++; identities.set(object, identity); }
  return identity;
}

/** What of an object is in its programs: three.js's program key takes these from the object, the rest from its material. */
function objectCode(object: THREE.Object3D): number {
  const instanced = object as THREE.InstancedMesh;
  return (instanced.isInstancedMesh ? 1 : 0)
    | (instanced.isInstancedMesh && instanced.instanceColor !== null ? 2 : 0)
    | ((object as THREE.BatchedMesh).isBatchedMesh ? 4 : 0)
    | ((object as THREE.SkinnedMesh).isSkinnedMesh ? 8 : 0)
    | ((object as THREE.Points).isPoints ? 16 : 0)
    | ((object as THREE.Line).isLine ? 32 : 0)
    | ((object as THREE.Sprite).isSprite ? 64 : 0)
    | ((object as THREE.Mesh).morphTargetInfluences?.length ? 128 : 0);
}

/** What of a geometry is in its programs: which attributes and morph targets it has (its identity is not). */
function geometryCode(geometry: THREE.BufferGeometry | undefined): number {
  if (!geometry) return 0;
  const attributes = geometry.attributes;
  const colour = attributes.color;
  let morph = 0;
  for (const _name in geometry.morphAttributes) { morph = 64; break; }
  return (attributes.tangent !== undefined ? 1 : 0)
    | (colour !== undefined ? 2 : 0)
    | (colour !== undefined && colour.itemSize === 4 ? 4 : 0)
    | (attributes.uv1 !== undefined ? 8 : 0)
    | (attributes.uv2 !== undefined ? 16 : 0)
    | (attributes.uv3 !== undefined ? 32 : 0)
    | morph;
}

/** What of a material is in its programs, beyond what three.js's `needsUpdate` covers: the maps and flags that can be set without it, and a shader's defines. */
type ProgramKeyedMaterial = {
  version: number; side: number; alphaTest: number; vertexColors: boolean; flatShading: boolean; fog: boolean;
  map?: THREE.Texture | null; alphaMap?: THREE.Texture | null; displacementMap?: THREE.Texture | null;
  defines?: Record<string, unknown>;
  customProgramCacheKey: () => string;
  onBeforeCompile: (parameters: object, renderer: THREE.WebGLRenderer) => void;
};
function materialCode(material: THREE.Material): number {
  const m = material as unknown as ProgramKeyedMaterial;
  let hash = Math.imul(identityOf(material), 67) + m.version;
  hash = Math.imul(hash ^ m.side, 31) ^ identityOf(m.map);
  hash = Math.imul(hash ^ (m.alphaTest > 0 ? 1 : 0), 31) ^ identityOf(m.alphaMap);
  hash = Math.imul(hash ^ (m.vertexColors ? 1 : 0), 31) ^ identityOf(m.displacementMap);
  hash = Math.imul(hash ^ (m.flatShading ? 1 : 0), 31) ^ (m.fog ? 1 : 0);
  const defines = m.defines;
  if (defines) {
    for (const name in defines) {
      const value = defines[name];
      hash = Math.imul(hash ^ stringCode(name), 31) ^ (typeof value === 'number' ? value : stringCode(String(value)));
    }
  }
  if (m.customProgramCacheKey !== defaultCacheKey) hash = Math.imul(hash ^ stringCode(m.customProgramCacheKey()), 31);
  if (m.onBeforeCompile !== defaultBeforeCompile) hash = Math.imul(hash ^ identityOf(m.onBeforeCompile), 31);
  return hash | 0;
}

/**
 * What a scene needs in the way of programs, read in one pass, in terms of what can change it: a code per drawable object
 * (`objectCode`, `geometryCode`, `materialCode` of its material), and a state for what enters every program — the lights in
 * use, the scene's environment and fog, the renderer settings. Read every frame, so it allocates nothing.
 */
function createSurvey() {
  const codes: number[] = [];
  let state = 0;

  const visit = (object: THREE.Object3D): void => {
    if ((object as THREE.Light).isLight) {
      if (object.visible) state = mix(mix(state, stringCode(object.type)), object.castShadow ? 1 : 0);
    } else {
      const material = (object as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
      if (material) {
        let code = mix(objectCode(object), geometryCode((object as THREE.Mesh).geometry));
        if (Array.isArray(material)) { for (let i = 0; i < material.length; i++) code = mix(code, materialCode(material[i])); }
        else code = mix(code, materialCode(material));
        codes.push(code);
      }
    }
    const children = object.children;
    for (let i = 0; i < children.length; i++) visit(children[i]);
  };

  return (renderer: THREE.WebGLRenderer, scene: THREE.Scene) => {
    codes.length = 0;
    state = mix(stringCode(renderer.outputColorSpace), renderer.toneMapping);
    state = mix(state, renderer.shadowMap.enabled ? 1 : 0);
    state = mix(state, renderer.localClippingEnabled ? renderer.clippingPlanes.length + 1 : 0);
    state = mix(state, identityOf(scene.environment));
    state = mix(state, identityOf(scene.fog));
    state = mix(state, identityOf(scene.overrideMaterial));
    visit(scene);
    return { state, codes };
  };
}

/**
 * Two calls reach the GPU from outside the frames: react-three-fiber resizes the view when the window, the panel or the
 * resolution changes, and loses the context when the view closes. Both are answered by the GPU process in its turn, behind
 * whatever it is doing — measured on a desktop GPU, a resize took 4.0 s behind the pipelines a new preset had it build, and
 * the page stood still. Both are made when the GPU has nothing of ours left: by the next `ready` after its last frame is
 * done (the canvas's style at once, so that it takes the place it is given) — one frame still with a fast GPU is one frame
 * it may be busy with for seconds, behind which the resize waited again (measured: 3.2 s) — and the context is lost once the
 * GPU is done.
 */
function deferToGpu(renderer: THREE.WebGLRenderer, pacer: GpuPacer): { apply: () => void; waiting: () => boolean } {
  const canvas = renderer.domElement;
  const setSize = renderer.setSize, setPixelRatio = renderer.setPixelRatio, forceContextLoss = renderer.forceContextLoss;
  let resize: { width: number; height: number; updateStyle: boolean | undefined } | null = null;
  /** Whether the call is three.js's own, from setPixelRatio: it carries the size three.js last applied, older than one waiting. */
  let fromThree = false;
  renderer.setSize = (width, height, updateStyle) => {
    if (fromThree && resize) return;
    const ratio = renderer.getPixelRatio();
    // Nothing to reallocate: made as it comes.
    if (canvas.width === Math.floor(width * ratio) && canvas.height === Math.floor(height * ratio)) return setSize.call(renderer, width, height, updateStyle);
    resize = { width, height, updateStyle };
    if (updateStyle !== false) {
      canvas.style.width = width + 'px';
      canvas.style.height = height + 'px';
    }
  };
  renderer.setPixelRatio = (ratio) => {
    fromThree = true;
    try {
      setPixelRatio.call(renderer, ratio);
    } finally {
      fromThree = false;
    }
  };
  renderer.forceContextLoss = () => {
    const whenFree = (): void => {
      if (pacer.idle()) forceContextLoss.call(renderer);
      else setTimeout(whenFree, 100);
    };
    whenFree();
  };
  return {
    waiting: () => resize !== null,
    apply: () => {
      if (!resize) return;
      const waiting = resize;
      resize = null;
      setSize.call(renderer, waiting.width, waiting.height, waiting.updateStyle);
    },
  };
}

/** The side a shadow caster is drawn with in the shadow-map pass: the side its material is not (three.js's own table). */
const SHADOW_SIDE: Record<number, number> = { [THREE.FrontSide]: THREE.BackSide, [THREE.BackSide]: THREE.FrontSide, [THREE.DoubleSide]: THREE.DoubleSide };

/** What three.js copies from a caster's material into the depth material it draws the caster with in the shadow-map pass. */
type ShadowSource = THREE.Material & {
  wireframe: boolean; wireframeLinewidth: number; linewidth: number; alphaTest: number; alphaToCoverage?: boolean;
  shadowSide: number | null; clipShadows: boolean; clipIntersection: boolean; displacementScale?: number; displacementBias?: number;
  map?: THREE.Texture | null; alphaMap?: THREE.Texture | null; displacementMap?: THREE.Texture | null; clippingPlanes?: THREE.Plane[] | null;
};

/**
 * Links the programs of the shadow-map pass. three.js draws each caster with a depth material of its own making — one shared
 * MeshDepthMaterial carrying a few properties of the caster's material, or a clone of it — so compile() does not reach them,
 * and the first shadow pass paid for their links: measured on a desktop GPU with the shaders new to the machine, 0.18 s at
 * the first opening (0.004 s with them linked first). The same material is made here for each way the casters differ in
 * those properties, and linked through a stand-in object of the caster's kind, compiled against the real scene so that lights
 * and shadows are counted as they are drawn.
 */
function createShadowLinker(renderer: THREE.WebGLRenderer) {
  const stage = new THREE.Scene();
  /** Kept while the gate lives: three.js destroys a program that no material uses, and none but these use the ones made here. */
  const made = new Map<string, THREE.MeshDepthMaterial>();
  const standIns = new Set<string>();
  let target: THREE.WebGLRenderTarget | null = null;
  return {
    link(scene: THREE.Scene, camera: THREE.Camera): void {
      if (!renderer.shadowMap.enabled) return;
      const ownSide = renderer.shadowMap.type === THREE.VSMShadowMap;
      let fresh = false;
      scene.traverse((object) => {
        const caster = object as THREE.Mesh;
        if (!caster.castShadow || !caster.geometry || !caster.material) return;
        const instanced = (caster as THREE.InstancedMesh).isInstancedMesh;
        const skinned = (caster as THREE.SkinnedMesh).isSkinnedMesh;
        const kind = (instanced ? ((caster as THREE.InstancedMesh).instanceColor ? 'instanced, coloured' : 'instanced') : skinned ? 'skinned' : 'plain')
          + (Object.keys(caster.geometry.morphAttributes).length ? ', morphs' : '');
        const custom = caster.customDepthMaterial;
        for (const source of Array.isArray(caster.material) ? caster.material : [caster.material]) {
          if (!source.visible) continue;
          let material: THREE.Material;
          let key: string;
          if (custom) {
            // Drawn as it is: nothing is copied into it.
            material = custom;
            key = `own ${identityOf(custom)}|${kind}`;
          } else {
            const m = source as unknown as ShadowSource;
            key = [identityOf(m.map), identityOf(m.alphaMap), m.alphaTest > 0 ? 1 : 0, m.alphaToCoverage === true ? 1 : 0,
              identityOf(m.displacementMap), m.side, m.shadowSide, m.wireframe ? 1 : 0, m.clipShadows ? m.clippingPlanes?.length ?? 0 : 0].join(',') + `|${kind}`;
            let depth = made.get(key);
            if (!depth) {
              depth = new THREE.MeshDepthMaterial();
              depth.wireframe = m.wireframe;
              depth.side = (m.shadowSide !== null ? m.shadowSide : ownSide ? m.side : SHADOW_SIDE[m.side]) as THREE.Side;
              depth.alphaMap = m.alphaMap ?? null;
              depth.alphaTest = m.alphaToCoverage === true ? 0.5 : m.alphaTest;
              depth.map = m.map ?? null;
              depth.clipShadows = m.clipShadows;
              depth.clippingPlanes = m.clippingPlanes ?? null;
              depth.clipIntersection = m.clipIntersection;
              depth.displacementMap = m.displacementMap ?? null;
              depth.displacementScale = m.displacementScale ?? 1;
              depth.displacementBias = m.displacementBias ?? 0;
              depth.wireframeLinewidth = m.wireframeLinewidth;
              (depth as THREE.MeshDepthMaterial & { linewidth: number }).linewidth = m.linewidth;
              made.set(key, depth);
            }
            material = depth;
          }
          if (standIns.has(key)) continue;
          standIns.add(key);
          const standIn = instanced ? new THREE.InstancedMesh(caster.geometry, material, 1) : skinned ? new THREE.SkinnedMesh(caster.geometry, material) : new THREE.Mesh(caster.geometry, material);
          if (instanced) (standIn as THREE.InstancedMesh).instanceColor = (caster as THREE.InstancedMesh).instanceColor;
          stage.add(standIn);
          fresh = true;
        }
      });
      if (!fresh) return;
      target ??= new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
      // A render target is bound, as in the shadow pass: the output colour space is in every program's key, and it follows the target.
      const previous = renderer.getRenderTarget();
      renderer.setRenderTarget(target);
      try {
        renderer.compile(stage, camera, scene);
      } finally {
        renderer.setRenderTarget(previous);
      }
    },
    clear(): void {
      for (const material of made.values()) material.dispose();
      made.clear();
      standIns.clear();
      stage.clear();
    },
  };
}

/** What a frame is drawn with: an effect composer, whose passes have programs of their own. */
export interface FrameSource { render(deltaTime: number): void }

export interface ProgramGate {
  /**
   * Whether the frame may be drawn now. The programs the frame would be the first to use are linked first — all of them at
   * once, by `linkFirst` — and while the GPU links them the frame is not drawn and `false` is answered: the view keeps its
   * last frame and the page stays free. A frame that changes nothing costs one survey of the scene.
   */
  ready(source: FrameSource | null, scene: THREE.Scene, camera: THREE.Camera): boolean;
  /** How many frames have been drawn (each ended by `submitted`) — as against the animation frames, of which a GPU that is behind gets none. */
  readonly framesDrawn: number;
  /** Why the last `ready` held the frame: the GPU is behind ('gpu'), or programs are being linked ('links'); null when it let it through. */
  readonly held: 'gpu' | 'links' | null;
  /** Called once a frame has been drawn: the fence after it (see GpuPacer). */
  submitted(): void;
  /** Whether the GPU has finished every frame given to it: the moment for a call that needs an answer from it. */
  gpuIdle(): boolean;
  /** How long the GPU took for a frame lately, in ms (smoothed; 0 while unknown). */
  readonly gpuLatency: number;
  /** Runs `action` once the links being waited for are done, before the first frame that may be drawn; at once when none is. */
  whenLinked(action: () => void): void;
  /** Forgets what has been linked: after a lost context was restored, every program is made again. */
  reset(): void;
}

const pacers = new WeakMap<THREE.WebGLRenderer, GpuPacer>();
/**
 * Asks each program for what its first draw asks — its uniforms and attributes — while the GPU has nothing of this frame
 * queued. Asked in the frame, the answer waits for the frame's own earlier draws: measured behind the shadow-map pass of the
 * presentation preset on software rendering, 0.45 s for the first program drawn after it.
 */
function finishFirstUse(renderer: THREE.WebGLRenderer): void {
  for (const program of renderer.info.programs ?? []) {
    program.getUniforms();
    program.getAttributes();
  }
}

const gates = new WeakMap<THREE.WebGLRenderer, ProgramGate>();

/** A gate of its own for a renderer. The view has one gate per renderer and shares it — `programGate` — among everything that draws with it and everything that must run before its first frame. */
export function createProgramGate(renderer: THREE.WebGLRenderer): ProgramGate {
  const links = programLinks(renderer);
  let pacer = pacers.get(renderer);
  if (!pacer) { pacer = new GpuPacer(renderer.getContext() as GL); pacers.set(renderer, pacer); }
  const survey = createSurvey();
  const shadows = createShadowLinker(renderer);
  const deferred = deferToGpu(renderer, pacer);
  /** Object codes whose programs are linked, for `knownState`. */
  const known = new Set<number>();
  const owed: (() => void)[] = [];
  let knownState = -1;
  let knownSource: FrameSource | null | undefined;
  let framesDrawn = 0;
  let held: 'gpu' | 'links' | null = null;

  const gate: ProgramGate = {
    get framesDrawn() {
      return framesDrawn;
    },
    get held() {
      return held;
    },
    get gpuLatency() {
      return pacer.latency;
    },
    ready(source, scene, camera) {
      if (!pacer.hasRoom()) {                      // the GPU is behind: nothing is added to its queue this frame
        held = 'gpu';
        return false;
      }
      if (links.waiting) {
        if (!links.done()) {
          held = 'links';
          return false;
        }
        finishFirstUse(renderer);        // the links are done, and with them the GPU: the moment to ask
      }
      if (deferred.waiting()) {
        // A resize waits for the GPU to have nothing of ours: not one frame still with it, however fast the GPU has shown itself.
        if (!pacer.idle()) {
          held = 'gpu';
          return false;
        }
        deferred.apply();
      }
      // What arrived while the GPU was linking is seen by this survey, and linked before anything is drawn with it.
      while (owed.length) owed.shift()!();
      const { state, codes } = survey(renderer, scene);
      const changed = state !== knownState || source !== knownSource;
      let fresh = changed;
      for (let i = 0; !fresh && i < codes.length; i++) fresh = !known.has(codes[i]);
      if (fresh) {
        const before = links.version;
        linkFirst(renderer, () => {
          if (source) source.render(0);
          else renderer.compile(scene, camera);
          shadows.link(scene, camera);
        });
        if (changed) known.clear();
        for (let i = 0; i < codes.length; i++) known.add(codes[i]);
        knownState = state;
        knownSource = source;
        // New programs are being linked: not this frame.
        if (links.version !== before && links.arm()) {
          held = 'links';
          return false;
        }
      }
      // A frame is about to be drawn: its statistics start here (the renderer does not reset them by itself).
      renderer.info.reset();
      held = null;
      return true;
    },
    submitted() {
      framesDrawn++;
      pacer.submitted();
    },
    gpuIdle() {
      return pacer.idle();
    },
    whenLinked(action) {
      if (links.waiting) owed.push(action);
      else action();
    },
    reset() {
      known.clear();
      knownState = -1;
      knownSource = undefined;
      links.forget();
      pacer.forget();
      shadows.clear();
    },
  };
  gates.set(renderer, gate);
  return gate;
}

/** The gate of a renderer: one per renderer, shared by what draws with it and by what must run before its first frame. */
export function programGate(renderer: THREE.WebGLRenderer): ProgramGate {
  return gates.get(renderer) ?? createProgramGate(renderer);
}
