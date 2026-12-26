import { describe, expect, it } from 'vitest';
import { designRequest, suIntentCandidate } from '../src/collab/designRequest.ts';
import { SU_SETTINGS, suCommand, suReviewCommand, type SuSetting } from '../src/planning/suHarness.ts';

describe('SU assistant and MCP commands', () => {
  it.each(Object.keys(SU_SETTINGS) as SuSetting[])('can review %s in the editor without a model', setting => {
    const change = suCommand(setting, 4);
    expect(designRequest(suReviewCommand(change))).toEqual({ kind: 'edit', change });
  });

  it.each([
    ['SU는 네 개로 가자', 'units', 4],
    ['홀 전체가 같이 쓰는 스토리지 랙은 두 대면 돼', 'storageShared', 2],
    ['SU마다 연산용 랙을 세 개씩 배치하고 싶어', 'computePerUnit', 3],
    ['각 SU마다 CPU 랙을 한 대씩 넣고 싶어', 'cpuPerUnit', 1],
    ['We need two shared management racks', 'managementShared', 2],
    ['Let’s go with four scalable units.', 'units', 4],
  ] as const)('extracts exactly one supported request from %s', (q, setting, value) => {
    expect(suIntentCandidate(q)).toEqual({ setting, change: suCommand(setting, value) });
  });

  it.each([
    'SU를 네 개 더 늘려줘', 'SU를 4개 더 설정해줘', 'SU 4개로 바꾸지 마', 'SU 두 개에서 4개로 설정해줘',
    'SU를 4개로 바꾸면 전력 얼마나 돼?', '우리한테 SU 네 개가 필요할까?', 'SU를 4개 추가해줘',
    'Set 4 GPUs per SU', 'Set four shared CPU and storage racks', 'Increase SUs by four', 'Set 2 SUs and 4 racks',
  ])('never suggests a quantity for %s', q => {
    const direct = designRequest(q);
    expect(direct?.kind === 'edit' && direct.change).toBeFalsy();
    expect(suIntentCandidate(q)).toBeUndefined();
  });
});
