import { useEffect, useRef, useState } from 'react';
import {
  applyPowerBudgetProposal, solvePowerBudget,
  type PowerBudgetProposal, type PowerBudgetResult, type Project,
} from '@aidc/core';
import { libraryCache, useApp } from '../store/appStore.ts';
import { replaceProject } from '../ui/IssueFixes.tsx';
import type { PowerBudgetWorkerApply, PowerBudgetWorkerRequest, PowerBudgetWorkerResponse, PowerBudgetWorkerSolve } from '../workers/powerBudget.worker.ts';
import { useT } from '../i18n/index.ts';
import { fmtDesignPue, fmt1, fmt2, fmtInt, fmtMoney, fmtPower } from '../app/format.ts';
import { BarChart } from '../ui/charts.tsx';
import { Icon } from '../ui/icons.tsx';
import { NumberField, SelectField, Stat } from '../ui/controls.tsx';

/**
 * Power-budget solver: available megawatts in, a configuration out.
 *
 * Runs in a worker. A candidate costs 47-816 ms and a bisection runs 5-7 of them, so this is
 * seconds of work: the design doc is explicit that it must not sit on the main thread. Applying
 * rebuilds the chosen candidate, so that runs in the worker too.
 *
 * Its own module rather than a local function inside PowerPanel: a test that renders this card
 * should not have to pull in the one-line diagram, the standards-check view and the scenario
 * engine along with it.
 */
function BudgetElapsedLabel({ startedAt, phase, tr }: { startedAt: number; phase: 'solve' | 'apply'; tr: (key: string, params?: Record<string, string | number>) => string }) {
  const [ms, setMs] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setMs(performance.now() - startedAt), 250);
    return () => window.clearInterval(id);
  }, [startedAt]);
  return <span className="hint section-action-context">{tr(phase === 'apply' ? 'power.budget.applying' : 'power.budget.solving', { ms: fmtInt(ms) })}</span>;
}

export function PowerBudgetCard() {
  const tr = useT();
  const locale = useApp((s) => s.uiLocale);
  const project = useApp((s) => s.project);
  const storeHallId = useApp((s) => s.hallId);
  const update = useApp((s) => s.update);
  const notify = useApp((s) => s.notify);
  const libraryVersion = useApp((s) => s.libraryVersion);
  const [availableMW, setAvailableMW] = useState(20);
  const [pickedHall, setPickedHall] = useState('');
  const [busy, setBusy] = useState<{ phase: 'solve' | 'apply'; startedAt: number } | null>(null);
  const [completed, setCompleted] = useState<{ result: PowerBudgetResult; project: Project; availableMW: number; hallId: string; libraryVersion: number } | null>(null);
  const job = useRef(0);
  const stopRef = useRef<(() => void) | null>(null);

  const hallId = project.halls.some((h) => h.id === pickedHall) ? pickedHall : (project.halls.some((h) => h.id === storeHallId) ? storeHallId : project.halls[0]?.id ?? '');
  const hall = project.halls.find((h) => h.id === hallId);
  const current = completed?.project === project && completed.availableMW === availableMW && completed.hallId === hallId && completed.libraryVersion === libraryVersion;
  const result = current ? completed.result : null;
  const say = (w: { message: string; messageEn: string }) => (locale === 'en' ? w.messageEn : w.message);
  const library = () => ({ items: libraryCache.items, cables: libraryCache.cables });

  const cancel = () => {
    stopRef.current?.();
    setBusy(null);
  };
  useEffect(() => {
    stopRef.current?.();
    setBusy(null);
    setCompleted((prior) => (prior && prior.project !== project ? null : prior));
    return () => stopRef.current?.();
  }, [project.id]);

  /** One worker job. The panel owns cancellation: stop() terminates it and retires the job id. */
  const run = (msg: Omit<PowerBudgetWorkerSolve, 'id'> | Omit<PowerBudgetWorkerApply, 'id'>, phase: 'solve' | 'apply', done: (m: PowerBudgetWorkerResponse) => void) => {
    stopRef.current?.();
    const started = project;
    const id = ++job.current;
    const t0 = performance.now();
    let w: Worker | null = null;
    const stop = () => {
      w?.terminate(); w = null;
      if (job.current === id) { job.current++; setBusy(null); stopRef.current = null; }
    };
    try {
      w = new Worker(new URL('../workers/powerBudget.worker.ts', import.meta.url), { type: 'module' });
      stopRef.current = stop;
      setBusy({ phase, startedAt: t0 });
      const fail = (message: string) => { if (job.current !== id) return; stop(); notify(tr('power.budget.failed', { msg: message || 'Power budget worker failed' }), 'error'); };
      w.onmessage = (ev: MessageEvent<PowerBudgetWorkerResponse>) => {
        const m = ev.data;
        if (m.id !== id || job.current !== id) return;
        if (m.type === 'progress') return;
        stop();
        if (m.type === 'error') { notify(tr('power.budget.failed', { msg: m.message }), 'error'); return; }
        // never apply a result computed against a project the user has since edited
        const latest = useApp.getState();
        if (latest.project !== started || latest.libraryVersion !== libraryVersion
          || (phase === 'apply' && !pickedHall && storeHallId !== latest.hallId)) {
          notify(tr('power.budget.stale'), 'error');
          return;
        }
        done(m);
      };
      w.onerror = (e) => fail(e.message);
      w.onmessageerror = () => fail('Power budget worker message decode failed');
      w.postMessage({ ...msg, id } as PowerBudgetWorkerRequest);
    } catch (err) {
      stop();
      notify(tr('power.budget.failed', { msg: err instanceof Error ? err.message : String(err) }), 'error');
    }
  };

  const solve = () => {
    if (!hall) return;
    setCompleted(null);
    const opts = { hallId: hall.id };
    const finish = (result: PowerBudgetResult) => setCompleted({ result, project, availableMW, hallId: hall.id, libraryVersion });
    if (typeof Worker === 'undefined') { finish(solvePowerBudget(project, availableMW, { ...opts, library: library() })); return; }
    run({ type: 'solve', project, availableMW, opts, library: library() }, 'solve', (m) => {
      if (m.type === 'solved') finish(m.result);
    });
  };

  const applyProposal = (proposal: PowerBudgetProposal) => {
    if (!hall || !current || proposal.hallId !== hall.id || useApp.getState().project !== project || useApp.getState().libraryVersion !== libraryVersion) return;
    const commit = (next: Project) => {
      if (!update((d) => replaceProject(d, next))) return; // read-only project: update() already told the user
      notify(tr('power.budget.applied', { pods: proposal.pods, hall: hall.name }), 'ok');
    };
    if (typeof Worker === 'undefined') { commit(applyPowerBudgetProposal(project, proposal, library())); return; }
    run({ type: 'apply', project, proposal, library: library() }, 'apply', (m) => {
      if (m.type === 'applied') commit(m.project);
    });
  };

  // A site with no hall still gets the card. Returning null here hid the solver's `no-hall`
  // answer entirely, which is exactly the greenfield case the answer exists for.
  if (!hall)
    return (
      <div className="card" data-power-budget data-power-budget-no-hall>
        <h3>{tr('power.budget.title')}</h3>
        <p className="hint">{tr('power.budget.noHall')}</p>
      </div>
    );
  const p = result?.kind === 'solved' ? result.proposal : null;

  const hallWarning = p?.warnings.find(w => w.code === 'budget-limited-hall');
  return (
    <div className="card" data-power-budget>
      <h3>{tr('power.budget.title')}</h3>
      <p className="hint">{tr('power.budget.hint')}</p>
      <div className="fields-2" data-ro-allow>
        <NumberField label={tr('power.budget.available')} value={availableMW} onChange={setAvailableMW} step={1} min={0} unit="MW" digits={2} disabled={!!busy} />
        <SelectField label={tr('power.budget.hall')} value={hallId} options={project.halls.map((h) => ({ value: h.id, label: h.name }))} onChange={setPickedHall} disabled={!!busy} />
      </div>
      <div className="section-actions" style={{ marginTop: 10 }}>
        {busy && <BudgetElapsedLabel startedAt={busy.startedAt} phase={busy.phase} tr={tr} />}
        {busy && <button className="btn" data-ro-allow onClick={cancel}>{tr('power.budget.cancel')}</button>}
        <button className={p ? 'btn' : 'btn primary'} data-ro-allow onClick={solve} disabled={!!busy}>{tr('power.budget.solve')}</button>
      </div>

      {/* Committing the input on blur must keep the Solve button under the pointer. */}
      {completed && !current && <p className="hint" role="status">{tr('power.budget.recalculate')}</p>}
      {result?.kind === 'mixed-layout' && <p className="hint" role="status">{tr('power.budget.mixedLayout')}</p>}

      {result && result.kind === 'no-feeds' && <p className="hint" style={{ marginTop: 10 }}>{tr('power.budget.noFeeds')}</p>}
      {result && result.kind === 'no-hall' && (
        <p className="hint" style={{ marginTop: 10 }}>
          {result.requested ? tr('power.budget.noHallRequested', { id: result.requested }) : tr('power.budget.noHall')}
        </p>
      )}
      {result && result.kind === 'ambiguous-hall' && (
        <p className="hint" style={{ marginTop: 10 }}>{tr('power.budget.ambiguousHall', { halls: result.halls.map((h) => h.name).join(', ') })}</p>
      )}
      {result && result.kind === 'below-minimum' && (
        <p className="hint" style={{ marginTop: 10 }}>{tr('power.budget.belowMin', { mw: fmt2(result.availableMW), need: fmt2(result.smallestMW) })}</p>
      )}
      {result && result.kind === 'above-range' && (
        <p className="hint" style={{ marginTop: 10 }}>{tr('power.budget.aboveRange', { pods: result.maxPods, mw: fmt2(result.admittedMW) })}</p>
      )}
      {result && result.kind === 'no-fit' && (
        <p className="hint" style={{ marginTop: 10 }}>{tr('power.budget.noFit', { pods: result.pods, w: fmt1(result.shortfall.width), d: fmt1(result.shortfall.depth) })}</p>
      )}

      {p && (
        <div style={{ marginTop: 12 }}>
          <h4>{tr('power.budget.result.title')}</h4>
          {hallWarning && (
            <div className="issue error" role="status" data-power-budget-warning={hallWarning.code}>
              <Icon name="error" />
              <span className="msg">{say(hallWarning)}</span>
            </div>
          )}
          <div className="grid-3">
            <Stat label={tr('power.budget.result.pods')} value={fmtInt(p.pods)} delta={tr('power.budget.result.gpuRacks') + ' ' + fmtInt(p.gpuRacks)} />
            <Stat label={tr('power.budget.result.facility')} value={fmtPower(p.facilityKW)} delta={tr('shell.topbar.designPue', { value: fmtDesignPue(p, p.pueUnavailable) })} />
            <Stat label={tr('power.budget.result.margin')} value={`${fmt2(p.marginMVA)} MVA`} delta={tr('power.budget.result.marginHint', { req: fmt2(p.utilityRequiredMVA), avail: fmt2(p.utilityAvailableMVA) })} />
            <Stat label={tr('power.budget.result.gpus')} value={fmtInt(p.gpus)} />
            <Stat label={tr('power.budget.result.capex')} value={fmtMoney(p.capexUSD, project.pricing)} />
            <Stat label={tr('power.budget.result.usdPerMW')} value={fmtMoney(p.usdPerMWIT, project.pricing)} />
          </div>
          <div style={{ marginTop: 12 }}>
            <BarChart
              title={tr('power.budget.result.split')}
              data={[{ label: tr('power.load.chartRow'), values: { it: p.itDesignKW, mech: p.mechanicalKW, loss: p.lossesKW } }]}
              series={[{ key: 'it', name: 'IT' }, { key: 'mech', name: tr('power.load.mech') }, { key: 'loss', name: tr('power.load.losses') }]}
              format={(v) => fmtPower(v)}
              labelWidth={110}
              rowHeight={40}
            />
          </div>
          <p className="hint">{tr('power.budget.result.peak', { mva: fmt2(p.utilityRequiredPeakMVA) })}</p>
          <p className="hint">{tr('power.budget.result.feeds', { feeds: p.feeds.map((f) => `${f.id} ${fmt2(f.capacityMVA)} MVA`).join(', ') })}</p>

          {/* What the configuration produces. The demand-limited note is NOT rendered here: the
              core already emits it as a warning and the warning list below prints it. */}
          <div style={{ marginTop: 12 }} data-power-budget-production>
            <h4>{tr('power.budget.result.production')}</h4>
            {!p.production && <p className="hint">{tr('power.budget.result.noWorkload')}</p>}
            {p.production && (
              <div className="grid-3">
                {p.production.training?.timeToTrainDays != null && (
                  <Stat
                    label={tr('power.budget.result.trainingDays')}
                    value={tr('power.budget.result.trainingDaysUnit', { days: fmt1(p.production.training.timeToTrainDays) })}
                    delta={tr('power.budget.result.trainingGpus', { gpus: fmtInt(p.production.training.gpus), id: p.production.training.workloadId })}
                  />
                )}
                {p.production.training?.tokensPerSec != null && (
                  <Stat label={tr('power.budget.result.trainingTput')} value={`${fmtInt(p.production.training.tokensPerSec)} tok/s`} />
                )}
                {p.production.inference?.outputTokensPerSec != null && (
                  <Stat
                    label={tr('power.budget.result.inferenceTokens')}
                    value={`${fmtInt(p.production.inference.outputTokensPerSec)} tok/s`}
                    delta={tr('power.budget.result.inferenceGpus', { gpus: fmtInt(p.production.inference.gpus), id: p.production.inference.workloadId })}
                  />
                )}
                {p.production.tokensPerKWh && (
                  <Stat
                    label={tr('power.budget.result.tokensPerKWh')}
                    value={fmtInt(p.production.tokensPerKWh.production)}
                    delta={tr('power.budget.result.tokensPerKWhBoth', { prod: fmtInt(p.production.tokensPerKWh.production), cap: fmtInt(p.production.tokensPerKWh.capacity) })}
                  />
                )}
                <Stat
                  label={tr('power.budget.result.gpusPerMW')}
                  value={fmtInt(p.gpusPerMW.facility)}
                  delta={p.gpusPerMW.rack != null
                    ? tr('power.budget.result.gpusPerMWBoth', { facility: fmtInt(p.gpusPerMW.facility), rack: fmtInt(p.gpusPerMW.rack) })
                    : tr('power.budget.result.gpusPerMWFacilityOnly', { facility: fmtInt(p.gpusPerMW.facility) })}
                />
              </div>
            )}
            <p className="hint">{tr('power.budget.result.gpusPerMWHint')}</p>
          </div>
          {p.warnings.filter(w => w !== hallWarning).map((w) => <p className="hint" key={w.code} data-power-budget-warning={w.code}>{say(w)}</p>)}
          <p className="hint">{tr('power.budget.equipmentReview')}</p>
          {!!p.equipmentChanges?.length && <ul className="hint">
            {p.equipmentChanges.map(({ catalogId, name, before, after }) => <li key={catalogId}>{name} · {fmtInt(before)} → {fmtInt(after)}</li>)}
          </ul>}
          <div className="section-actions" style={{ marginTop: 10 }}>
            <button className="btn primary" onClick={() => applyProposal(p)} disabled={!!busy}>{tr('power.budget.apply')}</button>
          </div>
        </div>
      )}
    </div>
  );
}
