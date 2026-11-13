import { create } from 'zustand';
export interface FlowPlayback { paused: boolean; speed: number; count: number }
export const FLOW_PLAYBACK_KEY = 'aidc:flow-playback:v1';
const defaults: FlowPlayback = { paused: false, speed: 1, count: 10_000 };
export function parseFlowPlayback(raw: string | null): FlowPlayback {
  try {
    const value = JSON.parse(raw ?? 'null');
    return { paused: typeof value?.paused === 'boolean' ? value.paused : false, speed: [.25, .5, 1, 2, 4].includes(value?.speed) ? value.speed : 1, count: [4000, 10_000, 20_000].includes(value?.count) ? value.count : 10_000 };
  } catch { return { ...defaults }; }
}
const read = () => { try { return parseFlowPlayback(localStorage.getItem(FLOW_PLAYBACK_KEY)); } catch { return { ...defaults }; } };
export const useFlowPlayback = create<{ options: FlowPlayback; update(patch: Partial<FlowPlayback>): void }>((set, get) => ({
  options: read(), update(patch) {
    const options = parseFlowPlayback(JSON.stringify({ ...get().options, ...patch }));
    try { localStorage.setItem(FLOW_PLAYBACK_KEY, JSON.stringify(options)); } catch { /* memory-only */ }
    set({ options });
  },
}));
