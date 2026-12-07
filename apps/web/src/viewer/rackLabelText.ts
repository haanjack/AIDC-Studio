import { useEffect, useMemo, useState } from 'react';
import * as THREE from 'three';
import { Font, FontLoader } from 'three/examples/jsm/loaders/FontLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { ModelPart, RackLabelPlacement } from './models.ts';

/**
 * Rack captions as glyph outlines, not a baked texture. The plates are 3–18 mm tall and only read up close; geometry stays
 * sharp however close the camera gets, and exports with the model without a canvas texture. The font is a Noto Sans
 * SemiBold subset under SIL OFL 1.1 (public/assets/fonts, see CREDITS.json): the strokes stay over a pixel wide at the
 * sizes the captions are viewed at, where the regular weight thinned out.
 */
const FONT_URL = '/assets/fonts/rack-label.typeface.json';
const PLATE = '#18232d', INK = '#e7edf3';
/** The label's type proportions, kept from the texture it used to be baked into: em height, side padding, baseline drop. */
const CAPTION_SIZE = .65, PLATE_INSET = .18, CAPTION_DROP = .02;
/** Lift that keeps the glyphs off the plate they sit on. */
const GLYPH_LIFT = .0004;
const CURVE_SEGMENTS = 3;

let request: Promise<Font | null> | null = null;
let font: Font | null = null;
const requestFont = () => (request ??= new FontLoader().loadAsync(FONT_URL).then((loaded) => (font = loaded), () => null));

/** The caption font: null until it is fetched, and for good when the request failed, in which case captions are left out. */
export function useRackLabelFont(): Font | null {
  const [ready, setReady] = useState<Font | null>(font);
  useEffect(() => {
    let alive = true;
    void requestFont().then((loaded) => { if (alive) setReady(loaded); });
    return () => { alive = false; };
  }, []);
  return ready;
}

// PlaneGeometry corners: (−w/2, +h/2), (+w/2, +h/2), (−w/2, −h/2), (+w/2, −h/2), whatever was done to them since.
// The centre is a step of half a width along +x and half a height along −y from the top-left corner.
const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
function planeFrame(plane: THREE.PlaneGeometry, out: THREE.Matrix4) {
  const p = plane.getAttribute('position'), { width, height } = plane.parameters;
  a.fromBufferAttribute(p, 0); b.fromBufferAttribute(p, 1); c.fromBufferAttribute(p, 2);
  b.sub(a).divideScalar(width); c.sub(a).divideScalar(-height);
  out.makeBasis(b, c, n.copy(b).cross(c));
  return out.setPosition(a.add(b.multiplyScalar(width / 2)).add(c.multiplyScalar(-height / 2)));
}

/** Glyph outlines of one caption at `size` (em height), narrowed to `maxWidth` only when it would overflow, centred on `y`. */
function glyphGeometry(source: Font, text: string, size: number, maxWidth: number, y: number) {
  // three logs an error for a character the font lacks; captions are ours, so unknown characters are dropped quietly.
  const glyphs = source.data.glyphs, printable = Array.from(text, (character) => glyphs[character] ? character : ' ').join('');
  const shapes = printable.trim() ? source.generateShapes(printable, size) : [];
  if (!shapes.length) return null;
  const geometry = new THREE.ShapeGeometry(shapes, CURVE_SEGMENTS);
  geometry.computeBoundingBox();
  const box = geometry.boundingBox!;
  const w = box.max.x - box.min.x, h = box.max.y - box.min.y;
  if (!(w > 0) || !(h > 0)) { geometry.dispose(); return null; }
  const scale = Math.min(1, maxWidth / w);
  geometry.scale(scale, scale, 1).computeBoundingBox();
  const fitted = geometry.boundingBox!;
  return geometry.translate(-(fitted.min.x + fitted.max.x) / 2, y - (fitted.min.y + fitted.max.y) / 2, GLYPH_LIFT);
}

/** The parts a model's captions add: one plate and one glyph mesh, so instancing sees two parts however many captions. */
export function rackLabelParts(labels: readonly RackLabelPlacement[] | undefined, font: Font | null): ModelPart[] {
  if (!labels?.length || !font) return [];
  const frame = new THREE.Matrix4(), plates: THREE.BufferGeometry[] = [], glyphs: THREE.BufferGeometry[] = [];
  for (const { text, plane } of labels) {
    const { width, height } = plane.parameters;
    const glyph = glyphGeometry(font, text, height * CAPTION_SIZE, width - 2 * PLATE_INSET * height, -height * CAPTION_DROP);
    if (glyph) glyphs.push(glyph.applyMatrix4(planeFrame(plane, frame)));
    plates.push(plane);
  }
  const plate = mergeGeometries(plates, false), ink = mergeGeometries(glyphs, false);
  glyphs.forEach((glyph) => glyph.dispose());
  if (!plate || !ink) { plate?.dispose(); ink?.dispose(); return []; }
  for (const geometry of [plate, ink]) geometry.userData.aidcRackCaption = true;
  const caption = (geometry: THREE.BufferGeometry, color: string): ModelPart =>
    ({ geometry, material: new THREE.MeshBasicMaterial({ color, toneMapped: false }), tint: false, castShadow: false });
  return [caption(plate, PLATE), caption(ink, INK)];
}

/** A model's parts with its captions appended; the model itself is left untouched. */
export function withRackLabels(model: { parts: ModelPart[]; labels?: RackLabelPlacement[] }, font: Font | null): ModelPart[] {
  const captions = rackLabelParts(model.labels, font);
  return captions.length ? [...model.parts, ...captions] : model.parts;
}

export function disposeRackLabels(parts: ModelPart[], own: number) {
  for (const part of parts.slice(own)) {
    part.geometry.dispose();
    for (const material of Array.isArray(part.material) ? part.material : [part.material]) material.dispose();
  }
}

/** A model's parts with its captions appended once the font is in; the caption parts are disposed when they change. */
export function useCaptionedParts(model: { parts: ModelPart[]; labels?: RackLabelPlacement[] } | undefined, font: Font | null) {
  const parts = useMemo(() => (model ? withRackLabels(model, font) : undefined), [model, font]);
  useEffect(() => () => { if (model && parts) disposeRackLabels(parts, model.parts.length); }, [parts, model]);
  return parts;
}
