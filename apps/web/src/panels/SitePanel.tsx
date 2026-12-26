import { PanelTabs } from '../ui/PanelTabs.tsx';
import { SpaceWorkspace } from './SpaceWorkspace.tsx';
import { HallHeightPanel } from './HallHeightPanel.tsx';
import { FacilityAssetsWorkspace } from './FacilityAssetsWorkspace.tsx';
import { regionArea } from '@aidc/core';
import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import type { GrowthPattern, Hall, Keepout, PowerProfile, Site, UtilityFeed } from '@aidc/core';
import { projectGrowth, useApp } from '../store/appStore.ts';
import { fmt2, fmtDate, fmtInt, fmtPct, fmtPower } from '../app/format.ts';
import { DataTable, Meter, NumberField, Section, Select, SelectField, Stat, TextField } from '../ui/controls.tsx';
import { Term } from '../ui/Term.tsx';

import { Icon } from '../ui/icons.tsx';
import { useT } from '../i18n/index.ts';
import { HallMenu } from '../ui/HallMenu.tsx';
// v2-2 project management: project name (rename) · client · description · Save as new project…
import { ProjectIdentitySection } from '../ui/ProjectMenu.tsx';
// stream E (P5, proposal §6.1): standards profile selector (project default)
import { ProjectStandardsSection } from '../ui/StandardsProfile.tsx';
import {PlanningContext} from '../planning/PlanningContext.tsx';

const SiteSceneEditor=lazy(()=>import('./SiteSceneEditor.tsx').then(m=>({default:m.SiteSceneEditor})));

export function SitePanel() {
  const t = useT();
  const [tab, setTab] = useState('spaces');
  const tabs = [
    { value: 'settings', label: t('facility.tab.settings') },
    { value: 'spaces', label: t('facility.tab.spaces') },
    { value: 'assets', label: t('facility.tab.assets') },
    { value: 'scene', label: t('workflow.integration.site.title') },
  ];
  useEffect(() => { useApp.getState().setPanelWide(true); }, []);
  return <PanelTabs headerClassName="workspace-sticky-header site-workspace-header" label={t('facility.tabs')}
    value={tab} options={tabs} onChange={value => {
      setTab(value);
      if (value !== 'settings') useApp.getState().setPanelWide(true);
    }} header={tab === 'settings' ? <SiteSettingsNavigation /> : undefined}>
    {tab === 'scene' && <Suspense fallback={null}><SiteSceneEditor /></Suspense>}
    {tab === 'spaces' && <SpaceWorkspace />}
    {tab === 'assets' && <FacilityAssetsWorkspace onOpenSpaces={() => setTab('spaces')} />}
    {tab === 'settings' && <SiteSettings />}
  </PanelTabs>;
}

function SiteSettingsNavigation() {
  const t = useT();
  const sections = [
    { id: 'site-hall-settings', label: t('site.hall.settings') },
    { id: 'site-shared-conditions', label: t('site.section.site') },
    { id: 'site-utility-feeds', label: t('site.feeds.title') },
    { id: 'site-standards', label: t('site.reference.standards') },
    { id: 'site-project', label: t('site.reference.project') },
  ];
  const label = t('site.settings.jump');

  return <details className="site-settings-jump" data-ro-allow
    onBlur={event => {
      if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
    }}
    onKeyDown={event => {
      if (event.key !== 'Escape' || !event.currentTarget.open) return;
      event.preventDefault();
      event.stopPropagation();
      event.currentTarget.open = false;
      event.currentTarget.querySelector('summary')?.focus();
    }}>
    <summary className="btn ghost sm">{label}</summary>
    <nav aria-label={label}>
      {sections.map(({ id, label }) => <a key={id} href={`#${id}`} onClick={event => {
        if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
        const target = document.getElementById(id);
        const header = event.currentTarget.closest('.site-workspace-header');
        const panel = header?.closest('.panel-body');
        if (!target || !header || !panel) return;
        event.preventDefault();
        const menu = event.currentTarget.closest('details');
        if (menu) menu.open = false;

        const panelTop = panel.getBoundingClientRect().top;
        const stickyHeight = getComputedStyle(header).position === 'sticky' ? header.getBoundingClientRect().height : 0;
        panel.scrollTop += target.getBoundingClientRect().top - panelTop - stickyHeight - 8;
        if (target instanceof HTMLDetailsElement) {
          target.open = true;
          target.querySelector('summary')?.focus({ preventScroll: true });
        } else {
          target.focus({ preventScroll: true });
        }
      }}>{label}</a>)}
    </nav>
  </details>;
}

function SiteSettings() {
  const project = useApp((s) => s.project);
  const analysis = useApp((s) => s.analysis);
  const update = useApp((s) => s.update);
  const setGrowth = useApp((s) => s.setGrowth);
  const hallId = useApp((s) => s.hallId);
  const setHall = useApp((s) => s.setHall);
  const site = project.site;
  const hall = project.halls.find((h) => h.id === hallId) ?? project.halls[0];
  const t = useT();
  const GROWTH_OPTIONS = useMemo<{ value: GrowthPattern; label: string }[]>(() => [
    { value: 'phased', label: t('site.growth.phased') },
    { value: 'single-build', label: t('site.growth.singleBuild') },
  ], [t]);
  const POWER_PROFILE_OPTIONS = useMemo<{ value: PowerProfile; label: string }[]>(() => [
    { value: 'iec', label: t('site.profile.iec') }, { value: 'nec', label: 'NEC 480 V' }, { value: 'kr', label: 'KR 22.9 kV · 415 V (KEPCO · KEC)' },
  ], [t]);
  const TIER_OPTIONS = useMemo<{ value: '' | NonNullable<Site['targetTier']>; label: string }[]>(() => [
    { value: '', label: t('site.tier.unset') }, { value: 'I', label: 'I' }, { value: 'II', label: 'II' }, { value: 'III', label: 'III' }, { value: 'IV', label: 'IV' },
  ], [t]);

  const setSite = <K extends keyof typeof site>(k: K, v: (typeof site)[K]) => update((d) => { d.site[k] = v; });
  const setClimate = (k: keyof typeof site.climate, v: number) => update((d) => { d.site.climate[k] = v; });
  const setFeed = (id: string, patch: Partial<UtilityFeed>) => update((d) => { const f = d.site.utility.find((x) => x.id === id); if (f) Object.assign(f, patch); });
  const setHallField = <K extends keyof Hall>(k: K, v: Hall[K]) => update((d) => { const h = d.halls.find((x) => x.id === hall.id); if (h) h[k] = v; });
  // A facility input of zero is "unspecified": the key goes, and so does the object once it holds nothing.
  const setFacility = <K extends keyof NonNullable<Hall['facility']>>(k: K, v: number) => update((d) => {
    const h = d.halls.find((x) => x.id === hall.id);
    if (!h) return;
    const { [k]: _cleared, ...rest } = h.facility ?? {};
    h.facility = v > 0 ? { ...rest, [k]: v } : Object.keys(rest).length ? rest : undefined;
  });

  const p = analysis?.power;
  const ratio = p && p.utilityAvailableMVA > 0 ? p.utilityRequiredMVA / p.utilityAvailableMVA : 0;
  const space = analysis?.space.find((s) => s.hallId === hall.id);
  const hallPower = analysis?.power.perHall.find((h) => h.hallId === hall.id);

  return (
    <div className="site-settings">
      <Section title={t('site.hall.settings')} id="site-hall-settings">
        <p className="task-help">{t('site.task.hall')}</p>
        <div className="card" data-task-primary="site">
          <h3>{hall.name}</h3>
          <div className="fields-2">
            <div>
              <HallNameField hall={hall} halls={project.halls} />
              <NumberField label={t('site.hall.width')} unit="m" min={1} step={0.6} value={hall.width} onChange={(v) => setHallField('width', v)} />
              <NumberField label={t('site.hall.depth')} unit="m" min={1} step={0.6} value={hall.depth} onChange={(v) => setHallField('depth', v)} />
              <NumberField label={t('site.hall.clearHeight')} unit="m" min={1} step={0.1} value={hall.clearHeight} onChange={(v) => setHallField('clearHeight', v)} />
              <NumberField label={t('site.hall.plenum')} unit="m" min={0} step={0.1} value={hall.ceilingPlenumHeight} onChange={(v) => setHallField('ceilingPlenumHeight', v)} />
              <NumberField label={<Term id="raised-floor">{t('site.hall.raisedFloor')}</Term>} unit="m" min={0} step={0.1} value={hall.raisedFloorHeight} onChange={(v) => setHallField('raisedFloorHeight', v)} />
            </div>
            <div>
              <NumberField label={<Term id="floor-load">{t('site.hall.floorLoad')}</Term>} unit="kg/m²" min={0} step={50} value={hall.floorLoadingKgPerM2} onChange={(v) => setHallField('floorLoadingKgPerM2', v)} />
              <NumberField label={<Term id="it-power-budget">{t('site.hall.itBudget')}</Term>} unit="kW" min={0} step={100} value={hall.itPowerBudgetKW} onChange={(v) => setHallField('itPowerBudgetKW', v)} hint={t('site.hall.itBudgetHint')} />
              <NumberField label={t('site.hall.facilitySupply')} emptyValue={0} unit="kW" min={0} step={1000} value={hall.facilityPowerBudgetKW??0} onChange={v=>setHallField('facilityPowerBudgetKW',v>0?v:undefined)} hint={t('site.hall.facilitySupplyHint')} />
              <NumberField label={<Term id="cooling-budget">{t('site.hall.liquidBudget')}</Term>} unit="kW" min={0} step={100} value={hall.liquidCoolingBudgetKW} onChange={(v) => setHallField('liquidCoolingBudgetKW', v)} />
              <NumberField label={t('site.hall.airBudget')} unit="kW" min={0} step={100} value={hall.airCoolingBudgetKW} onChange={(v) => setHallField('airCoolingBudgetKW', v)} />
              <NumberField label={<Term id="tray">{t('site.hall.trayHeight')}</Term>} unit="m" min={0.1} step={0.1} value={hall.trayHeight} onChange={(v) => setHallField('trayHeight', v)} />
              <NumberField label={t('site.hall.grid')} unit="m" min={0.1} step={0.1} value={hall.tileSize} onChange={(v) => setHallField('tileSize', Math.max(0.1, v))} />
            </div>
          </div>
          {space && (
            <div className="grid-4" style={{ marginTop: 10 }}>
              <Stat label={t('site.hall.stat.area')} value={`${fmtInt(space.areaM2)} m²`} delta={t('site.hall.stat.occupied', { v: fmtInt(space.occupiedM2) })} />
              <Stat label={t('site.hall.stat.utilization')} value={fmtPct(space.whiteSpaceUtilization)} delta={t('site.hall.stat.inclClearances')} />
              <Stat label={t('site.hall.stat.density')} value={`${fmt2(space.itDensityKWPerM2)} kW/m²`} delta={`GPU ${fmtInt(space.gpuCount)}`} />
              <Stat label={t('site.hall.stat.maxFloorLoad')} value={`${fmtInt(space.maxFloorLoadKgPerM2)}`} delta={t('site.hall.stat.allowed', { v: fmtInt(hall.floorLoadingKgPerM2) })} />
            </div>
          )}
          {hallPower && (
            <div style={{ marginTop: 10 }}>
              <div className="row"><span className="grow secondary">{t('site.hall.itPower')}</span><span className="nowrap">{fmtPower(hallPower.itKW)} / {fmtPower(hallPower.budgetKW)}</span></div>
              <Meter ratio={hallPower.utilization} />
            </div>
          )}
          <div data-site-facility-inputs style={{ marginTop: 12 }}>
            <p className="secondary">{t('site.hall.facilityInputs')}</p>
            <p className="hint">{t('site.hall.facilityInputsHint')}</p>
            <div className="fields-2">
              <NumberField label={t('site.hall.generatorAcceptance')} emptyValue={0} unit="s" min={0} step={1} value={hall.facility?.generatorAcceptanceS ?? 0} onChange={(v) => setFacility('generatorAcceptanceS', v)} hint={t('site.hall.generatorAcceptanceHint')} />
              <NumberField label={t('site.hall.shelfAirflow')} emptyValue={0} unit="LFM" min={0} step={50} value={hall.facility?.shelfAirflowLFM ?? 0} onChange={(v) => setFacility('shelfAirflowLFM', v)} hint={t('site.hall.shelfAirflowHint')} />
              <NumberField label={t('site.hall.manifoldPressure')} emptyValue={0} unit="psig" min={0} step={5} value={hall.facility?.tcsManifoldPsig ?? 0} onChange={(v) => setFacility('tcsManifoldPsig', v)} hint={t('site.hall.manifoldPressureHint')} />
            </div>
          </div>
        </div>

        <HallHeightPanel project={project} hall={hall} analysis={analysis} />
        <div className="row" style={{ margin: '12px 0 6px' }}>
          <span className="secondary"><Term id="keepout">{t('site.keepouts.title')}</Term></span>
          <span className="grow" />
          <button className="btn sm" onClick={() => update((d) => {
            d.halls.find((h) => h.id === hall.id)!.keepouts.push({ id: `ko-${Date.now().toString(36)}`, kind: 'column', rect: { x: hall.width / 2, y: hall.depth / 2, w: 0.6, d: 0.6 }, label: 'Column' });
          })}><Icon name="plus" size={13} />{t('site.keepouts.add')}</button>
        </div>
        <DataTable
          columns={[
            { key: 'k', header: t('site.keepouts.col.kind'), render: (k: Keepout) => (
              <Select value={k.kind} options={(['column', 'door', 'egress', 'ramp', 'shaft', 'other'] as const).map((v) => ({ value: v, label: v }))}
                onChange={(v) => update((d) => { const target = d.halls.find((h) => h.id === hall.id)?.keepouts.find((x) => x.id === k.id); if (target) target.kind = v; })} />
            ) },
            ...(['x', 'y', 'w', 'd'] as const).map((f) => ({
              key: f, header: f.toUpperCase(), num: true,
              render: (k: Keepout) => <input key={`${k.id}-${f}-${k.rect[f]}`} type="number" step={0.1} style={{ width: 64 }} defaultValue={k.rect[f]} onBlur={(e) => {
                const raw = e.target.value.trim();
                const next = Number(raw);
                if (!raw || !Number.isFinite(next) || ((f === 'w' || f === 'd') && next < 0)) {
                  e.target.value = String(k.rect[f]);
                  return;
                }
                if (next === k.rect[f]) return;
                update((d) => { const target = d.halls.find((h) => h.id === hall.id)?.keepouts.find((x) => x.id === k.id); if (target) target.rect[f] = next; });
              }} />,
            })),
            { key: 'l', header: t('site.keepouts.col.label'), render: (k: Keepout) => k.label ?? '' },
            { key: 'del', header: '', render: (k: Keepout) => <button className="btn ghost sm" onClick={() => update((d) => { const h = d.halls.find((x) => x.id === hall.id)!; h.keepouts = h.keepouts.filter((x) => x.id !== k.id); })}><Icon name="trash" size={13} /></button> },
          ]}
          rows={hall.keepouts}
          rowKey={(k) => k.id}
        />
        <p className="hint">{t('site.keepouts.availableFrom', { list: site.utility.map((f) => `${f.name} ${fmtDate(f.availableFrom)}`).join(' · ') })}</p>
      </Section>
      <div id="site-shared-conditions" tabIndex={-1}>
      <PlanningContext compact />
      <Section title={t('site.section.site')}>
        <p className="task-help">{t('site.task.shared')}</p>
        <div className="fields-2">
          <div>
            <TextField label={t('site.field.name')} value={site.name} onChange={(v) => setSite('name', v)} />
            <TextField label={t('site.field.location')} value={site.location} onChange={(v) => setSite('location', v)} />
            <NumberField label={t('site.field.elevation')} unit="m" value={site.elevationM} onChange={(v) => setSite('elevationM', v)} />
            <NumberField label={t('site.field.electricityPrice')} unit="$/kWh" step={0.005} value={site.electricityUSDPerKWh} onChange={(v) => setSite('electricityUSDPerKWh', v)} />
            <NumberField label={t('site.field.carbon')} unit="kg/kWh" step={0.01} value={site.carbonKgPerKWh} onChange={(v) => setSite('carbonKgPerKWh', v)} />
          </div>
          <div>
            <NumberField label={t('site.field.dryBulb')} unit="°C" step={0.1} value={site.climate.designDryBulbC} onChange={(v) => setClimate('designDryBulbC', v)} hint={t('site.field.dryBulbHint')} />
            <NumberField label={t('site.field.wetBulb')} unit="°C" step={0.1} value={site.climate.designWetBulbC} onChange={(v) => setClimate('designWetBulbC', v)} />
            <NumberField label={t('site.field.annualMean')} unit="°C" step={0.1} value={site.climate.annualMeanC} onChange={(v) => setClimate('annualMeanC', v)} />
            <NumberField label={<Term id="economizer">{t('site.field.economizerHours')}</Term>} unit={t('site.field.hoursPerYearUnit')} step={100} value={site.climate.economizerHours} onChange={(v) => setClimate('economizerHours', v)} />
            <NumberField label={t('site.field.waterPrice')} unit="$/m³" step={0.1} value={site.waterUSDPerM3} onChange={(v) => setSite('waterUSDPerM3', v)} />
          </div>
        </div>
        <div className="fields-2">
          <div>
            <SelectField label={<Term id="growth">{t('site.field.growth')}</Term>} value={projectGrowth(project)} options={GROWTH_OPTIONS} onChange={(v) => setGrowth(v)} hint={t('site.field.growthHint')} />
          </div>
          <div>
            <SelectField label={<Term id="power-profile">{t('site.field.powerProfile')}</Term>} value={site.powerProfile ?? 'iec'} options={POWER_PROFILE_OPTIONS} onChange={(v) => setSite('powerProfile', v)} hint={t('site.field.powerProfileHint')} />
            {/* backlog T1a (DECISIONS-v2-2 §H): Site.targetTier drives the side-by-side electrical-room severity (info, warning at IV) */}
            <SelectField label={t('site.field.targetTier')} value={site.targetTier ?? ''} options={TIER_OPTIONS} onChange={(v) => update((d) => { if (v) d.site.targetTier = v; else delete d.site.targetTier; })} hint={t('site.field.targetTierHint')} />
          </div>
        </div>
      </Section>
      </div>


      <Section
        title={t('site.feeds.title')}
        id="site-utility-feeds"
        actions={
          <button className="btn sm" onClick={() => update((d) => {
            d.site.utility.push({ id: `feed-${Date.now().toString(36)}`, name: `Feed ${String.fromCharCode(65 + d.site.utility.length)}`, voltageKV: 154, capacityMVA: 40, substation: 'New S/S', availableFrom: d.schedule.projectStart });
          })}><Icon name="plus" size={13} />{t('site.feeds.add')}</button>
        }
      >
        {p && (
          <div className="card" style={{ marginBottom: 10 }}>
            <div className="grid-3">
              <Stat label={t('site.feeds.required')} value={`${fmt2(p.utilityRequiredMVA)} MVA`} delta={t('site.feeds.facilityLoad', { v: fmtPower(p.facilityKW) })} />
              <Stat label={<Term id="n-1-feed">{t('site.feeds.available')}</Term>} value={`${fmt2(p.utilityAvailableMVA)} MVA`} delta={t('site.feeds.count', { n: site.utility.length })} />
              <Stat label={t('site.feeds.headroom')} value={`${fmt2(p.utilityAvailableMVA - p.utilityRequiredMVA)} MVA`} delta={t('site.feeds.utilization', { v: fmtPct(ratio) })} />
            </div>
            <div style={{ marginTop: 8 }}><Meter ratio={ratio} /></div>
          </div>
        )}
        <DataTable
          columns={[
            { key: 'name', header: t('site.feeds.col.name'), render: (f: UtilityFeed) => <input key={`${f.id}-name-${f.name}`} type="text" defaultValue={f.name} onBlur={(e) => e.target.value !== f.name && setFeed(f.id, { name: e.target.value })} /> },
            { key: 'status', header: t('planning.feedStatus'), render: (f) => <select aria-label={`${f.name} · ${t('planning.feedStatus')}`} value={f.status??'assumed'} onChange={e=>setFeed(f.id,{status:e.target.value as UtilityFeed['status']})}>{['assumed','confirmed','proposed'].map(status=><option key={status} value={status}>{t(`planning.status.${status}`)}</option>)}</select> },
            { key: 'kv', header: 'kV', num: true, render: (f) => <input key={`${f.id}-kv-${f.voltageKV}`} type="number" style={{ width: 70 }} defaultValue={f.voltageKV} onBlur={(e) => { const raw = e.target.value.trim(); const n = Number(raw); if (!raw || !Number.isFinite(n) || n <= 0) { e.target.value = String(f.voltageKV); return; } if (n !== f.voltageKV) setFeed(f.id, { voltageKV: n }); }} /> },
            { key: 'mva', header: 'MVA', num: true, render: (f) => <input key={`${f.id}-mva-${f.capacityMVA}`} type="number" style={{ width: 70 }} defaultValue={f.capacityMVA} onBlur={(e) => { const raw = e.target.value.trim(); const n = Number(raw); if (!raw || !Number.isFinite(n) || n < 0) { e.target.value = String(f.capacityMVA); return; } if (n !== f.capacityMVA) setFeed(f.id, { capacityMVA: n }); }} /> },
            { key: 'ss', header: t('site.feeds.col.substation'), render: (f) => <input key={`${f.id}-ss-${f.substation}`} type="text" defaultValue={f.substation} onBlur={(e) => e.target.value !== f.substation && setFeed(f.id, { substation: e.target.value })} /> },
            { key: 'from', header: t('site.feeds.col.availableFrom'), render: (f) => <input type="date" value={f.availableFrom} onChange={(e) => setFeed(f.id, { availableFrom: e.target.value })} /> },
            { key: 'source', header: t('planning.source'), render: (f) => <input key={`${f.id}-src-${f.source??''}`} type="text" aria-label={`${f.name} · ${t('planning.source')}`} defaultValue={f.source??''} onBlur={e=>e.target.value!==(f.source??'')&&setFeed(f.id,{source:e.target.value})}/> },
            { key: 'x', header: '', render: (f) => <button className="btn ghost sm" title={t('site.feeds.delete')} onClick={() => update((d) => { d.site.utility = d.site.utility.filter((x) => x.id !== f.id); })}><Icon name="trash" size={13} /></button> },
          ]}
          rows={site.utility}
          rowKey={(f) => f.id}
        />
        <p className="hint">{t('site.feeds.hint')}</p>
      </Section>


      <details className="task-reference" data-site-hall-comparison>
        <summary>{t('site.halls.compare')}</summary>
        <DataTable
          columns={[
            { key: 'n', header: t('site.halls.col.hall'), render: (h: Hall) => h.name },
            { key: 'a', header: t('site.halls.col.area'), num: true, render: (h) => `${fmtInt(regionArea(h))} m²` },
            { key: 'r', header: t('site.halls.col.racks'), num: true, render: (h) => fmtInt(analysis?.space.find((s) => s.hallId === h.id)?.rackCount) },
            { key: 'it', header: t('site.halls.col.itUsedBudget'), num: true, render: (h) => { const ph = analysis?.power.perHall.find((x) => x.hallId === h.id); return `${fmtPower(ph?.itKW)} / ${fmtPower(h.itPowerBudgetKW)}`; } },
            { key: 'u', header: t('site.halls.col.utilization'), render: (h) => { const ph = analysis?.power.perHall.find((x) => x.hallId === h.id); return <div style={{ minWidth: 80 }}><Meter ratio={ph?.utilization ?? 0} /></div>; } },
            { key: 'm', header: t('halls.col.actions'), render: (h) => <HallMenu hallId={h.id} /> },
          ]}
          rows={project.halls}
          rowKey={(h) => h.id}
          selectedKeys={[hall.id]}
          onRowClick={(h) => setHall(h.id)}
        />
      </details>
      <details className="task-reference" id="site-standards">
        <summary>{t('site.reference.standards')}</summary>
        <ProjectStandardsSection />
      </details>
      <details className="task-reference" id="site-project">
        <summary>{t('site.reference.project')}</summary>
        <ProjectIdentitySection />
      </details>

    </div>
  );
}

/** backlog T3 (6): the hall-card name field applies the rename dialog's rules — trimmed, not blank, not used by another hall (case-insensitive);
 *  an invalid name is shown with an error and not saved (Escape restores the current name). Valid names go through `renameHall` (one undo step). */
function HallNameField({ hall, halls }: { hall: Hall; halls: Hall[] }) {
  const t = useT();
  const renameHall = useApp((s) => s.renameHall);
  const [text, setText] = useState(hall.name);
  useEffect(() => setText(hall.name), [hall.name]);
  const trimmed = text.trim();
  const blank = !trimmed;
  const taken = !blank && halls.some((h) => h.id !== hall.id && h.name.trim().toLowerCase() === trimmed.toLowerCase());
  const invalid = blank || taken;
  const commit = () => {
    if (invalid || trimmed === hall.name) return;
    renameHall(hall.id, trimmed);
  };
  const errId = `hall-name-err-${hall.id}`;
  return (
    <div className="field">
      <label htmlFor={`hall-name-${hall.id}`}>{t('site.hall.name')}</label>
      <input
        id={`hall-name-${hall.id}`} type="text" value={text} data-site-hall-name aria-invalid={invalid || undefined} aria-describedby={invalid ? errId : undefined}
        onChange={(e) => setText(e.target.value)} onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          if (e.key === 'Escape') setText(hall.name);
        }}
      />
      {invalid && <span id={errId} className="hint" role="alert" data-hall-name-error={blank ? 'empty' : 'taken'} style={{ margin: 0, color: 'var(--error-text)' }}>{t(blank ? 'site.hall.nameEmpty' : 'halls.field.nameTaken')}</span>}
    </div>
  );
}
