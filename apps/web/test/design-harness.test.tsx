// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { analyzeProject, createGpuExampleProject, parseDesignEdit, previewDesignEdit } from '@aidc/core';
import { snapshotSchema } from '../../server/src/mcpSnapshot.ts';
import { useApp } from '../src/store/appStore.ts';
import { currentSuPlan, useSuDraft } from '../src/app/suDraft.ts';
import { applyProposal, designAnswer } from '../src/app/designAssistant.ts';
import { projectSnapshot } from '../src/app/mcp.ts';

const initial = useApp.getState();
const ask = (q: string) => designAnswer(useApp.getState(), q);
function load(project = createGpuExampleProject('mi355x-amd', 512)) {
  useApp.setState({ project, hallId: project.halls[0].id, analysis: analyzeProject(project),
    analysisPending: false, analysisError: null, serverOnline: false, atHome: false,
    projectLoading: false, uiLocale: 'ko', page: 'architecture' });
}
beforeEach(() => { vi.useFakeTimers(); load(); });
afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  useApp.setState(initial);
  useSuDraft.setState({ draft: null });
});

it('round-trips review commands from published controls in both GPU families', () => {
  for (const p of [useApp.getState().project, createGpuExampleProject('helios-mi455x', 1008)]) {
    load(p);
    const snap = snapshotSchema.parse(projectSnapshot(useApp.getState()));
    const controls = snap.controls!;
    expect(controls.some(c => c.setting === 'gpu')).toBe(true);
    for (const c of controls) {
      for (const value of c.options?.map(o => o.value) ?? [c.current]) {
        const r = previewDesignEdit(controls, { setting: c.setting, value, index: c.index });
        expect(r, c.setting).toHaveProperty('reviewCommand');
        if ('reviewCommand' in r) expect(parseDesignEdit(r.reviewCommand), r.reviewCommand).toMatchObject({ setting: c.setting, value });
      }
    }
  }
});

it('keeps GPU edits private until the SU is saved', () => {
  const app = useApp.getState();
  const currentSuPlanBefore = currentSuPlan(app).platformId;
  const answer = ask('GPU를 H100으로 바꿔줘');
  expect(answer?.proposal, answer?.text).toBeDefined();
  applyProposal(answer!.proposal!);
  expect(currentSuPlan(useApp.getState()).platformId).not.toBe(currentSuPlanBefore);
  expect(useApp.getState().project).toBe(app.project);
  expect(projectSnapshot(useApp.getState()).controls?.find(c => c.setting === 'gpu')?.current).toBe('MI355X');
});

it.each([
  ['네트워크를 레일로 바꿔줘', 'network.scaleOut.topology', 'rail-optimized'],
  ['Set oversubscription to 2:1', 'network.scaleOut.oversubscription', 2],
  ['배터리 백업을 15분으로 변경해줘', 'power.batteryMinutes', 15],
  ['Set power factor to 0.95', 'power.powerFactor', 0.95],
  ['TCS 공급 온도를 33도로 맞춰줘', 'cooling.tcsSupplyC', 33],
  ['Set FWS supply to 29°C', 'cooling.fwsSupplyC', 29],
  ['FWS 환수 온도를 39도로 맞춰줘', 'cooling.fwsReturnC', 39],
  ['Set request rate to 32 rps', 'workloads.0.inference.requestsPerSec', 32],
  ['입력 토큰을 3072로 바꿔줘', 'workloads.0.inference.inputTokens', 3072],
  ['Set output tokens to 1024', 'workloads.0.inference.outputTokens', 1024],
  ['Set TPOT to 40 ms', 'workloads.0.inference.tpotSloMs', 40],
  ['P/D 분리형으로 설정해줘', 'workloads.0.inference.disaggregated', true],
  ['IT 전력 예산을 1.5MW로 설정해줘', 'halls.0.itPowerBudgetKW', 1500],
  ['급기 온도를 21도로 맞춰줘', 'cooling.supplyAirC', 21],
  ['Set the network to RoCE 800G', 'network.scaleOut.fabric', 'roce-generic-800'],
  ['워크로드 #1 TTFT를 0.9초로 설정해줘', 'workloads.0.inference.ttftSloMs', 900],
])('requires confirmation and rejects stale proposals for %s', (q, key, value) => {
  const answer = ask(q);
  expect(answer?.proposal, answer?.text).toBeDefined();
  expect(useApp.getState().project).not.toHaveProperty(key, value);
  applyProposal(answer!.proposal!);
  expect(useApp.getState().project).toHaveProperty(key, value);
  expect(applyProposal(answer!.proposal!)).toContain('달라졌습니다');
});

it('rejects ambiguous, negative, unsupported and out-of-range changes', () => {
  for (const q of ['Set supply air to 25°F', '급기 -5도로 설정', 'Set TTFT to 0', 'Set power factor to 2',
    'Set GPU to H100 and set 4 SUs', '출력 토큰 100000으로 변경', '급기 22도로 바꾸지 마']) {
    expect(ask(q)?.proposal, q).toBeUndefined();
  }
});

it('keeps the study supply temperature in sync through undo and redo without clobbering a separate override', () => {
  const initialC = useApp.getState().project.cooling.supplyAirC;
  applyProposal(ask('Set supply air to 21°C')!.proposal!);
  const app = useApp.getState();
  expect(app.thermal.options.supplyAirC).toBe(21);
  app.undo();
  expect(useApp.getState().thermal.options.supplyAirC).toBe(initialC);
  app.redo();
  expect(useApp.getState().thermal.options.supplyAirC).toBe(21);
  app.setThermalOptions({ supplyAirC: 19 });
  app.undo();
  expect(useApp.getState().thermal.options.supplyAirC).toBe(19);
});
