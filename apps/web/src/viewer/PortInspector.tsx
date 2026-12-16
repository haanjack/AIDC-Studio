import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useShallow } from 'zustand/react/shallow';
import * as THREE from 'three';
import { findCatalogItem, resolveCatalog, type EquipmentInstance, type Project, type ProjectAnalysis } from '@aidc/core';
import { useEnergy } from '../app/energy.ts';
import { useHydraulics } from '../app/hydraulics.ts';
import { useI18n } from '../i18n/index.ts';
import { isDesignOf, libraryCache, useApp } from '../store/appStore.ts';
import { equipmentMatrix } from './coords.ts';
import { cduReading, rackInspection, rackLinks, type CduSocket, type RackSocket } from './portInspection.ts';
import './portInspector.css';

export type PortChoice = { equipmentId: string; key: string; cableKey?: string };

/** Low-cost targets above the cabinets, including projecting flanges and individual hose take-offs. */
export function CduTargets({ sockets, choose }: { sockets: CduSocket[]; choose: (port: PortChoice) => void }) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const batch = mesh.current!;
    const matrix = new THREE.Matrix4();
    sockets.forEach(({ center, radius, hose }, i) => {
      const r = radius * (hose ? 1.32 : 1.45);
      matrix.makeScale(r, hose ? .06 : .11, r);
      matrix.setPosition(center.x, center.y + (hose ? .02 : -.021), center.z);
      batch.setMatrixAt(i, matrix);
    });
    batch.instanceMatrix.needsUpdate = true;
    batch.computeBoundingSphere();
  }, [sockets]);
  return <instancedMesh ref={mesh} args={[undefined, undefined, sockets.length]} name="cdu-port-targets"
    onClick={event => {
      if (event.instanceId == null || event.delta > 4 || event.button !== 0 || event.shiftKey || event.metaKey || event.ctrlKey) return;
      event.stopPropagation();
      const { equipmentId, key } = sockets[event.instanceId];
      choose({ equipmentId, key });
    }}>
    <cylinderGeometry args={[1, 1, 1, 12]} />
    <meshBasicMaterial colorWrite={false} depthWrite={false} />
  </instancedMesh>;
}

export function SocketMarker({ equipment, socket }: { equipment: EquipmentInstance; socket: RackSocket | CduSocket }) {
  const rack = 'lanes' in socket;
  const position = socket.center.clone();
  if (rack) position.applyMatrix4(equipmentMatrix(equipment.position.x, equipment.position.y, equipment.rotationDeg, equipment.elevation));
  const radius = rack ? Math.max(.013, socket.lanes[0].widthM * .78) : socket.radius * 1.53;
  const color = !rack && socket.port.direction==='return' ? '#ff8874' : '#58aaff';
  // Local task lighting follows the socket, outside the exported hall lighting rig.
  return <group position={position} rotation={[0,equipment.rotationDeg*Math.PI/180,0]}>
    <pointLight color="#f2f6ff" intensity={.14} distance={.90} decay={2}
      position={rack?[.14,.16,socket.rear?.32:-.32]:[.09,.35,.07]}/>
    <mesh rotation-x={rack?0:-Math.PI/2} raycast={() => null} renderOrder={100}>
      <ringGeometry args={[radius * .87, radius, 48]} />
      <meshBasicMaterial transparent opacity={.95} depthTest={false} depthWrite={false} side={THREE.DoubleSide} color={color} toneMapped={false} />
    </mesh>
  </group>;
}

function CoolantDetails({ project, socket }: { project: Project; socket: CduSocket }) {
  const { t, num } = useI18n();
  const { port, equipmentId, pipes } = socket;
  const equipment = project.equipment.find(e => e.id === equipmentId);
  const flange = !socket.hose && equipment && findCatalogItem(equipment.catalogId)?.cdu?.pipeConnections?.flangeDiameterMM;
  const { current, pending, libraryVersion, hallId } = useApp(useShallow(s => ({
    current: s.project, pending: s.analysisPending || !s.analysis, libraryVersion: s.libraryVersion, hallId: s.hallId,
  })));
  const hydraulic = useHydraulics();
  const energy = useEnergy();
  const primary = port.circuit === 'fws';
  const study = primary ? energy : hydraulic;
  const live = current === project && project.equipment.some(e => e.id === equipmentId && e.hallId === hallId);
  const valid = live && study.status === 'done' && study.sourceLibrary === libraryVersion && isDesignOf(project, study.source);
  const reading = cduReading(socket, hallId, valid && !primary ? hydraulic.result : null, valid && primary ? energy.result : null);
  const running = study.status === 'running';
  const solved = reading.flow != null && Number.isFinite(reading.flow);
  return <>
    <p>{t(`ports.${port.id}`)} · Ø {num(2 * socket.radius * 1000, 1)} mm</p>
    {port.capped && <p>{t('ports.capped')}</p>}
    {!!flange && <p>{t('ports.flange')} · Ø {num(flange, 1)} mm</p>}
    <div className="port-reading" role="status">
      <span>{t('ports.flow')}</span>
      <strong>{solved ? num(reading.flow!, 2) + ' L/min' : '—'}</strong>
    </div>
    {reading.offline && <p>{t('hydraulics.pipeStatus.offline-cdu')}</p>}
    {reading.converged === false && <p>{t('hydraulics.pipeStatus.unverified')}</p>}
    {valid && !primary && hydraulic.origin && <p>{t('energy.selectedOrigin', hydraulic.origin)}</p>}
    {study.status === 'stale' && <p>{t('ports.stale')}</p>}
    {study.status === 'error' && <p role="alert">{study.error}</p>}
    {primary && <p>{t('ports.equivalent')}</p>}
    {reading.equivalent && <p className="port-address">{reading.equivalent.id} · DN {reading.equivalent.dnMM} · {num(reading.equivalent.lengthM ?? NaN, 1)} m</p>}
    {!primary && !pipes.length && <p>{t('ports.noPipe')}</p>}
    {pipes.length > 0 && <div className="port-pipes">
      <span>{t('ports.pipe')}</span>
      {pipes.map(pipe => {
        const solvedPipe = valid && hydraulic.result?.pipes.find(p => p.runId === pipe.id);
        const text = pipe.id + ' · DN ' + (solvedPipe ? solvedPipe.segments[0]?.dnMM ?? pipe.dnMM : pipe.dnMM);
        return solvedPipe ? <button key={pipe.id} className="btn sm port-address" title={t('hydraulics.pipeRun')}
          onClick={() => hydraulic.show('flow', pipe.id)}>{text}</button> : <div key={pipe.id} className="port-address">{text}</div>;
      })}
    </div>}
    {live && !solved && (primary || !!pipes.length) && <button className="btn sm primary" disabled={running || (primary && pending)} onClick={study.run}>
      {t(primary ? running ? 'energy.running' : 'energy.run' : running ? 'hydraulics.running' : 'hydraulics.run')}
    </button>}
  </>;
}

type Inspection = ReturnType<typeof rackInspection>;
function NetworkDetails({ project, analysis, equipment, rack, socket, cableKey, choose }: {
  project: Project; analysis?: ProjectAnalysis | null; equipment: EquipmentInstance; rack: Inspection; socket: RackSocket;
  cableKey?: string; choose: (choice: PortChoice) => void;
}) {
  const { t, num } = useI18n();
  const pending = useApp(s => s.project === project && s.analysisPending);
  const libraryVersion = useApp(s => s.libraryVersion);
  const links = useMemo(() => analysis && !pending ? rackLinks(project, analysis, equipment.id, rack.map) : undefined,
    [project, analysis, equipment, rack, pending, libraryVersion]);
  const tags = useMemo(() => new Map(project.equipment.map(e => [e.id, e.tag || e.id])), [project.equipment]);
  const catalog = useMemo(() => resolveCatalog(project, libraryCache), [project, libraryVersion]);
  const { slot } = socket.device;
  const name = slot.catalogId && catalog.items.get(slot.catalogId)?.name;
  const first = socket.lanes[0];
  return <>
    <p>{name || slot.label} · {t(socket.rear ? 'ports.rear' : 'ports.front')}</p>
    <p>{first.form.toUpperCase()} · {t(`ports.role.${first.role}`)}{first.cage && ' · ' + first.cage}</p>
    {socket.lanes.map(lane => {
      const rows = links?.get(slot.uStart + ':' + lane.name);
      return <section className="port-lane" key={lane.name}>
        <div className="port-reading"><strong>{lane.name}</strong>{lane.portGbps != null && <span>{num(lane.portGbps, 2)} Gb/s</span>}</div>
        {rows?.length ? rows.map(({ row, local, peer }) => <div key={row.connectionKey + local.port}>
          <span>{t('ports.peer')}{rows.length>1 && ' · '+local.port}</span>
          <div className="port-address">{tags.get(peer.equipmentId) ?? peer.equipmentId} · {peer.port}</div>
          <p>{catalog.cables.get(row.cableTypeId)?.name || row.cableTypeId} · {num(row.lengthM, 2)} m
            {row.speedGbps != null && ' · ' + num(row.speedGbps, 2) + ' Gb/s'}</p>
          <button type="button" className="btn sm" data-port-cable aria-pressed={cableKey===row.connectionKey}
            onClick={()=>choose({equipmentId:equipment.id,key:socket.key,cableKey:cableKey===row.connectionKey?undefined:row.connectionKey})}>
            {t(cableKey===row.connectionKey?'ports.clearCable':'ports.showCable')}
          </button>
        </div>) : <p>{t(links ? 'ports.free' : 'ports.noPlan')}</p>}
      </section>;
    })}
    <small>{t('ports.layout')}</small>
  </>;
}

export function PortInspector({ project, analysis, equipment, rack, sockets, active, cableKey, choose, close }: {
  cableKey?: string;
  project: Project; analysis?: ProjectAnalysis | null; equipment: EquipmentInstance; rack?: Inspection;
  sockets: RackSocket[] | CduSocket[]; active?: RackSocket | CduSocket; choose: (choice: PortChoice) => void; close: () => void;
}) {
  const { t } = useI18n();
  useEffect(() => {
    if (!active) return;
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') close(); };
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, [active, close]);
  if (!sockets.length) return null;
  const open = (key: string) => choose({ equipmentId: equipment.id, key });
  if (!active) return <button data-ro-allow className="btn sm port-browse" onClick={() => open(sockets[0].key)}>{t('ports.inspect')}</button>;
  return <aside className="port-inspector" data-ro-allow aria-label={t('ports.inspect')} onPointerDown={e => e.stopPropagation()}>
    <div className="port-header"><strong>{equipment.tag || findCatalogItem(equipment.catalogId)?.name || equipment.id}</strong>
      <button className="btn sm ghost" onClick={close}>{t('shell.analysis.close')}</button>
    </div>
    <select value={active.key} aria-label={t('ports.inspect')} onChange={e => open(e.target.value)}>
      {sockets.map(s => <option key={s.key} value={s.key}>{'lanes' in s
        ? rack!.map.unit + s.device.slot.uStart + ' · ' + t(`rackconfig.inspection.${s.device.slot.category}`) + ' · ' + s.lanes.map(l => l.name).join(' / ')
        : t(`ports.${s.port.id}`) + (s.hose ? ' · ' + s.hose.id : '')}</option>)}
    </select>
    {'lanes' in active && rack ? <NetworkDetails project={project} analysis={analysis} equipment={equipment} rack={rack} socket={active}
      cableKey={cableKey} choose={choose} /> : null}
    {'port' in active && <CoolantDetails project={project} socket={active} />}
  </aside>;
}
