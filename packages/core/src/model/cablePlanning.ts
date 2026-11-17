import type {CablePlanningOptions, CableType} from './types.ts';

export const CABLE_PLANNING_SOURCES = {
  guide: 'https://docs.nvidia.com/dgx-superpod/design-guides/dgx-superpod-data-center-design-h100/latest/networking.html',
  cat6a: 'https://catalog.belden.com/index.cfm?event=pd&p=PF_CACxxxx',
} as const;

/** Shared planning diameters, not renderer radii or selected product specifications. */
export function planningCableDiameterMm(type: CableType): number | null {
  if (['aoc','mmf','smf'].includes(type.medium ?? type.kind)) return 3;
  if (type.kind === 'dac') return 9.43;
  if (type.kind === 'cat6a') return 6.2;
  if (['acc','aec'].includes(type.kind)) return 6.5;
  return null;
}

export function defaultCablePlanning() {
  return {trayDepthMm: 50, trayWallAllowanceMm: 10, targetFillRatio: .5,
    growthReserveRatio: .25, harnessSpareRatio: .1,
    diameterMmByType: {} as Record<string,number>,
    trayOverrides: {} as Record<string,{innerWidthMm?:number;innerDepthMm?:number}>};
}

const inRange = (v: unknown, lo: number, hi: number) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
export function validCablePlanning(value: unknown): value is CablePlanningOptions {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const v = value as CablePlanningOptions;
  for (const [key,lo,hi] of [['trayDepthMm',1,1000],['trayWallAllowanceMm',0,500],['targetFillRatio',.01,1],['growthReserveRatio',0,5],['harnessSpareRatio',0,1]] as const)
    if (v[key] !== undefined && !inRange(v[key],lo,hi)) return false;
  if (v.diameterMmByType !== undefined && (!v.diameterMmByType || typeof v.diameterMmByType !== 'object' || Array.isArray(v.diameterMmByType) || Object.values(v.diameterMmByType).some(n => !inRange(n,.1,100)))) return false;
  if (v.trayOverrides !== undefined) {
    if (!v.trayOverrides || typeof v.trayOverrides !== 'object' || Array.isArray(v.trayOverrides)) return false;
    for (const section of Object.values(v.trayOverrides)) {
      if (!section || typeof section !== 'object' || Array.isArray(section)) return false;
      if (section.innerWidthMm !== undefined && !inRange(section.innerWidthMm,1,10000)) return false;
      if (section.innerDepthMm !== undefined && !inRange(section.innerDepthMm,1,1000)) return false;
    }
  }
  return true;
}

export function resolveCablePlanning(value?: CablePlanningOptions) {
  const defaults = defaultCablePlanning();
  if(!validCablePlanning(value))return defaults;
  for(const key of ['trayDepthMm','trayWallAllowanceMm','targetFillRatio','growthReserveRatio','harnessSpareRatio'] as const)
    if(value[key]!==undefined)defaults[key]=value[key];
  defaults.diameterMmByType={...(value.diameterMmByType??{})};
  defaults.trayOverrides=structuredClone(value.trayOverrides??{});
  return defaults;
}
