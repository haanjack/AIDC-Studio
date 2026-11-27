import { useLayoutEffect, useRef } from 'react';
import { footprintRect, frontVector, projectFacilityPoint, resolveCatalog, type CatalogLibrary, type Hall, type Project, type Rect, type Vec2, type Vec3 } from '@aidc/core';
import { useI18n } from '../i18n/index.ts';
import { useApp } from '../store/appStore.ts';

interface PlanObject {
  id: string;
  rect: Rect;
  elevation: number;
  height: number;
  front: Vec2;
  kind: 'gpu' | 'cooling' | 'equipment';
}

export function comparisonHallView(project: Project, hall: Hall, library: CatalogLibrary) {
  const catalog = resolveCatalog(project, library);
  const objects: PlanObject[] = [];
  const cdus: { id: string; tag: string }[] = [];
  let gpuCount = 0;
  for (const equipment of project.equipment) {
    if (equipment.hallId !== hall.id || typeof equipment.meta?.computeSlot === 'string') continue;
    const item = catalog.items.get(equipment.catalogId);
    if (!item || item.category === 'switch') continue;
    const kind = item.category === 'gpu-rack' ? 'gpu'
      : ['cdu', 'crah', 'fan-wall', 'chiller', 'dry-cooler'].includes(item.category) ? 'cooling' : 'equipment';
    if (kind === 'gpu') gpuCount += item.compute?.gpus ?? 0;
    objects.push({
      id: equipment.id, kind, rect: footprintRect(item.dims, equipment.position, equipment.rotationDeg),
      height: item.dims.h, elevation: equipment.elevation ?? 0, front: frontVector(equipment.rotationDeg),
    });
    if (item.category === 'cdu') cdus.push({
      id: equipment.id,
      tag: /^DU\d+-/.test(equipment.tag) ? `CDU-${String(cdus.length + 1).padStart(2, '0')}` : equipment.tag,
    });
  }
  return { hall, objects, cdus, gpuCount, aisles: project.containments.filter(aisle => aisle.hallId === hall.id) };
}

export type ComparisonHallView = ReturnType<typeof comparisonHallView>;
export type ComparisonPlanMode = 'plan' | 'volume';

export interface ComparisonFrame {
  width: number;
  depth: number;
  height: number;
  turned: boolean;
}

const emptyPaths: Vec3[][] = [];
const emptyIds: string[] = [];
const corners = (rect: Rect, z: number): Vec3[] => [
  { x: rect.x, y: rect.y, z }, { x: rect.x + rect.w, y: rect.y, z },
  { x: rect.x + rect.w, y: rect.y + rect.d, z }, { x: rect.x, y: rect.y + rect.d, z },
];

export function ComparisonPlan({ view, frame, mode, label, marked = emptyIds, paths = emptyPaths, offlineId, offlineIds = emptyIds }: {
  view: ComparisonHallView;
  frame: ComparisonFrame;
  mode: ComparisonPlanMode;
  label: string;
  marked?: string[];
  paths?: Vec3[][];
  offlineId?: string;
  offlineIds?: string[];
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const theme = useApp(state => state.theme);
  const { t } = useI18n();
  useLayoutEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const draw = () => drawComparisonPlan(element, view, frame, mode, marked, paths, new Set(offlineId ? [...offlineIds, offlineId] : offlineIds), {
      hot: t('comparison.hotAisle'), cold: t('comparison.coldAisle'),
    });
    draw();
    const resize = new ResizeObserver(draw);
    resize.observe(element);
    return () => resize.disconnect();
  }, [view, frame, mode, marked, paths, offlineId, offlineIds, theme, t]);
  return <canvas ref={canvas} className="comparison-canvas" role="img" aria-label={label} data-view-mode={mode} />;
}

function drawComparisonPlan(canvas: HTMLCanvasElement, view: ComparisonHallView, frame: ComparisonFrame, mode: ComparisonPlanMode,
  marked: string[], paths: Vec3[][], offlineIds: ReadonlySet<string>, labels: { hot: string; cold: string }) {
  const { width, height } = canvas.getBoundingClientRect();
  if (width < 1 || height < 1) return;
  const ratio = window.devicePixelRatio || 1;
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.scale(ratio, ratio);
  const style = getComputedStyle(canvas);
  const color = (key: string) => style.getPropertyValue(key).trim();
  const volume = mode === 'volume';
  const project = ({ x, y, z }: Vec3) => {
    const u = frame.turned ? y : x;
    const v = frame.turned ? frame.width - x : y;
    return volume ? projectFacilityPoint(u, v, z, 32, 30) : { x: u, y: v, depth: 0 };
  };
  const common = { x: 0, y: 0, w: frame.width, d: frame.depth };
  const bound = [...corners(common, 0), ...corners(common, volume ? frame.height : 0)].map(project);
  const minX = Math.min(...bound.map(point => point.x)), maxX = Math.max(...bound.map(point => point.x));
  const minY = Math.min(...bound.map(point => point.y)), maxY = Math.max(...bound.map(point => point.y));
  const scale = Math.max(.01, Math.min((width - 28) / Math.max(1, maxX - minX), (height - 24) / Math.max(1, maxY - minY)));
  const point = (p: Vec3) => {
    const q = project(p);
    return { x: width / 2 + (q.x - (minX + maxX) / 2) * scale, y: height / 2 + (q.y - (minY + maxY) / 2) * scale };
  };
  const draw = (coords: Vec3[], fill: string | undefined, stroke: string, weight = 1, dash: number[] = []) => {
    ctx.beginPath();
    coords.forEach((coord, index) => {
      const p = point(coord);
      if (index) ctx.lineTo(p.x, p.y);
      else ctx.moveTo(p.x, p.y);
    });
    if (fill) { ctx.closePath(); ctx.fillStyle = fill; ctx.fill(); }
    ctx.strokeStyle = stroke;
    ctx.lineWidth = weight;
    ctx.setLineDash(dash);
    ctx.stroke();
    ctx.setLineDash([]);
  };

  const { hall, objects, aisles } = view;
  draw(corners({ x: 0, y: 0, w: hall.width, d: hall.depth }, 0), color('--surface-2'), color('--border-strong'));
  const step = Math.max(hall.tileSize || .6, Math.ceil(Math.max(hall.width, hall.depth) / 60));
  const grid = color('--grid');
  for (let x = step; x < hall.width; x += step) draw([{ x, y: 0, z: 0 }, { x, y: hall.depth, z: 0 }], undefined, grid, .75);
  for (let y = step; y < hall.depth; y += step) draw([{ x: 0, y, z: 0 }, { x: hall.width, y, z: 0 }], undefined, grid, .75);
  for (const aisle of aisles) {
    const hot = aisle.kind === 'hot-aisle';
    draw(corners(aisle.rect, 0), color(hot ? '--comparison-hot-fill' : '--comparison-gpu-fill'), color('--comparison-aisle'), .8, [3, 3]);
    if (volume || Math.max(aisle.rect.w, aisle.rect.d) * scale < 72 || Math.min(aisle.rect.w, aisle.rect.d) * scale < 15) continue;
    const p = point({ x: aisle.rect.x + aisle.rect.w / 2, y: aisle.rect.y + aisle.rect.d / 2, z: 0 });
    ctx.fillStyle = color('--text-secondary');
    ctx.font = '11px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(hot ? labels.hot : labels.cold, p.x, p.y);
  }

  const highlighted = new Set(marked);
  const ordered = volume ? [...objects].sort((a, b) => {
    const depth = (obj: PlanObject) => project({ x: obj.rect.x + obj.rect.w / 2, y: obj.rect.y + obj.rect.d / 2, z: obj.elevation }).depth;
    return depth(a) - depth(b);
  }) : objects;
  const routeColor = color('--comparison-mark');
  for (const object of ordered) {
    const { rect, elevation, height: objectHeight, kind, front, id } = object;
    const selected = highlighted.has(id);
    const offline = offlineIds.has(id);
    const kindName = offline ? 'offline' : selected ? 'mark' : kind;
    const fill = color(`--comparison-${kindName}-fill`);
    const stroke = color(`--comparison-${kindName}`);
    const weight = selected || offline ? 1.4 : .8;
    const base = corners(rect, elevation);
    const top = corners(rect, elevation + objectHeight);
    if (volume) {
      const far = frame.turned ? [2, 3] : [1, 2];
      const near = frame.turned ? [0, 3] : [2, 3];
      for (const [a, b] of [far, near]) draw([base[a], base[b], top[b], top[a]], color('--surface-3'), stroke, .65);
    }
    draw(volume ? top : base, fill, stroke, weight);
    if (offline) {
      const c = volume ? top : base;
      draw([c[0], c[2]], undefined, stroke, 1.3);
      draw([c[1], c[3]], undefined, stroke, 1.3);
    } else if (!volume && kind === 'gpu' && Math.min(rect.w, rect.d) * scale > 6) {
      const x = rect.x + rect.w * (.5 + front.x * .4), y = rect.y + rect.d * (.5 + front.y * .4);
      const dx = rect.w * .3 * Math.abs(front.y), dy = rect.d * .3 * Math.abs(front.x);
      draw([{ x: x - dx, y: y - dy, z: 0 }, { x: x + dx, y: y + dy, z: 0 }], undefined, stroke, 1);
    }
  }
  for (const path of paths) draw(path, undefined, routeColor, 1, [4, 3]);
}
