import type { NativeAnalysisContext, PowerScenarioResult, Project, ProjectAnalysis } from '@aidc/core';

export interface ViewerOverlays {
  containment: boolean;
  ceiling: boolean;
  equipmentLeds: boolean;
  rackLighting?: boolean;
  rackDemo?: boolean;
  demoLighting?: boolean;
  labels: boolean;
  cables: boolean;
  trays: boolean;
  thermal: {
    mode: 'off' | 'slice' | 'volume' | 'both';
    axis: 'x' | 'y' | 'z';
    /** m along axis, hall-local */
    position: number;
    opacity: number;
    rangeC: [number, number];
  };
  airflow: boolean;
  /** Illustrative design paths, independent of solved-field tracers. */
  airPaths?: boolean;
  heatmapFloor: boolean;
  /** v2 2차 (T3): 3D power plane (busway A/B · tap-offs · RPP · feeders); absent = off */
  powerPaths?: boolean;
}

export type ColorMode = 'realistic' | 'category' | 'power' | 'inlet-temp' | 'wave' | 'network-role';

/**
 * Regular voxel field. index = i + nx*(j + ny*k); i→plan x, j→plan y, k→up.
 * origin = min corner in hall-local plan meters (z = height above floor).
 */
export interface ScalarField {
  provenance?: 'solver' | 'illustrative' | 'imported';
  metrics?: { converged: boolean };
  grid: { nx: number; ny: number; nz: number; cellSize: number; origin: { x: number; y: number; z: number } };
  temperature: Float32Array | Uint8Array;
  /** required when temperature is Uint8 quantized: value = min + (u8/255)*(max-min) */
  tempRange?: [number, number];
  /** interleaved (vx plan x, vy plan y, vz up) */
  velocity?: Float32Array | Int8Array;
  /** m/s per int8 unit */
  velocityScale?: number;
  /** 1 = solid */
  solid?: Uint8Array;
  /** MAC face flags: 1 = blocked, including sub-voxel containment walls. */
  blockedFaces?: { x: Uint8Array; y: Uint8Array; z: Uint8Array };
}

/** Camera pose in hall-local plan coordinates (x, y plan metres; z height above floor). yaw° = 0 looks toward +X, 90 toward +Y (CCW); pitch° > 0 looks up. */
export interface CameraPose {
  /** Optional focus distance when framing a set of equipment (metres). */
  targetDistanceM?: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
}

export type CameraMode = 'orbit' | 'fly';

export interface EquipmentMove {
  id: string;
  position: { x: number; y: number };
}

export interface ViewerApi {
  screenshot(): string;
  exportGlb(options?: { native?: boolean; analysis?: NativeAnalysisContext; containment?: 'as-designed' | 'none';blanking?:boolean }): Promise<ArrayBuffer>;
  focusEquipment(id: string, view?: 'front' | 'rear'): void;
  /** S4 fly camera: move the camera to a pose (instant when dur = 0; default short glide). Works in orbit and fly mode. */
  flyTo(pose: Partial<CameraPose>, dur?: number): void;
  getCameraPose(): CameraPose;
}

/** Single declaration — the store re-exports this type (S4). 'eye' = 1.7 m eye height in the cold aisle. */
export type CameraPreset = 'iso' | 'top' | 'aisle' | 'hot-aisle' | 'overview' | 'eye';

export interface Viewer3DProps {

  project: Project;
  hallId: string;
  analysis?: ProjectAnalysis | null;
  field?: ScalarField | null;
  /** plan offset added to field.grid.origin */
  fieldAnchor?: { x: number; y: number };
  /** Physical CRAH return topology shown by the design airflow overlay. */
  airReturnMode?: 'plenum' | 'top';
  blankingOverride?:boolean;
  overlays: ViewerOverlays;
  colorMode: ColorMode;
  rackValues?: Record<string, number>;
  rackValueRange?: [number, number];
  selection: string[];
  focusedCableKey?: string;
  onSelect: (id: string | null, additive: boolean) => void;
  onFocusEquipment?: (id:string)=>void;
  editMode?: boolean;
  /** One callback per drag so a multi-selection move becomes one undoable project edit. */
  onMoveEquipment?: (moves: EquipmentMove[]) => void;
  cameraPreset?: CameraPreset;
  cameraNonce?: number;
  persistCamera?: boolean;
  /** 'orbit' supports horizontal WASD pan and Q/E orbit rotation; 'fly' = WASD/QE walkthrough with mouse look. */
  cameraMode?: CameraMode;
  showStats?: boolean;
  /** A native renderer owns the view; an unfocused browser preview can sleep. */
  nativeActive?: boolean;
  onReady?: (api: ViewerApi) => void;
  /** v2 2차 (T3): active power scenario result (run colours, rack states) and ids highlighted from the power panel / one-line */
  powerScenario?: PowerScenarioResult | null;
  powerHighlightIds?: string[];
}

export const DEFAULT_OVERLAYS: ViewerOverlays = {
  containment: true,
  ceiling: false,
  equipmentLeds: true,
  labels: true,
  cables: false,
  trays: true,
  thermal: { mode: 'off', axis: 'z', position: 1.2, opacity: 0.85, rangeC: [20, 45] },
  airflow: false,
  airPaths: false,
  heatmapFloor: false,
};

/** The demo starts lit and keeps its temporary override separate from the workspace. */
export function rackLightingEnabled(overlays:Pick<ViewerOverlays,'rackDemo'|'rackLighting'|'demoLighting'>){
  return overlays.rackDemo ? overlays.demoLighting ?? true : !!overlays.rackLighting;
}
