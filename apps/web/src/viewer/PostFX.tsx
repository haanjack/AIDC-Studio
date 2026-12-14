import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { BlendFunction, BloomEffect, Effect, EffectComposer, EffectPass, RenderPass, SMAAEffect, SMAAPreset, ToneMappingEffect, ToneMappingMode } from 'postprocessing';
import { N8AOPostPass } from 'n8ao';
import { viewerStatus } from './status.ts';
import { programGate } from './programGate.ts';

/**
 * Replaces NaN / Inf / negative colours with black. Some GL backends (e.g. ANGLE-OpenGL on Mesa radeonsi)
 * produce NaN AO samples; without this guard the bloom mip-chain spreads them over the whole frame.
 */
class NanGuardEffect extends Effect {
  constructor() {
    super(
      'NanGuardEffect',
      /* glsl */ `
      void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
        vec4 c = inputColor;
        bool bad = any(isnan(c)) || any(isinf(c)) || any(notEqual(c, c)) || dot(abs(c.rgb), vec3(1.0)) > 6.0e4;
        outputColor = bad ? vec4(0.0, 0.0, 0.0, 1.0) : max(c, vec4(0.0));
      }`,
      { blendFunction: BlendFunction.SRC },
    );
  }
}

export interface PostFXProps {
  ao?: boolean;
  nanGuard?: boolean;
  aoHalfRes?: boolean;
  detailed?: boolean;
  /** called when the composited frame reads back fully black (driver incompatibility) */
  onBlackFrame?: () => void;
}

/**
 * Post-processing chain: scene → N8AO → NaN guard → bloom → ACES filmic → SMAA.
 * If the composited frame reads back black (seen with N8AO on ANGLE-OpenGL / Mesa radeonsi) the viewer
 * steps down: without AO, then plain rendering.
 * Rendered at useFrame priority 1 (replaces R3F's default render).
 *
 * A frame that would be the first to use a program — this chain made new by a preset switched, an overlay opened, the view
 * opened — does not draw until the GPU has linked the programs (see programGate.ts): drawn at once, it would wait for each
 * link in turn and freeze the page.
 */
export function PostFX({ ao = true, nanGuard = true, aoHalfRes = true, detailed = false, onBlackFrame }: PostFXProps) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const dpr = useThree((s) => s.viewport.dpr);
  const gate = useMemo(() => programGate(gl), [gl]);

  const composer = useMemo(() => {
    const c = new EffectComposer(gl, { frameBufferType: THREE.HalfFloatType, multisampling: 0 });
    c.addPass(new RenderPass(scene, camera));
    if (ao) {
      const n8 = new N8AOPostPass(scene, camera, size.width, size.height);
      Object.assign(n8.configuration, {
        aoRadius: detailed ? .35 : 1.1,
        distanceFalloff: 0.5,
        intensity: detailed ? 1.4 : 2.4,
        aoSamples: detailed ? 32 : 12,
        denoiseSamples: detailed ? 12 : 6,
        denoiseRadius: 10,
        halfRes: aoHalfRes,
        depthAwareUpsampling: aoHalfRes,
        gammaCorrection: false,
        screenSpaceRadius: false,
      });
      c.addPass(n8);
    }
    if (nanGuard) c.addPass(new EffectPass(camera, new NanGuardEffect()));
    const bloom = new BloomEffect({ intensity: detailed ? .18 : .4, luminanceThreshold: 1.1, luminanceSmoothing: 0.3, mipmapBlur: true, radius: 0.4 });
    const tone = new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC });
    c.addPass(new EffectPass(camera, bloom, tone));
    c.addPass(new EffectPass(camera, new SMAAEffect({ preset: SMAAPreset.HIGH })));
    return c;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gl, scene, camera, ao, nanGuard, aoHalfRes, detailed]);

  useEffect(() => {
    composer.setSize(size.width, size.height);
  }, [composer, size.width, size.height, dpr]);

  useEffect(() => () => {
    // N8AOPostPass does not override Pass.prototype.dispose(), so its 6 FullScreenTriangle quads leak geometry & shader materials unless disposed here.
    const quadKeys = ['copyQuad', 'accumulationQuad', 'depthDownsampleQuad', 'effectShaderQuad', 'poissonBlurQuad', 'effectCompositerQuad'] as const;
    for (const pass of composer.passes) {
      const rec = pass as unknown as Record<string, { dispose?: () => void } | undefined>;
      for (const k of quadKeys) rec[k]?.dispose?.();
    }
    composer.dispose();
  }, [composer]);

  // black-frame self check: async readback (PBO + fence sync) of one row, twice per composer lifetime
  const frame = useRef(0);
  const reported = useRef(false);
  const probe = useRef<{ buf: WebGLBuffer; sync: WebGLSync; w: number } | null>(null);
  useEffect(() => {
    frame.current = 0;
    reported.current = false;
    viewerStatus.ao = ao;
    viewerStatus.postfx = true;
    return () => {
      const p = probe.current;
      if (p) {
        const ctx = gl.getContext() as WebGL2RenderingContext | null;
        if (ctx && !ctx.isContextLost()) {
          ctx.deleteSync(p.sync);
          ctx.deleteBuffer(p.buf);
        }
        probe.current = null;
      }
    };
  }, [composer, ao, gl]);

  useFrame((_, delta) => {
    const ctx = gl.getContext() as WebGL2RenderingContext | null;
    if (!ctx || ctx.isContextLost()) {
      probe.current = null;
      return;
    }
    if (!gate.ready(composer, scene, camera)) {
      viewerStatus.hold = gate.held;
      if (gate.held) viewerStatus.holds[gate.held]++;
      return;
    }
    viewerStatus.hold = null;
    viewerStatus.gpuFrameMs = Math.round(gate.gpuLatency);
    composer.render(delta);
    gate.submitted();
    if (ctx.isContextLost()) {
      probe.current = null;
      return;
    }
    if (viewerStatus.glbPending > 0 || viewerStatus.usdPending > 0) return;
    const f = ++frame.current;
    if (!onBlackFrame || reported.current) return;
    const pending = probe.current;
    if (pending) {
      const wait = ctx.clientWaitSync(pending.sync, 0, 0);
      if (wait === ctx.TIMEOUT_EXPIRED) return;
      ctx.deleteSync(pending.sync);
      if (wait === ctx.WAIT_FAILED || ctx.isContextLost()) {
        ctx.deleteBuffer(pending.buf);
        probe.current = null;
        return;
      }
      const row = new Uint8Array(pending.w * 4);
      ctx.bindBuffer(ctx.PIXEL_PACK_BUFFER, pending.buf);
      ctx.getBufferSubData(ctx.PIXEL_PACK_BUFFER, 0, row);
      ctx.bindBuffer(ctx.PIXEL_PACK_BUFFER, null);
      ctx.deleteBuffer(pending.buf);
      probe.current = null;
      if (ctx.isContextLost()) return;
      let sum = 0;
      const stride = Math.max(1, Math.floor(pending.w / 64));
      for (let x = 0; x < pending.w; x += stride) sum += row[x * 4] + row[x * 4 + 1] + row[x * 4 + 2];
      if (sum === 0) {
        reported.current = true;
        console.info(`[viewer] composited frame read back black (${ao ? 'AO on' : 'AO off'}) — falling back to a simpler post-processing chain`);
        onBlackFrame();
      }
      return;
    }
    if (f !== 30 && f !== 150) return;
    gl.setRenderTarget(null);
    const w = ctx.drawingBufferWidth;
    const h = ctx.drawingBufferHeight;
    if (w <= 0 || h <= 0) return;
    const buf = ctx.createBuffer();
    if (!buf) return;
    ctx.bindBuffer(ctx.PIXEL_PACK_BUFFER, buf);
    ctx.bufferData(ctx.PIXEL_PACK_BUFFER, w * 4, ctx.STREAM_READ);
    ctx.readPixels(0, Math.floor(h / 2), w, 1, ctx.RGBA, ctx.UNSIGNED_BYTE, 0);
    ctx.bindBuffer(ctx.PIXEL_PACK_BUFFER, null);
    const sync = ctx.fenceSync(ctx.SYNC_GPU_COMMANDS_COMPLETE, 0);
    if (!sync) {
      ctx.deleteBuffer(buf);
      return;
    }
    probe.current = { buf, sync, w };
  }, 1);

  return null;
}

/** Fallback renderer without post-processing (renderer-side ACES tone mapping). */
export function PlainRender() {
  const gl = useThree((s) => s.gl);
  const gate = useMemo(() => programGate(gl), [gl]);
  useEffect(() => {
    gl.toneMapping = THREE.ACESFilmicToneMapping;
    viewerStatus.postfx = false;
    viewerStatus.ao = false;
    return () => {
      gl.toneMapping = THREE.NoToneMapping;
    };
  }, [gl]);
  useFrame(({ gl: r, scene, camera }) => {
    const ctx = r.getContext();
    if (!ctx || ctx.isContextLost()) return;
    if (!gate.ready(null, scene, camera)) return;   // see PostFX: the programs are linked before the first frame that uses them
    r.setRenderTarget(null);
    r.render(scene, camera);
    gate.submitted();
  }, 1);
  return null;
}
