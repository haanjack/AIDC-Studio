import { create } from 'zustand';

export type GraphicsPreset = 'performance' | 'balanced' | 'presentation';
export const OPEN_USD_RACK_LIMITS = [0, 1, 2, 3, 4, 5, 6, 7, 8] as const;
export interface GraphicsOptions {
  preset: GraphicsPreset;
  resolution: number;
  adaptive: boolean;
  detailed: boolean;
  openUsdRackLimit: typeof OPEN_USD_RACK_LIMITS[number];
  ao: boolean;
  shadows: 0 | 1024 | 2048 | 4096;
}
export const GRAPHICS_STORAGE_KEY = 'aidc:graphics:v1';
export const GRAPHICS_PRESETS: Record<GraphicsPreset, GraphicsOptions> = {
  performance: { preset: 'performance', resolution: .75, adaptive: true, detailed: false, openUsdRackLimit: 1, ao: false, shadows: 1024 },
  balanced: { preset: 'balanced', resolution: 1, adaptive: true, detailed: false, openUsdRackLimit: 4, ao: true, shadows: 2048 },
  presentation: { preset: 'presentation', resolution: 1.5, adaptive: false, detailed: true, openUsdRackLimit: 8, ao: true, shadows: 4096 },
};
export function parseGraphics(raw: string | null): GraphicsOptions {
  try {
    const value = JSON.parse(raw ?? 'null');
    if (!value || !Object.hasOwn(GRAPHICS_PRESETS, value.preset)) return { ...GRAPHICS_PRESETS.balanced };
    const base = GRAPHICS_PRESETS[value.preset as GraphicsPreset];
    return {
      ...base,
      resolution: [.5, .75, 1, 1.5, 2].includes(value.resolution) ? value.resolution : base.resolution,
      adaptive: typeof value.adaptive === 'boolean' ? value.adaptive : base.adaptive,
      detailed: typeof value.detailed === 'boolean' ? value.detailed : base.detailed,
      openUsdRackLimit: OPEN_USD_RACK_LIMITS.find(limit => limit === value.openUsdRackLimit) ?? base.openUsdRackLimit,
      ao: typeof value.ao === 'boolean' ? value.ao : base.ao,
      shadows: [0, 1024, 2048, 4096].includes(value.shadows) ? value.shadows : base.shadows,
    };
  } catch { return { ...GRAPHICS_PRESETS.balanced }; }
}
export function graphicsDpr(options: GraphicsOptions, deviceDpr: number) {
  return Math.max(.5, Math.min(3, (Number.isFinite(deviceDpr) && deviceDpr > 0 ? deviceDpr : 1) * options.resolution));
}
const read = () => { try { return parseGraphics(localStorage.getItem(GRAPHICS_STORAGE_KEY)); } catch { return { ...GRAPHICS_PRESETS.balanced }; } };
export const useGraphics = create<{
  options: GraphicsOptions;
  choose(preset: GraphicsPreset): void;
  update(patch: Partial<Omit<GraphicsOptions, 'preset'>>): void;
}>((set, get) => {
  const apply = (options: GraphicsOptions) => {
    try { localStorage.setItem(GRAPHICS_STORAGE_KEY, JSON.stringify(options)); } catch { /* memory-only */ }
    set({ options });
  };
  return { options: read(), choose: preset => apply({ ...GRAPHICS_PRESETS[preset] }), update: patch => apply(parseGraphics(JSON.stringify({ ...get().options, ...patch }))) };
});
