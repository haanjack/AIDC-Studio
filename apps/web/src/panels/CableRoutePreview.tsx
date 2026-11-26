import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  cableConnectionView, instanceRect, projectFacilityPoint, regionOutline, resolveCatalog,
  type CablePlanRow, type Hall, type Project, type ProjectAnalysis, type Rect, type Vec2, type Vec3,
} from '@aidc/core';
import { useI18n } from '../i18n/index.ts';
import { libraryCache, useApp } from '../store/appStore.ts';
import { RackCableDetail } from './RackCableDetail.tsx';

type View = 'plan' | 'volume';
type Frame = 'route' | 'hall';
const PLAN_EQUIPMENT = new Set(['cdu', 'crah', 'fan-wall', 'column']);

function sitePoint(origin: Vec2, point: Vec2, z = 0): Vec3 {
  return { x: origin.x + point.x, y: origin.y + point.y, z };
}

function rectangle({ x, y, w, d }: Rect, z = 0): Vec3[] {
  return [{ x, y, z }, { x: x + w, y, z }, { x: x + w, y: y + d, z }, { x, y: y + d, z }];
}

function pointBounds(points: Vec2[]) {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const { x, y } of points) {
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  return { minX, maxX, minY, maxY };
}

function framePoints(points: Vec2[], width: number, height: number, aroundRoute: boolean) {
  const { minX, maxX, minY, maxY } = pointBounds(points);
  const pad = aroundRoute ? 2.2 : Math.max(maxX - minX, maxY - minY) * 0.04 + 0.7;
  const scale = Math.min((width - 32) / Math.max(5, maxX - minX + pad * 2),
    (height - 44) / Math.max(5, maxY - minY + pad * 2));
  const w = width / scale, h = height / scale;
  return { x: (maxX + minX - w) / 2, y: (maxY + minY - h) / 2, w, h, scale };
}

export function CableRoutePreview({ project, analysis, row, onShowPath }: {
  project: Project;
  analysis: ProjectAnalysis;
  row: CablePlanRow;
  onShowPath?: () => void;
}) {
  const { t, num } = useI18n();
  const descId = useId();
  const [view, setView] = useState<View>('plan');
  const [frame, setFrame] = useState<Frame>('route');
  const [size, setSize] = useState({ width: 720, height: 350 });
  const svg = useRef<SVGSVGElement>(null);
  useLayoutEffect(() => {
    if (!svg.current) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (width > 40 && height > 60) setSize(current =>
        current.width === width && current.height === height ? current : { width, height });
    });
    observer.observe(svg.current);
    return () => observer.disconnect();
  }, []);

  const libraryVersion = useApp(s => s.libraryVersion);
  const catalog = useMemo(() => resolveCatalog(project, libraryCache), [project, libraryVersion]);
  const route = useMemo(() => cableConnectionView(project, analysis, row), [project, analysis, row]);
  const [hallA, hallB] = route.endpoints.map(end => end.hall);
  const layout = useMemo(() => {
    const halls = [...new Set([hallA, hallB].filter((hall): hall is Hall => !!hall))];
    const byId = new Map(halls.map(hall => [hall.id, hall]));
    const floors = halls.map(hall => ({
      hall,
      rings: [regionOutline(hall), ...(hall.holes ?? [])].map(ring => ring.map(p => sitePoint(hall.origin, p))),
    }));
    const equipment = project.equipment.flatMap(e => {
      const hall = byId.get(e.hallId), item = catalog.items.get(e.catalogId);
      if (!hall || !item || typeof e.meta?.computeSlot === 'string') return [];
      if (!item.category.endsWith('-rack') && !PLAN_EQUIPMENT.has(item.category)) return [];
      const rect = instanceRect(e, item), top = (e.elevation ?? 0) + item.dims.h;
      return [{ id: e.id, tag: e.tag, base: rectangle(rect, e.elevation).map(p => sitePoint(hall.origin, p, p.z)),
        top: rectangle(rect, top).map(p => sitePoint(hall.origin, p, p.z)) }];
    });
    const aisles = project.containments.flatMap(aisle => {
      const hall = byId.get(aisle.hallId);
      return hall ? [{ ...aisle, points: rectangle(aisle.rect).map(p => sitePoint(hall.origin, p)) }] : [];
    });
    const trays = (project.trays ?? []).flatMap(tray => {
      const hall = byId.get(tray.hallId);
      return hall && tray.points.length > 1 ? [{ id: tray.id, points: tray.points.map(p => sitePoint(hall.origin, p, p.z)) }] : [];
    });
    return { floors, equipment, aisles, trays };
  }, [project, catalog, hallA, hallB]);

  const equipmentById = useMemo(() => new Map(layout.equipment.map(e => [e.id, e])), [layout]);
  const volume = view === 'volume';
  const floorPoints = layout.floors.flatMap(floor => floor.rings[0]);
  const floorExtents = pointBounds(floorPoints);
  // Keep the same turn for both views and both framing options.
  const turned = floorPoints.length > 0 && size.width / size.height > 1.45
    && floorExtents.maxY - floorExtents.minY > (floorExtents.maxX - floorExtents.minX) * 1.2;
  const at = ({ x, y, z }: Vec3) => {
    const u = turned ? y : x, v = turned ? x : -y;
    return volume ? projectFacilityPoint(u, v, z, 35, 30) : { x: u, y: v, depth: 0 };
  };
  const pointList = (points: Vec2[]) => points.map(p => `${p.x},${p.y}`).join(' ');
  const ends = route.endpoints.map(({ e, hall, endpoint }, index) => {
    const item = e && catalog.items.get(e.catalogId);
    const anchor = e && hall ? sitePoint(hall.origin, e.position, (e.elevation ?? 0) + (item?.dims.h ?? 0)) : undefined;
    return { letter: index === 0 ? 'A' : 'B', anchor, id: endpoint.equipmentId, port: endpoint.port,
      rack: e?.tag ?? (index === 0 ? row.fromRack : row.toRack) ?? endpoint.equipmentId, hall: hall?.name };
  });
  const anchors = ends.flatMap(end => end.anchor ? [{ ...end, point: at(end.anchor) }] : []);
  const endEquipment = new Set(anchors.map(end => end.id));
  const endBounds = anchors.flatMap(end => {
    const equipment = equipmentById.get(end.id);
    return equipment ? [...equipment.base, ...equipment.top].map(at) : [end.point];
  });
  const paths = route.segments.filter(segment => segment.points.length > 1);
  const routeBounds = [...endBounds, ...paths.flatMap(path => path.points.map(at))];
  const floorBounds = floorPoints.map(at);
  const focusRoute = frame === 'route' && routeBounds.length > 0;
  const bounds = focusRoute ? routeBounds : [...floorBounds, ...routeBounds];
  const { x, y, w, h, scale } = framePoints(bounds.length ? bounds : [{ x: 0, y: 0 }], size.width, size.height, focusRoute);
  const visible = (points: Vec2[]) => points.some(p => p.x >= x) && points.some(p => p.x <= x + w)
    && points.some(p => p.y >= y) && points.some(p => p.y <= y + h);
  const faces = layout.equipment.flatMap(e => {
    const top = e.top.map(at);
    if (!volume) return visible(top) ? [{ e, points: top, shade: 0, depth: 0 }] : [];
    const vertices = [...e.base.map(at), ...top];
    if (!visible(vertices)) return [];
    return [[4, 5, 6, 7], [1, 2, 6, 5], turned ? [3, 7, 6, 2] : [0, 1, 5, 4]].map((face, shade) => ({
      e, shade, points: face.map(i => vertices[i]), depth: face.reduce((sum, i) => sum + vertices[i].depth, 0) / 4,
    }));
  });
  if (volume) faces.sort((a, b) => a.depth - b.depth);

  const aisles = layout.aisles.map(aisle => ({ ...aisle, projected: aisle.points.map(at) })).filter(aisle => visible(aisle.projected));
  const trays = layout.trays.map(tray => ({ ...tray, projected: tray.points.map(at) })).filter(tray => visible(tray.projected));
  const [a, b] = anchors;
  const near = a && b && Math.hypot(b.point.x - a.point.x, b.point.y - a.point.y) * scale < 27;
  const type = catalog.cables.get(row.cableTypeId);
  const speed = row.speedGbps ?? type?.gbps;
  const legend = [
    [paths.length > 0, 'route', 'cabling.route.selected'],
    [paths.some(path => path.kind === 'site'), 'site', 'cabling.route.betweenHalls'],
    [trays.length > 0, 'tray', 'shell.overlay.trays'],
    [aisles.some(aisle => aisle.kind === 'hot-aisle'), 'hot-aisle', 'shell.camera.hotAisle'],
    [aisles.some(aisle => aisle.kind === 'cold-aisle'), 'cold-aisle', 'cabling.route.coldAisle'],
  ] as const;

  const idealMeters = 80 / scale;
  const powerOfTen = 10 ** Math.floor(Math.log10(idealMeters));
  const ruler = (idealMeters >= 5 * powerOfTen ? 5 : idealMeters >= 2 * powerOfTen ? 2 : 1) * powerOfTen;
  const rulerX = x + 14 / scale, rulerY = y + h - 16 / scale;
  const axes = turned ? { right: 'Y', vertical: 'X', sign: 1 } : { right: 'X', vertical: 'Y', sign: -1 };
  const axisX = x + w - 45 / scale, axisY = y + h - (turned ? 38 : 16) / scale;

  return <section data-keyscope="cable-review" className="optical-route-preview" aria-label={t('cabling.optical.preview')}>
    <div className="cable-heading">
      <div>
        <h3>{row.cableId}</h3>
        <p className="hint">{[type?.name ?? row.cableTypeId,
          speed ? `${num(speed)} Gb/s` : undefined,
          `${num(row.lengthM, 1)} m`].filter(Boolean).join(' · ')}</p>
      </div>
      {onShowPath && <button className="btn sm" data-ro-allow onClick={onShowPath}>{t('cabling.route.openViewer')}</button>}
    </div>
    <div className="cable-route-ends">
      {ends.map(end => <div key={end.letter}>
        <span className="cable-route-end-letter">{end.letter}</span>
        <div><strong>{end.rack}</strong> <code>{end.port}</code>{end.hall && <span>{end.hall}</span>}</div>
      </div>)}
    </div>
    <div className="cable-route-map">
      <div className="cable-route-toolbar" data-ro-allow>
        <div className="seg" role="group" aria-label={t('cabling.route.view')}>
          {(['plan', 'volume'] as const).map(mode => <button key={mode} className={view === mode ? 'on' : ''}
            aria-pressed={view === mode} onClick={() => setView(mode)}>{t(`cabling.route.${mode}`)}</button>)}
        </div>
        {routeBounds.length > 0 && floorBounds.length > 0 && <div className="seg" role="group" aria-label={t('cabling.route.frame')}>
          <button className={frame === 'route' ? 'on' : ''} aria-pressed={frame === 'route'} onClick={() => setFrame('route')}>{t('cabling.route.fit')}</button>
          <button className={frame === 'hall' ? 'on' : ''} aria-pressed={frame === 'hall'} onClick={() => setFrame('hall')}>{t(layout.floors.length > 1 ? 'cabling.route.halls' : 'cabling.route.hall')}</button>
        </div>}
      </div>
      <svg ref={svg} className="cable-route-canvas" viewBox={`${x} ${y} ${w} ${h}`} role="img" data-view={view} data-turned={turned || undefined}
        aria-label={t(`cabling.route.${view}`)} aria-describedby={descId}>
        {layout.floors.map(({ hall, rings }) => <path key={hall.id} className="cable-route-floor" fillRule="evenodd"
          d={rings.map(ring => `M ${pointList(ring.map(at))} Z`).join(' ')} vectorEffect="non-scaling-stroke"><title>{hall.name}</title></path>)}
        {aisles.map(aisle => <polygon key={aisle.id} className="cable-route-aisle" data-kind={aisle.kind}
          points={pointList(aisle.projected)} vectorEffect="non-scaling-stroke" />)}
        {!volume && trays.map(tray => <polyline key={tray.id} className="cable-route-tray"
          points={pointList(tray.projected)} vectorEffect="non-scaling-stroke" />)}
        {faces.map(({ e, points, shade }) => <polygon key={`${e.id}:${shade}`} className="cable-route-equipment" data-shade={shade}
          data-endpoint={endEquipment.has(e.id) || undefined} points={pointList(points)} vectorEffect="non-scaling-stroke"><title>{e.tag}</title></polygon>)}
        {volume && trays.map(tray => <polyline key={tray.id} className="cable-route-tray"
          points={pointList(tray.projected)} vectorEffect="non-scaling-stroke" />)}
        {paths.map((path, i) => {
          const points = pointList(path.points.map(at));
          return <g key={i} className="cable-route-line" data-kind={path.kind}>
            <polyline className="cable-route-halo" points={points} vectorEffect="non-scaling-stroke" />
            <polyline points={points} vectorEffect="non-scaling-stroke" />
          </g>;
        })}
        {anchors.map(({ point, letter, rack }, index) => {
          const offset = near ? ((index === 0) === (a.point.x <= b.point.x) ? -13 : 13) : 0;
          const badgeX = point.x + offset / scale, badgeY = point.y - (volume || near ? 15 / scale : 0);
          return <g key={letter} className="cable-route-marker" data-end={letter}>
            <title>{`${letter} · ${rack}`}</title>
            {(volume || near) && <line x1={point.x} y1={point.y} x2={badgeX} y2={badgeY} vectorEffect="non-scaling-stroke" />}
            <circle cx={badgeX} cy={badgeY} r={9 / scale} vectorEffect="non-scaling-stroke" />
            <text x={badgeX} y={badgeY} textAnchor="middle" dominantBaseline="central" fontSize={11 / scale}>{letter}</text>
          </g>;
        })}
        {!volume && bounds.length > 0 && <g className="cable-route-ruler" aria-hidden="true">
          <line x1={rulerX} y1={rulerY} x2={rulerX + ruler} y2={rulerY} vectorEffect="non-scaling-stroke" />
          <text x={rulerX} y={rulerY - 5 / scale} fontSize={11 / scale}>{num(ruler, 1)} m</text>
          <g transform={`translate(${axisX} ${axisY}) scale(${1 / scale})`}>
            <path d={`M 0,0 H 16 m -4,-3 l 4,3 -4,3 M 0,0 V ${axes.sign * 16} m -3,${axes.sign * -4} l 3,${axes.sign * 4} 3,${axes.sign * -4}`}
              vectorEffect="non-scaling-stroke" />
            <text x="21" y="3.5" fontSize="10">{axes.right}</text>
            <text x="-3" y={axes.sign * 20 + (turned ? 8 : 0)} fontSize="10">{axes.vertical}</text>
          </g>
        </g>}
      </svg>
      {legend.some(([shown]) => shown) && <ul className="cable-route-legend">
        {legend.map(([shown, kind, label]) => shown && <li key={kind}><span data-kind={kind} />{t(label)}</li>)}
      </ul>}
    </div>
    {(!paths.length || route.skipped.length > 0) && <p role="status" className="hint cable-route-warning"
      title={route.skipped.join(', ') || undefined}>{t(paths.length ? 'cabling.optical.incomplete' : 'cabling.route.unavailable')}</p>}
    <p className="hint" id={descId}>{t('cabling.optical.scope')}</p>
    <RackCableDetail key={row.connectionKey} project={project} analysis={analysis} row={row} />
  </section>;
}
