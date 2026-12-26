import { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  footprintRect, frontVector, regionContainsPoint, resolveCatalog,
  type Hall, type PerforatedFloorTile, type Project, type RaisedFloorSupply, type Rect,
} from '@aidc/core';
import { captureExperiment, type ThermalMetrics } from '@aidc/thermal';
import { fmt1, fmtInt, fmtPower } from '../app/format.ts';
import { solveThermalInWorker } from '../app/thermalExperiments.ts';
import { useT } from '../i18n/index.ts';
import { libraryCache, useApp } from '../store/appStore.ts';
import { DataTable, NumberField, SelectField } from '../ui/controls.tsx';
import './raisedFloor.css';

const tileKey = (tile: Pick<PerforatedFloorTile, 'column' | 'row'>) => `${tile.column}:${tile.row}`;
const tileLabel = (tile: Pick<PerforatedFloorTile, 'column' | 'row'>) => `${tile.column + 1} / ${tile.row + 1}`;
const placements = ['side', 'below'] as const;
type Placement = typeof placements[number];

function planEquipment(project: Project, hall: Hall) {
  const catalog = resolveCatalog(project, libraryCache);
  return project.equipment.filter(inst => inst.hallId === hall.id).flatMap(inst => {
    const item = catalog.items.get(inst.catalogId);
    if (!item || item.category === 'switch' || (inst.elevation ?? 0) > 0.3) return [];
    const rack = item.category.endsWith('-rack');
    const airKW = rack ? (item.power?.nameplateKW ?? 0) * (1 - (item.cooling?.liquidFraction ?? 0)) : 0;
    return [{
      id: inst.id, tag: inst.tag, front: frontVector(inst.rotationDeg),
      rack, airKW, airflow: rack ? item.cooling?.airflowM3s ?? airKW / 14.4 : 0,
      ...footprintRect(item.dims, inst.position, inst.rotationDeg),
    }];
  });
}

function newTiles(hall: Hall, equipment: ReturnType<typeof planEquipment>): PerforatedFloorTile[] {
  const size = hall.tileSize;
  if (!(size > 0)) return [];
  const tiles = new Map<string, PerforatedFloorTile>();
  const obstacles: Rect[] = [...equipment, ...hall.keepouts.map(k => k.rect)];
  for (const rack of equipment) {
    if (!rack.rack) continue;
    const wide = Math.abs(rack.front.y) > 0.5;
    const extent = wide ? rack.w : rack.d;
    const count = Math.ceil(extent / size);
    for (let i = 0; i < count; i++) {
      const along = (i + 0.5) * extent / count - extent / 2;
      // Try the nearest clear tile in front of each panel segment.
      for (const distance of [0.55, 1.05, 1.55]) {
        const x = rack.x + rack.w / 2 + (wide ? along : rack.front.x * (rack.w / 2 + size * distance));
        const y = rack.y + rack.d / 2 + (wide ? rack.front.y * (rack.d / 2 + size * distance) : along);
        const column = Math.floor(x / size), row = Math.floor(y / size);
        const center = { x: (column + 0.5) * size, y: (row + 0.5) * size };
        if (!regionContainsPoint(hall, center) || obstacles.some(o => center.x >= o.x && center.x < o.x + o.w && center.y >= o.y && center.y < o.y + o.d)) continue;
        const tile = { column, row, openFraction: 0.25 };
        tiles.set(tileKey(tile), tile);
        break;
      }
    }
  }
  return [...tiles.values()].sort((a, b) => a.row - b.row || a.column - b.column);
}

export function RaisedFloorPanel({
  hall, disabled, onComparing,
}: { hall: Hall; disabled: boolean; onComparing: (running: boolean) => void }) {
  const t = useT();
  const project = useApp(s => s.project);
  const libraryVersion = useApp(s => s.libraryVersion);
  const options = useApp(s => s.thermal.options);
  const current = useApp(s => s.thermal.status === 'done' ? s.thermal.metrics : null);
  const update = useApp(s => s.update);
  const setThermalOptions = useApp(s => s.setThermalOptions);
  const select = useApp(s => s.select);
  const cfg = hall.raisedFloorSupply;
  const equipment = useMemo(() => planEquipment(project, hall), [project, hall, libraryVersion]);
  const [selectedKey, setSelectedKey] = useState<string>();
  const [column, setColumn] = useState(1);
  const [row, setRow] = useState(1);
  const [viewPlacement, setViewPlacement] = useState<Placement>();
  const [compare, setCompare] = useState<{
    results?: Record<Placement, ThermalMetrics>; placement?: Placement; step?: number; error?: string;
  }>({});
  const abort = useRef<AbortController | null>(null);
  useEffect(() => {
    setCompare({});
    setViewPlacement(undefined);
    return () => { abort.current?.abort(); abort.current = null; onComparing(false); };
  }, [project, options, libraryVersion, onComparing]);
  const stopComparison = () => {
    abort.current?.abort();
    abort.current = null;
    onComparing(false);
    setCompare({});
  };

  const edit = (supply: RaisedFloorSupply | undefined, height = hall.raisedFloorHeight) => {
    const updated = update(draft => {
      const target = draft.halls.find(h => h.id === hall.id)!;
      target.raisedFloorHeight = height;
      target.raisedFloorSupply = supply;
    });
    if (updated) setThermalOptions({ raisedFloorPlacement: undefined, ...(supply ? { region: undefined } : {}) });
  };
  const patch = (values: Partial<RaisedFloorSupply>) => { if (cfg) edit({ ...cfg, ...values }); };
  const addTile = (c: number, r: number) => {
    if (!cfg || !(hall.tileSize > 0)) return;
    const candidate = { column: c - 1, row: r - 1, openFraction: 0.25 };
    const p = {
      x: Math.min(hall.width, (candidate.column + 1) * hall.tileSize) / 2 + candidate.column * hall.tileSize / 2,
      y: Math.min(hall.depth, (candidate.row + 1) * hall.tileSize) / 2 + candidate.row * hall.tileSize / 2,
    };
    if (!regionContainsPoint(hall, p)) return;
    const key = tileKey(candidate);
    setSelectedKey(key);
    if (!disabled && !compare.placement && !cfg.tiles.some(tile => tileKey(tile) === key)) patch({ tiles: [...cfg.tiles, candidate] });
  };
  const startComparison = async () => {
    if (abort.current) return;
    const controller = new AbortController();
    abort.current = controller;
    onComparing(true);
    let placement: Placement = 'side';
    try {
      const results = {} as Record<Placement, ThermalMetrics>;
      for (const variant of placements) {
        placement = variant;
        setCompare({ placement, step: 0 });
        const inputs = captureExperiment(project, { ...options, region: undefined, raisedFloorPlacement: placement }, libraryCache);
        const result = await solveThermalInWorker(inputs, controller.signal, m => setCompare({ placement, step: m.step }));
        if (controller.signal.aborted) return;
        results[placement] = result.metrics;
      }
      setCompare({ results });
    } catch (error) {
      if (!controller.signal.aborted) setCompare({ error: `${t(`cooling.floor.${placement}`)} · ${error instanceof Error ? error.message : String(error)}` });
    } finally {
      if (abort.current === controller) { abort.current = null; onComparing(false); }
    }
  };

  if (!cfg) return <details className="card raised-floor" data-raised-floor>
    <summary>{t('cooling.floor.title')}</summary>
    <p className="hint">{t('cooling.floor.intro')}</p>
    <button type="button" className="btn" disabled={disabled} onClick={() => {
      edit({
        placement: 'side', side: 'west', sideY: hall.depth / 2,
        belowOutlet: { x: hall.width / 2, y: hall.depth / 2 },
        airflowM3s: Math.max(2, Math.round(11 * equipment.reduce((sum, e) => sum + e.airflow, 0)) / 10),
        capacityKW: Math.max(40, Math.ceil(1.15 * equipment.reduce((sum, e) => sum + e.airKW, 0))),
        tiles: newTiles(hall, equipment),
      }, hall.raisedFloorHeight || 0.6);
    }}>{t('cooling.floor.enable')}</button>
  </details>;

  const selected = cfg.tiles.find(tile => tileKey(tile) === selectedKey);
  const side = compare.results?.side;
  const below = compare.results?.below;
  const single = !compare.results && current?.raisedFloor ? current : undefined;
  const sideResult = side ?? (single?.raisedFloor?.placement === 'side' ? single : undefined);
  const belowResult = below ?? (single?.raisedFloor?.placement === 'below' ? single : undefined);
  const mapPlacement = compare.results ? viewPlacement ?? cfg.placement : cfg.placement;
  const activeResult = (mapPlacement === 'side' ? sideResult : belowResult)?.raisedFloor;
  const airflowMax = [sideResult, belowResult].reduce((peak, m) =>
    m?.raisedFloor?.tiles.reduce((max, tile) => Math.max(max, tile.airflowM3s), peak) ?? peak, 0);
  const canEdit = !disabled && !compare.placement;
  const cols = Math.max(1, Math.ceil(hall.width / hall.tileSize)), rows = Math.max(1, Math.ceil(hall.depth / hall.tileSize));
  const rackRows = (side?.racks ?? []).flatMap(a => {
    const b = below?.racks.find(rack => rack.id === a.id);
    return b ? [{ a, b }] : [];
  });
  const sideTiles = new Map(sideResult?.raisedFloor?.tiles.map(tile => [tileKey(tile), tile]));
  const belowTiles = new Map(belowResult?.raisedFloor?.tiles.map(tile => [tileKey(tile), tile]));
  const tileResult = (tile?: NonNullable<ThermalMetrics['raisedFloor']>['tiles'][number]) =>
    !tile ? '–' : tile.blocked ? t('cooling.floor.blocked') : fmtInt(tile.airflowM3s * 1000);
  const flow = (m?: ThermalMetrics) => m?.raisedFloor?.tiles.reduce((total, tile) => total + tile.airflowM3s, 0) ?? 0;

  return <div className="card raised-floor" data-raised-floor>
    <h3>{t('cooling.floor.title')}</h3>
    <p className="hint">{t('cooling.floor.assumptions')}</p>
    <div className="fields-2">
      <SelectField label={t('cooling.floor.placement')} value={cfg.placement} disabled={!canEdit}
        options={placements.map(value => ({ value, label: t(`cooling.floor.${value}`) }))} onChange={placement => patch({ placement })} />
      <NumberField label={t('cooling.floor.height')} unit="m" min={0.05} step={0.05} value={hall.raisedFloorHeight}
        disabled={!canEdit} onChange={height => edit(cfg, height)} />
      <NumberField label={t('cooling.floor.flow')} unit="m³/s" min={0.05} step={0.1} value={cfg.airflowM3s} disabled={!canEdit} onChange={airflowM3s => patch({ airflowM3s })} />
      <NumberField label={t('cooling.floor.capacity')} unit="kW" min={0.1} value={cfg.capacityKW} disabled={!canEdit} onChange={capacityKW => patch({ capacityKW })} />
      <SelectField label={t('cooling.floor.wall')} value={cfg.side} disabled={!canEdit}
        options={(['west', 'east', 'both'] as const).map(value => ({ value, label: t(`cooling.floor.${value}`) }))} onChange={side => patch({ side })} />
      <NumberField label={t('cooling.floor.wallY')} unit="m" min={0} max={hall.depth} step={0.1} value={cfg.sideY} disabled={!canEdit} onChange={sideY => patch({ sideY })} />
      <NumberField label={t('cooling.floor.riserX')} unit="m" min={0} max={hall.width} step={0.1} value={cfg.belowOutlet.x} disabled={!canEdit} onChange={x => patch({ belowOutlet: { ...cfg.belowOutlet, x } })} />
      <NumberField label={t('cooling.floor.riserY')} unit="m" min={0} max={hall.depth} step={0.1} value={cfg.belowOutlet.y} disabled={!canEdit} onChange={y => patch({ belowOutlet: { ...cfg.belowOutlet, y } })} />
    </div>
    <p className="hint">{t('cooling.floor.planHint')}</p>
    {compare.results && <SelectField label={t('cooling.floor.mapResult')} value={mapPlacement}
      options={placements.map(value => ({ value, label: t(`cooling.floor.${value}`) }))} onChange={setViewPlacement} />}
    <FloorPlan hall={hall} supply={cfg} placement={mapPlacement} equipment={equipment} result={activeResult} maxFlow={airflowMax} selected={selectedKey}
      onTile={(c, r) => { setColumn(c); setRow(r); addTile(c, r); }} />
    <div className="fields-2">
      <NumberField label={t('cooling.floor.column')} min={1} max={cols} value={column} disabled={!canEdit} onChange={v => setColumn(Math.round(v))} />
      <NumberField label={t('cooling.floor.row')} min={1} max={rows} value={row} disabled={!canEdit} onChange={v => setRow(Math.round(v))} />
    </div>
    <div className="section-actions">
      <button type="button" className="btn" disabled={!canEdit || column > cols || row > rows} onClick={() => addTile(column, row)}>{t('cooling.floor.addTile')}</button>
      <button type="button" className="btn" disabled={!canEdit} onClick={() => {
        const tiles = new Map(newTiles(hall, equipment).map(tile => [tileKey(tile), tile]));
        for (const tile of cfg.tiles) tiles.set(tileKey(tile), tile);
        patch({ tiles: [...tiles.values()] });
      }}>{t('cooling.floor.autoTiles')}</button>
      <button type="button" className="btn" disabled={!canEdit} onClick={() => edit(undefined)}>{t('cooling.floor.disable')}</button>
    </div>
    {selected && <div className="fields-2 raised-floor-selection">
      <NumberField label={`${tileLabel(selected)} · ${t('cooling.floor.open')}`} unit="%" min={1} max={100} value={selected.openFraction * 100}
        disabled={!canEdit} onChange={v => patch({ tiles: cfg.tiles.map(tile => tileKey(tile) === selectedKey ? { ...tile, openFraction: v / 100 } : tile) })} />
      <button type="button" className="btn" disabled={!canEdit} onClick={() => patch({ tiles: cfg.tiles.filter(tile => tileKey(tile) !== selectedKey) })}>{t('cooling.floor.removeTile')}</button>
    </div>}
    <div className="section-actions" data-ro-allow>
      <button type="button" className="btn workflow-primary" disabled={disabled || !!compare.placement || !cfg.tiles.length}
        onClick={() => void startComparison()}>{t('cooling.floor.compare')}</button>
      {compare.placement && <><span role="status">{t('cooling.floor.progress', { placement: t(`cooling.floor.${compare.placement}`), step: compare.step ?? 0 })}</span>
        <button type="button" className="btn" onClick={stopComparison}>{t('cooling.cfd.stop')}</button></>}
    </div>
    {compare.error && <p role="alert">{compare.error}</p>}
    {side && below && <div className="raised-floor-results" data-raised-floor-results>
      {[side, below].map((m, i) => <div key={placements[i]}>
        <strong>{t(`cooling.floor.${placements[i]}`)}</strong>
        <p>{t('cooling.floor.summary', { max: fmt1(m.maxInletC), avg: fmt1(m.avgInletC), flow: fmt1(flow(m)) })}</p>
        <p className="hint">{t('cooling.floor.heatBalance', { heat: fmtPower(m.airHeatKW), removed: fmtPower(m.removedKW) })}</p>
        {!m.converged && <span className="hint">{t('cooling.floor.unconverged')}</span>}
      </div>)}
    </div>}
    <h4>{t('cooling.floor.tiles')}</h4>
    <DataTable rows={cfg.tiles} rowKey={tileKey} selectedKeys={selectedKey ? [selectedKey] : []} maxHeight={230}
      onRowClick={tile => setSelectedKey(tileKey(tile))}
      columns={[
        { key: 'tile', header: t('cooling.floor.tile'), render: tileLabel },
        { key: 'open', header: t('cooling.floor.open'), num: true, render: tile => `${fmtInt(tile.openFraction * 100)}%` },
        { key: 'side', header: `${t('cooling.floor.side')} · L/s`, num: true, render: tile => tileResult(sideTiles.get(tileKey(tile))), sortValue: tile => sideTiles.get(tileKey(tile))?.airflowM3s ?? -1 },
        { key: 'below', header: `${t('cooling.floor.below')} · L/s`, num: true, render: tile => tileResult(belowTiles.get(tileKey(tile))), sortValue: tile => belowTiles.get(tileKey(tile))?.airflowM3s ?? -1 },
      ]} />
    {!!rackRows.length && <>
      <h4>{t('cooling.floor.racks')}</h4>
      <DataTable rows={rackRows} rowKey={({ a }) => a.id} maxHeight={255} onRowClick={({ a }) => select(a.id)}
        columns={[
          { key: 'rack', header: t('cooling.floor.rack'), render: ({ a }) => a.tag },
          { key: 'side', header: `${t('cooling.floor.side')} · °C`, num: true, render: ({ a }) => `${fmt1(a.inletAvgC)} / ${fmt1(a.inletMaxC)}`, sortValue: ({ a }) => a.inletMaxC },
          { key: 'below', header: `${t('cooling.floor.below')} · °C`, num: true, render: ({ b }) => `${fmt1(b.inletAvgC)} / ${fmt1(b.inletMaxC)}`, sortValue: ({ b }) => b.inletMaxC },
          { key: 'delta', header: 'Δ max · °C', num: true, render: ({ a, b }) => fmt1(b.inletMaxC - a.inletMaxC), sortValue: ({ a, b }) => b.inletMaxC - a.inletMaxC },
        ]} />
    </>}
  </div>;
}

function FloorPlan({ hall, supply, placement, equipment, result, maxFlow, selected, onTile }: {
  hall: Hall; supply: RaisedFloorSupply; placement: Placement; equipment: ReturnType<typeof planEquipment>;
  result?: ThermalMetrics['raisedFloor']; maxFlow: number; selected?: string; onTile: (column: number, row: number) => void;
}) {
  const t = useT();
  const patternId = useId();
  const { width, depth, tileSize } = hall;
  const pad = Math.min(width, depth) * 0.08;
  const marker = Math.min(width, depth) * 0.035;
  const solved = new Map(result?.tiles.map(tile => [tileKey(tile), tile]));
  const sidePorts = [...(supply.side !== 'east' ? [0] : []), ...(supply.side !== 'west' ? [width] : [])];
  return <svg className="raised-floor-plan" viewBox={`${-pad} ${-pad} ${width + 2 * pad} ${depth + 2 * pad}`}
    role="img" aria-label={t('cooling.floor.plan')} onClick={e => {
      const ctm = e.currentTarget.getScreenCTM();
      if (!ctm) return;
      const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse());
      if (p.x >= 0 && p.x < width && p.y >= 0 && p.y < depth && regionContainsPoint(hall, p)) {
        onTile(1 + Math.floor(p.x / tileSize), 1 + Math.floor(p.y / tileSize));
      }
    }}>
    <defs>
      <pattern id={patternId} width={tileSize} height={tileSize} patternUnits="userSpaceOnUse">
        <rect width={tileSize} height={tileSize} fill="var(--surface-2)" />
        <path d={`M0 ${tileSize}V0H${tileSize}`} stroke="var(--grid)" fill="none" vectorEffect="non-scaling-stroke" />
      </pattern>
    </defs>
    <path className="floor-outline" fill={`url(#${patternId})`} d={[(hall.outline ?? [{ x: 0, y: 0 }, { x: width, y: 0 }, { x: width, y: depth }, { x: 0, y: depth }]), ...(hall.holes ?? [])]
      .map(ring => `M${ring.map(p => `${p.x},${p.y}`).join('L')}Z`).join(' ')} fillRule="evenodd" vectorEffect="non-scaling-stroke" />
    {equipment.map(e => <rect className="floor-equipment" key={e.id} x={e.x} y={e.y} width={e.w} height={e.d}><title>{e.tag}</title></rect>)}
    {supply.tiles.map(tile => {
      const key = tileKey(tile), m = solved.get(key);
      const x = tile.column * tileSize, y = tile.row * tileSize;
      return <rect key={key} className={`floor-tile${m?.blocked ? ' blocked' : ''}${key === selected ? ' selected' : ''}`}
        x={x} y={y} width={Math.max(0, Math.min(tileSize, width - x))} height={Math.max(0, Math.min(tileSize, depth - y))}
        fillOpacity={m && maxFlow > 0 && !m.blocked ? 0.25 + 0.75 * m.airflowM3s / maxFlow : 0.78} vectorEffect="non-scaling-stroke">
        <title>{tileLabel(tile)}{m && !m.blocked ? ` · ${fmtInt(m.airflowM3s * 1000)} L/s · ${fmt1(m.pressurePa)} Pa` : ''}</title>
      </rect>;
    })}
    {placement === 'side' ? sidePorts.map(x => <path className="floor-feed" key={x} vectorEffect="non-scaling-stroke"
      d={`M${x + (x ? pad * 0.8 : -pad * 0.8)},${supply.sideY}H${x + (x ? -marker : marker)}`}><title>{t('cooling.floor.side')}</title></path>)
      : <circle className="floor-feed" cx={supply.belowOutlet.x} cy={supply.belowOutlet.y} r={marker} vectorEffect="non-scaling-stroke"><title>{t('cooling.floor.below')}</title></circle>}
  </svg>;
}
