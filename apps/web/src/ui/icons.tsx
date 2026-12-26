import type { SVGProps } from 'react';

type IconName =
  | 'search' | 'overview' | 'site' | 'layout' | 'architecture' | 'power' | 'cooling' | 'network' | 'workload' | 'comparison' | 'cost' | 'schedule' | 'docs' | 'catalog' | 'drawings'
  | 'check' | 'warning' | 'error' | 'info' | 'play' | 'stop' | 'download' | 'undo' | 'redo' | 'save' | 'plus' | 'trash'
  | 'camera' | 'expand' | 'collapse' | 'layers' | 'move' | 'rotate' | 'copy' | 'upload' | 'refresh' | 'cube' | 'chevron' | 'sun' | 'moon' | 'settings' | 'menu' | 'saveAs';

const PATHS: Record<IconName, string> = {
  search: 'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0M16 16l5 5',
  overview: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
  site: 'M4 21V7l8-4 8 4v14M2 21h20M9 21v-6h6v6M8 9h.01M12 9h.01M16 9h.01',
  layout: 'M3.5 3.5h17v17h-17zM3.5 9.5h17M9.5 9.5v11M14 13h3v4h-3z',
  architecture: 'M6 3h12v7H6zM6 14h12v7H6zM9 6.5h.01M12 6.5h3M9 17.5h.01M12 17.5h3M12 10v4',
  power: 'M13 3 5 13h6l-1 8 9-12h-7z',
  cooling: 'M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9M9 4.5l3 3 3-3M9 19.5l3-3 3 3M4.5 11l4-1-1-4M16.5 18l-1-4 4-1M4.5 13l4 1-1 4M16.5 6l-1 4 4 1',
  network: 'M9 3h6v5H9zM3 16h6v5H3zM15 16h6v5h-6zM12 8v4M6 16v-4h12v4',
  workload: 'M6 6h12v12H6zM9 3v3M15 3v3M9 18v3M15 18v3M3 9h3M3 15h3M18 9h3M18 15h3M9 14v-3M12 14V9M15 14v-1',
  comparison: 'M3 5h7v14H3zM14 5h7v14h-7zM6 9h1M6 12h1M6 15h1M17 9h1M17 12h1M17 15h1',
  cost: 'M20 12a8 8 0 1 1-16 0 8 8 0 0 1 16 0zM12 6v12M15 8.5h-4.5a2 2 0 0 0 0 4h3a2 2 0 0 1 0 4H9',
  schedule: 'M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM7 3v4M17 3v4M3 11h18M7 15h3M7 18h7',
  docs: 'M8 3h8l4 4v12H8zM16 3v5h4M4 7v14h12M11 12h6M11 15h4',
  catalog: 'M3 4h5v17H3zM8 4h5v17H8zM14 5l5-1 3 16-5 1zM3 8h10M3 17h10M15 9l5-1',
  drawings: 'M5 3h11l4 4v14H5zM16 3v5h4M8 17h8l-8-8zM8 14h3',
  check: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM8 12.5l2.7 2.7L16 10',
  warning: 'M12 3 2 20h20zM12 10v4M12 17.2v.3',
  error: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM9 9l6 6M15 9l-6 6',
  info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v6M12 7.5v.3',
  play: 'M7 4v16l13-8z',
  stop: 'M6 6h12v12H6z',
  download: 'M12 4v11M7 10l5 5 5-5M5 20h14',
  upload: 'M12 20V9M7 14l5-5 5 5M5 4h14',
  undo: 'M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3',
  redo: 'M15 14l5-5-5-5M20 9H10a6 6 0 0 0 0 12h3',
  save: 'M5 3h11l3 3v15H5zM8 3v5h7V3M8 14h8v7H8z',
  plus: 'M12 5v14M5 12h14',
  trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
  camera: 'M4 8h3l2-3h6l2 3h3v11H4zM12 17a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z',
  expand: 'M4 10V4h6M20 14v6h-6M14 4h6v6M10 20H4v-6',
  collapse: 'M10 4v6H4M14 20v-6h6M20 10h-6V4M4 14h6v6',
  layers: 'M12 3 2 8l10 5 10-5zM2 13l10 5 10-5M2 17.5l10 5 10-5',
  move: 'M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3',
  rotate: 'M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7',
  copy: 'M8 8h12v12H8zM4 16V4h12',
  saveAs: 'M13 3H6v18h12V9l-5-6zM9 13h6M12 10v6',
  refresh: 'M20 11a8 8 0 0 0-14.9-3M4 4v5h5M4 13a8 8 0 0 0 14.9 3M20 20v-5h-5',
  cube: 'M12 3 3 7.5v9L12 21l9-4.5v-9zM3 7.5 12 12l9-4.5M12 12v9',
  chevron: 'M9 6l6 6-6 6',
  menu: 'M3 5h18M3 12h18M3 19h18',
  sun: 'M12 3v2M12 19v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M3 12h2M19 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0z',
  settings: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM10 3h4l.6 2.7 2 .9L19 6l2 3.5-2 1.8v1.4l2 1.8-2 3.5-2.4-.6-2 .9L14 21h-4l-.6-2.7-2-.9L5 18l-2-3.5 2-1.8v-1.4L3 9.5 5 6l2.4.6 2-.9z',
  moon: 'M20 15.3A8.5 8.5 0 0 1 8.7 4 8.5 8.5 0 1 0 20 15.3z',
};

export function Icon({ name, size = 16, ...rest }: { name: IconName; size?: number } & SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...rest}>
      <path d={PATHS[name]} />
    </svg>
  );
}

export type { IconName };
