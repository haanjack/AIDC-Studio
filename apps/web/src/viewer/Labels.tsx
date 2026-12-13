import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import {useT} from '../i18n/index.ts';
import { useFrame } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import { findCatalogItem, footprintRect, scalableUnitMembership, type EquipmentInstance, type Hall } from '@aidc/core';
import { planToThree } from './coords.ts';
import { fmtNum } from '../app/format.ts';

interface PodLabel {
  key: string;
  name: string;
  x: number;
  y: number;
  z: number;
  racks: number;
  computeRacks: number;
  acceleratorRacks: number;
  acceleratorChips: number;
  kw: number;
  gpus: number;
  cooling: number;
  units: number;
}

/** Wall letter of a CRAH tag → label (polish v2 2차: rows-along-Y halls have N / S row-end walls; every non-W letter used to read "East"). */
const WALL_NAME: Record<string, string> = { N: 'North', S: 'South', E: 'East', W: 'West' };

/** Sparse pod / CRAH-group labels. Size follows camera distance (clamped); hidden when very close. */
export function Labels({ hall, items, selection=[], catalogKey }: { hall: Hall; items: EquipmentInstance[]; selection?:string[]; catalogKey?: unknown }) {
  const t=useT();
  const labels = useMemo(() => {
    const definitions=new Map<string,number>();
    for(const e of items){
      const member=scalableUnitMembership(e);
      if(member&&!definitions.has(member.definition)) definitions.set(member.definition,definitions.size+1);
    }
    const pods = new Map<string, Omit<PodLabel, 'key' | 'x' | 'y' | 'z'> & { minX: number; minY: number; maxX: number; maxY: number; h: number }>();
    for (const e of items) {
      const member=scalableUnitMembership(e);
      const key = member ? JSON.stringify([member.definition,member.instance]) : e.podId ?? (e.tag.startsWith('CRAH-') ? `crah-${e.tag[5]}` : null);
      if (!key) continue;
      const item = findCatalogItem(e.catalogId);
      if (!item) continue;
      const r = footprintRect(item.dims, e.position, e.rotationDeg);
      let p = pods.get(key);
      if (!p) {
        const podNumber = /^pod-(\d+)(?:-|$)/.exec(key)?.[1] ?? /^SU(\d+)(?:-|$)/i.exec(e.tag)?.[1];
        let name = e.tag.split('-')[0];
        if (member) {
          const number=String(member.instance).padStart(2,'0');
          name=t('shell.label.scalableUnit',{n:definitions.size>1?`${definitions.get(member.definition)}.${number}`:number});
        } else if (key.startsWith('pod-services') || key.startsWith('pod-network-core')) name=t('shell.label.services');
        else if (key.startsWith('crah-')) name=`CRAH ${WALL_NAME[key.slice(-1)] ?? key.slice(-1)}`;
        else if (podNumber) name=t('shell.label.pod',{n:podNumber.padStart(2,'0')});
        pods.set(key, (p = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity, racks: 0, computeRacks: 0, acceleratorRacks: 0, acceleratorChips: 0, kw: 0, gpus: 0, name, h: 0, cooling: 0, units: 0 }));
      }
      p.minX = Math.min(p.minX, r.x);
      p.minY = Math.min(p.minY, r.y);
      p.maxX = Math.max(p.maxX, r.x + r.w);
      p.maxY = Math.max(p.maxY, r.y + r.d);
      p.h = Math.max(p.h, item.dims.h);
      if (item.category.endsWith('rack')) p.racks++;
      const chips = item.compute?.gpus ?? 0;
      if (chips > 0) {
        if (typeof e.meta?.computeSlot === 'string') {
          p.acceleratorRacks++;
          p.acceleratorChips += chips;
        } else {
          p.computeRacks++;
          p.gpus += chips;
        }
      }
      p.kw += (item.power?.nameplateKW ?? 0) * (e.loadFactor ?? 1);
      if (key.startsWith('crah-')) {
        p.cooling += item.capacity?.coolingKW ?? 0;
        p.units++;
      }
    }
    const out: PodLabel[] = [];
    for (const [key, {minX, minY, maxX, maxY, h, ...p}] of pods) {
      out.push({ ...p, key, x: (minX + maxX) / 2, y: (minY + maxY) / 2, z: h + (key.startsWith('crah') ? 0.6 : 1.2) });
    }
    return out;
  }, [items, t, catalogKey]);

  const refs = useRef<(HTMLDivElement | null)[]>([]);
  const tmp = useMemo(() => new THREE.Vector3(), []);
  const selectedPods = useMemo(() => new Set(items.filter((e) => selection.includes(e.id)).map((e) => {
    const member = scalableUnitMembership(e);
    return member ? JSON.stringify([member.definition, member.instance]) : e.podId;
  })), [items, selection]);
  const positions = useMemo(() => labels.map((l) => planToThree(l.x, l.y, l.z)), [labels]);
  const viewDirty = useRef(true);
  const lastView = useRef(new Float64Array(14));
  useEffect(() => {
    viewDirty.current = true;
  }, [labels, selectedPods]);
  useFrame(({ camera, size }) => {
    const e = camera.matrixWorldInverse.elements;
    const p5 = camera.projectionMatrix.elements[5];
    let attached = 0;
    for (let i = 0; i < labels.length; i++) if (refs.current[i]) attached++;
    const prev = lastView.current;
    const same = !viewDirty.current
      && prev[0] === size.width && prev[1] === size.height && prev[2] === labels.length && prev[3] === attached
      && Math.abs(prev[4] - e[0]) < 1e-4 && Math.abs(prev[5] - e[1]) < 1e-4
      && Math.abs(prev[6] - e[4]) < 1e-4 && Math.abs(prev[7] - e[5]) < 1e-4
      && Math.abs(prev[8] - e[8]) < 1e-4 && Math.abs(prev[9] - e[9]) < 1e-4
      && Math.abs(prev[10] - e[12]) < 5e-3 && Math.abs(prev[11] - e[13]) < 5e-3 && Math.abs(prev[12] - e[14]) < 5e-3
      && Math.abs(prev[13] - p5) < 1e-4;
    if (same) return;
    viewDirty.current = false;
    prev[0] = size.width; prev[1] = size.height; prev[2] = labels.length; prev[3] = attached;
    prev[4] = e[0]; prev[5] = e[1]; prev[6] = e[4]; prev[7] = e[5]; prev[8] = e[8]; prev[9] = e[9];
    prev[10] = e[12]; prev[11] = e[13]; prev[12] = e[14]; prev[13] = p5;
    // Batch all DOM measurements before mutating styles to avoid forced synchronous reflow per label.
    const sizes = labels.map((_, index) => {
      const el = refs.current[index];
      return el ? { w: el.offsetWidth || 230, h: el.offsetHeight || 44 } : null;
    });
    const occupied: { x: number; y: number; w: number; h: number }[] = [];
    const projected = labels.map((label, index) => {
      tmp.copy(positions[index]);
      const distance = camera.position.distanceTo(tmp);
      tmp.project(camera);
      return { label, index, distance, x: (tmp.x + 1) * size.width / 2, y: (1 - tmp.y) * size.height / 2, z: tmp.z };
    }).sort((a, b) => Number(selectedPods.has(b.label.key)) - Number(selectedPods.has(a.label.key)) || Number(a.label.key.startsWith('crah')) - Number(b.label.key.startsWith('crah')) || a.distance - b.distance);
    for (const p of projected) {
      const el = refs.current[p.index];
      const measured = sizes[p.index];
      if (!el || !measured) continue;
      const rect = { x: p.x - measured.w / 2 - 6, y: p.y - measured.h / 2 - 4, w: measured.w + 12, h: measured.h + 8 };
      const hidden = p.z < -1 || p.z > 1 || p.distance < 6 || rect.x < 4 || rect.x + rect.w > size.width - 4 || rect.y < 70 || rect.y + rect.h > size.height - 4 || occupied.length >= 12 || occupied.some((r) => rect.x < r.x + r.w && rect.x + rect.w > r.x && rect.y < r.y + r.h && rect.y + rect.h > r.y);
      const nextVis = hidden ? 'hidden' : 'visible';
      if (el.style.visibility !== nextVis) el.style.visibility = nextVis;
      if (!hidden) occupied.push(rect);
    }
  });

  return (
    <group>
      {labels.map((l, i) => {
        const services = l.racks - l.computeRacks - l.acceleratorRacks;
        const rackTypes = [
          l.computeRacks > 0 && t('shell.label.computeRacks', { n: l.computeRacks }),
          l.acceleratorRacks > 0 && t('shell.label.acceleratorRacks', { n: l.acceleratorRacks }),
          services > 0 && t(l.computeRacks || l.acceleratorRacks ? 'shell.label.otherRacks' : 'shell.label.serviceRacks', { n: services }),
        ].filter(Boolean).join(' + ');
        const power = l.kw >= 1000 ? `${(l.kw / 1000).toFixed(2)} MW` : `${Math.round(l.kw)} kW`;
        const details = [
          rackTypes,
          l.gpus > 0 && `${fmtNum(l.gpus)} GPU`,
          l.acceleratorChips > 0 && t('shell.label.acceleratorChips', { n: fmtNum(l.acceleratorChips) }),
          power,
        ].filter(Boolean).join(' · ');
        return (
        <Html key={l.key} position={positions[i]} center zIndexRange={[2, 0]} style={{ pointerEvents: 'none' }}>
          <div
            data-hall-group-label={l.name}
            ref={(el) => {
              refs.current[i] = el;
            }}
            style={{
              background: 'var(--floating-bg)',
              borderLeft: `3px solid ${l.key.startsWith('crah') ? '#5fc3e8' : '#4fb477'}`,
              color: 'var(--text-primary)',
              padding: '4px 8px',
              borderRadius: 'var(--radius-sm)',
              font: '600 13px/1.25 system-ui, sans-serif',
              whiteSpace: 'nowrap',
              letterSpacing: 0.2,
              transition: 'opacity 150ms',
            }}
          >
            {l.name}
            <div style={{ fontWeight: 400, fontSize: 11, opacity: 0.8 }}>
              {l.cooling > 0
                ? `${t('shell.label.cooling',{n:l.units})} · ${l.cooling >= 1000 ? `${(l.cooling / 1000).toFixed(2)} MW` : `${Math.round(l.cooling)} kW`}`
                : details}
            </div>
          </div>
        </Html>
        );
      })}
      <Html position={planToThree(0.2, -0.6, 0.05)} zIndexRange={[2, 0]} style={{ pointerEvents: 'none' }}>
        <div style={{
          background: 'var(--floating-bg)', color: 'var(--text-primary)', borderRadius: 'var(--radius-sm)',
          padding: '4px 8px', font: '600 14px var(--font)', whiteSpace: 'nowrap',
        }}>
          {hall.name} · {hall.width.toFixed(1)} × {hall.depth.toFixed(1)} m
        </div>
      </Html>
    </group>
  );
}
