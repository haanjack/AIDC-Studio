// Transport-independent settings. Only the editor resolves targets to mutable objects.
export const designFields = {
  gpu: ['GPU', 'GPU', ''],
  topology: ['Scale-out topology', '스케일아웃 토폴로지', ''],
  fabric: ['Scale-out fabric', '스케일아웃 패브릭', ''],
  oversubscription: ['Oversubscription', '오버서브스크립션', ':1'],
  itPowerBudgetKW: ['Hall IT budget', '홀 IT 전력 예산', 'kW'],
  batteryMinutes: ['Battery runtime', '배터리 백업 시간', 'min'],
  powerFactor: ['Power factor', '역률', ''],
  supplyAirC: ['Supply air', '급기 온도', '°C'],
  tcsSupplyC: ['TCS supply', 'TCS 공급 온도', '°C'],
  fwsSupplyC: ['FWS supply', 'FWS 공급 온도', '°C'],
  fwsReturnC: ['FWS return', 'FWS 환수 온도', '°C'],
  requestsPerSec: ['Request rate', '초당 요청 수', 'req/s'],
  inputTokens: ['Input tokens', '입력 토큰', ''],
  outputTokens: ['Output tokens', '출력 토큰', ''],
  ttftSloMs: ['TTFT SLO', 'TTFT 목표', 'ms'],
  tpotSloMs: ['TPOT SLO', 'TPOT 목표', 'ms'],
  serving: ['Serving mode', '추론 방식', ''],
} as const;
export type DesignField = keyof typeof designFields;
export type DesignValue = number | string;
export interface DesignEdit { setting: DesignField; value: DesignValue; index?: number }
export interface DesignControl {
  setting: DesignField;
  scope: 'su' | 'hall' | 'project' | 'workload';
  index?: number;
  current: DesignValue;
  options?: { value: string; rack?: string; gpus?: number; switchId?: string; template?: string; topology?: string }[];
  min?: number;
  max?: number;
  integer?: boolean;
  exclusiveMin?: boolean;
}

const numeric: Partial<Record<DesignField, RegExp>> = {
  oversubscription: /oversubscription|오버서브스크립션|초과\s*가입/i,
  itPowerBudgetKW: /(?:it|power|전력)\s*(?:power\s*|전력\s*)?(?:budget|limit|예산|한도)/i,
  batteryMinutes: /battery|배터리|ups\s*(?:backup|백업)/i,
  powerFactor: /power factor|역률/i,
  supplyAirC: /supply air|air supply|급기|공급\s*공기/i,
  tcsSupplyC: /tcs\s*(?:supply|공급|급수)/i,
  fwsSupplyC: /fws\s*(?:supply|공급|급수)/i,
  fwsReturnC: /fws\s*(?:return|환수|회수)/i,
  requestsPerSec: /request rate|requests? per second|req\/s|rps|초당\s*(?:요청|\d+\s*건)|요청\s*처리량|요청률|요청\s*속도/i,
  inputTokens: /input tokens?|입력\s*토큰|\bisl\b/i,
  outputTokens: /output tokens?|출력\s*토큰|\bosl\b/i,
  ttftSloMs: /ttft|첫\s*토큰\s*지연/i,
  tpotSloMs: /tpot|토큰당\s*시간/i,
};
const editVerb = /\b(?:set|switch|change|use|increase|decrease|configure|make|enable|disable|turn|go with)\b|올려줘|낮춰줘|사용해|설정|바꿔|바꾸자|변경|맞춰|맞추자|으로\s*해|로\s*해|적용|가자|쓸래|써줘|켜줘|꺼줘|해줘|해 줘|부탁|하자/i;
const unsafe = /[<>~%?{}\n;]|\b(?:if|by|not|never|don['’]t|instead|from|compare|what|how|why|more|less|and|or|explain|show)\b|씩|만큼|취소|추가|만큼|않|지\s*마|말고|말아|대신|아니|비교|어떻게|보여|알려|설명|하면|한다면|바꾸면|바꿔서|이상|이하|그리고|또는|하고\s/i;
const gpu = /\b(?:MI\d{3}X|GB[23]00|B[23]00|[AH]\d{3}|rubin|helios)\b/gi;
const fabric = /(?:roce(?:-generic)?|spectrum[- ]?x|ib-ndr|ib-xdr|ese-uec)[ -]?(?:400|800)(?:\s*g(?:be|bps)?)?|drivenets-fse/gi;
const topology = /rail(?:[- ]optimized)?|fat[- ]?tree|leaf[- ]?spine|레일|팻트리|리프[- ]?스파인/gi;
const modes = /disaggregated|aggregated|분리형|통합형|p\/d\s*(?:분리\s*)?(?:켜|꺼|활성화|비활성화|on|off)|(?:enable|disable) p\/d/gi;
const unit = /(?:\d|\.)\s*(mw|kw|gw|watts?|w|ms|seconds?|secs?|s|min(?:utes?)?|hours?|°?[cf]|req\/s|rps)\b|(?:\d|\.)\s*(초|분|시간|도)/i;

// One absolute change per turn. Unit conversion is explicit so a model cannot
// reinterpret 1 MW as 1 kW, or a latency target as a measured result.
export function parseDesignEdit(question: string): DesignEdit | 'clarify' | undefined {
  const text = question.trim().normalize('NFKC').toLowerCase();
  if (!editVerb.test(text) || text.length > 240) return;
  const target = text.match(/(?:workload|워크로드|su)\s*#(\d+)/i);
  const q = target ? text.replace(target[0], '') : text;
  const index = target ? Number(target[1]) - 1 : undefined;
  const fields = (Object.keys(numeric) as DesignField[]).filter(key => numeric[key]!.test(q));
  const choices: [DesignField, string, string][] = [];
  for (const word of q.match(gpu) ?? []) choices.push(['gpu', word, word === 'helios' ? 'MI455X' : word === 'rubin' ? 'Rubin' : word.toUpperCase()]);
  for (const word of q.match(fabric) ?? []) {
    const value = word.replace(/\s*g(?:be|bps)?$/, '').replace(/^roce(?:-generic)?[ -]?/, 'roce-generic-')
      .replace(/^spectrum[- ]?x[ -]?/, 'spectrumx-').replace(/(\D) (\d)/, '$1-$2');
    choices.push(['fabric', word, value]);
  }
  for (const word of q.match(topology) ?? []) choices.push(['topology', word, /rail|레일/.test(word) ? 'rail-optimized' : /fat|팻/.test(word) ? 'fat-tree' : 'leaf-spine']);
  for (const word of q.match(modes) ?? []) choices.push(['serving', word, /^(aggregated|통합형)|꺼|비활성화|off|disable/.test(word) ? 'aggregated' : 'disaggregated']);
  if (!fields.length && !choices.length) return;
  if (unsafe.test(q) || fields.length + choices.length !== 1 || (index != null && index < 0)) return 'clarify';
  if (target && (/^su/i.test(target[0]) ? choices[0]?.[0] !== 'gpu'
    : !['serving', 'requestsPerSec', 'inputTokens', 'outputTokens', 'ttftSloMs', 'tpotSloMs'].includes(fields[0] ?? choices[0]?.[0]))) return 'clarify';
  if (choices.length) {
    const [setting, word, value] = choices[0];
    if (/\d/.test(q.replace(word, '')) || (setting === 'gpu' && /(?:위한|for |using |에서|서버|랙\s*수|토큰|전력|쿨링|냉각|network|네트워크)/.test(q))) return 'clarify';
    return { setting, value, index };
  }
  const setting = fields[0];
  const clean = setting === 'oversubscription' ? q.replace(/:\s*1(?!\d)/, '') : q;
  const amounts = clean.match(/[+-]?(?:\d+(?:\.\d+)?|\.\d+)/g);
  if (amounts?.length !== 1 || /[+-]\s*\d/.test(clean)) return 'clarify';
  let value = Number(amounts[0]);
  const suffix = clean.match(unit);
  const u = suffix?.[1] ?? suffix?.[2];
  if (!u && /\d\s*(?:°|[a-z])/i.test(clean.replace(/\d\s+(?:to|for|requests? per second|input tokens?|output tokens?)\b/g, ''))) return 'clarify';
  const base = designFields[setting][2];
  if (u && u !== base.toLowerCase()) {
    if (base === 'kW' && u === 'mw') value *= 1000;
    else if (base === 'ms' && /^(?:s|sec|secs|seconds?|초)$/.test(u)) value *= 1000;
    else if (base === 'min' && /^(?:hours?|시간)$/.test(u)) value *= 60;
    else if (!(base === '°C' && /^(?:c|도)$/.test(u) || base === 'min' && /^(?:분|minutes?)$/.test(u) || base === 'req/s' && u === 'rps')) return 'clarify';
  }
  return { setting, value, index };
}

export function previewDesignEdit(controls: DesignControl[], edit: DesignEdit) {
  const { setting, index, value } = edit;
  const matches = controls.filter(c => c.setting === setting && (index == null || c.index === index));
  if (matches.length !== 1) return { status: matches.length ? 'select-target' : 'unavailable' } as const;
  const control = matches[0];
  const { min, max, integer, exclusiveMin, options, current, scope } = control;
  const option = options?.find(o => o.value === value);
  const valid = options ? !!option : typeof value === 'number' && Number.isFinite(value) && value <= Number.MAX_SAFE_INTEGER && (value === 0 || value >= 1e-6) && (!integer || Number.isSafeInteger(value))
    && (min == null || (exclusiveMin ? value > min : value >= min)) && (max == null || value <= max);
  if (!valid) return { status: 'invalid', min, max, integer, exclusiveMin, choices: options?.map(o => o.value) } as const;
  const [label,,symbol] = designFields[setting];
  const target = scope === 'workload' ? 'Workload #' + (control.index! + 1) + ' ' : scope === 'su' ? 'SU #' + (control.index! + 1) + ' ' : '';
  return {
    status: current === value ? 'unchanged' : 'preview', setting, index: control.index, scope, before: current, after: value, option,
    reviewCommand: 'Set ' + target + label + ' to ' + value + (symbol ? ' ' + symbol : ''),
  } as const;
}
