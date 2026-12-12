// The hall plan on the start screen: the 2D view's own scene and palette (buildHallPrims → projectPlan, palette2d), drawn
// small in the layers the 2D view shows by default and at the detail it shows when zoomed out. The geometry is the
// project's own. Only a first run shows something the user did not make — the built-in example hall that sits under the
// start screen — and the caption says so.
// The frame is there from the first paint, so the column beside it does not move when the plan arrives; while the next
// plan is being read, the frame keeps the one that was there.
import { useEffect, useRef, useState } from 'react';
import { buildHallPrims, LAYERS, projectPlan, resolveCatalog, withCatalog, type DrawList2D, type LayerId, type Project } from '@aidc/core';
import { api, type ProjectListItem } from '../app/api.ts';
import { readOfflineProject, readProjectDraft } from '../app/projectDrafts.ts';
import { libraryCache, useApp } from '../store/appStore.ts';
import { useI18n } from '../i18n/index.ts';
import { canvasStyle, tokens, type Theme2D } from '../view2d/palette2d.ts';

/** The layers the 2D view shows until the user picks others. */
const DEFAULT_LAYERS: ReadonlySet<LayerId> = new Set(LAYERS.filter((layer) => layer.defaultOn).map((layer) => layer.id));
/** What the 2D view draws when zoomed out: whole footprints, no ticks or tags. */
const FIGURE_LOD = 1;
/** margin around the hall, in metres of the plan */
const MARGIN = 0.4;
/** Plans and projects kept for the start screen: the few it shows, not every one that was ever opened. */
const KEPT = 8;
/** The window the frame is shown in, the same as the CSS rule of `.home-plan`: outside it nothing is read or drawn. */
const FRAME_SHOWN = '(min-width: 1200px) and (min-height: 640px)';

const fixed = (value: number) => Math.round(value * 100) / 100;

/** The plan list as an SVG string: world metres in the viewBox, strokes kept at their CSS pixel weights. */
function planFigure(list: DrawList2D, theme: Theme2D, label: string) {
  const b = list.bounds;
  // world y points up, SVG y points down
  const x0 = b.x - MARGIN, top = b.y + b.d + MARGIN;
  const X = (x: number) => fixed(x - x0), Y = (y: number) => fixed(top - y);
  const points = (pts: number[]) => { const out: string[] = []; for (let i = 0; i + 1 < pts.length; i += 2) out.push(`${X(pts[i])},${Y(pts[i + 1])}`); return out.join(' '); };
  const parts: string[] = [];
  for (const item of list.items) {
    if (item.kind === 'text' || item.kind === 'circle' || item.lodMin > FIGURE_LOD || !DEFAULT_LAYERS.has(item.layer)) continue;
    const style = canvasStyle(item, undefined, theme, 'plan');
    if (!style.fill && !style.stroke) continue;
    const stroke = style.stroke ? ` stroke="${style.stroke}" stroke-width="${style.lw}"${style.dash ? ` stroke-dasharray="${style.dash.join(' ')}"` : ''}` : '';
    const p = item.pts;
    if (item.kind === 'rect') parts.push(`<rect x="${X(p[0])}" y="${Y(p[1] + p[3])}" width="${fixed(p[2])}" height="${fixed(p[3])}" fill="${style.fill ?? 'none'}"${stroke} vector-effect="non-scaling-stroke"/>`);
    else if (item.kind === 'polygon' && p.length >= 6) parts.push(`<polygon points="${points(p)}" fill="${style.fill ?? 'none'}"${stroke} vector-effect="non-scaling-stroke"/>`);
    else if (item.kind === 'polyline' && p.length >= 4) parts.push(`<polyline points="${points(p)}" fill="none"${stroke} vector-effect="non-scaling-stroke"/>`);
  }
  const width = fixed(b.w + MARGIN * 2), height = fixed(b.d + MARGIN * 2);
  const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  return { count: parts.length, svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="${escape(label)}">${parts.join('')}</svg>` };
}

/** A plan as the frame shows it, with the words that go with it. */
interface DrawnPlan {
  /** 'example' on a first run, else the project's id */
  id: string;
  svg: string;
  count: number;
  caption: string;
}

/** The plan of a project's first hall, drawn small. */
function drawPlan(project: Project, hall: { id: string; name: string }, target: ProjectListItem | null, t: (key: string) => string, theme: Theme2D): DrawnPlan {
  const example = !target;
  const caption = `${example ? t('shell.home.plan.example') : target.name} · ${hall.name}`;
  // Hall detail holds the whole footprints. Pod detail adds the per-rack branches and fittings, which this size never draws.
  const figure = withCatalog(resolveCatalog(project, libraryCache), () =>
    planFigure(projectPlan(buildHallPrims(project, null, { hallId: hall.id, detail: 'hall' })), theme, `${t('shell.home.plan.title')} — ${caption}`),
  );
  return { id: example ? 'example' : target.id, svg: figure.svg, count: figure.count, caption };
}

/** `value` stored under `key`, as the newest of at most KEPT entries. */
function remember<K, V>(map: Map<K, V>, key: K, value: V): V {
  map.delete(key);
  map.set(key, value);
  if (map.size > KEPT) map.delete(map.keys().next().value as K);
  return value;
}

/** Drawn plans by project, version, theme and language: coming back to the start screen shows the plan at the first paint. */
const plans = new Map<string, DrawnPlan>();
/** Projects read for the plans by project and version. */
const projects = new Map<string, Project | null>();

/** The project behind a plan: the one under the start screen, else a copy in this browser, else the server. */
async function readProject(key: string, target: ProjectListItem | null, inBrowser: boolean, online: boolean, fallback: Project | null): Promise<Project | null> {
  if (!target) return fallback;
  if (fallback?.id === target.id) return fallback;
  if (projects.has(key)) return projects.get(key) ?? null;
  let project: Project | null;
  try {
    // A project kept in this browser is read from there first: it is at hand, and it is there when the server is not.
    project = inBrowser
      ? (await readOfflineProject(target.id)) ?? (await readProjectDraft(target.id))?.project ?? (online ? await api.getProject(target.id) : null)
      : online ? await api.getProject(target.id) : null;
  } catch {
    project = null;
  }
  return remember(projects, key, project);
}

export function HomeHallPlan({ target, inBrowser, fallback }: { target: ProjectListItem | null; inBrowser: boolean; fallback: Project | null }) {
  const { t, locale } = useI18n();
  const theme: Theme2D = useApp((s) => s.theme) === 'light' ? 'paper' : 'dark';
  const online = useApp((s) => s.serverOnline);
  const libraryVersion = useApp((s) => s.libraryVersion);

  // null target = a first run: the example hall that sits under the start screen stands in, and is labelled as an example.
  const key = target ? `${target.id}:${target.savedAt ?? target.updatedAt}` : 'example';
  const cacheKey = `${key}|${theme}|${locale}|${libraryVersion}`;
  // The last plan settled on, by the key it answers. `drawn: null` = the project at the top of the list has nothing to draw.
  const [settled, setSettled] = useState<{ cacheKey: string; drawn: DrawnPlan | null } | null>(() => {
    const drawn = plans.get(cacheKey);
    return drawn ? { cacheKey, drawn } : null;
  });
  // A window without room for the frame shows none (CSS), so the plan behind it is not read either.
  const [shown, setShown] = useState(() => window.matchMedia(FRAME_SHOWN).matches);
  useEffect(() => {
    const media = window.matchMedia(FRAME_SHOWN);
    const change = () => setShown(media.matches);
    media.addEventListener('change', change);
    return () => media.removeEventListener('change', change);
  }, []);

  // How the project is read only matters on a miss of the caches, so the plan follows its key alone: the project's
  // identity and version, the theme and the language. The latest readers are kept for the effect below.
  const read = useRef({ target, inBrowser, online, fallback, t, theme });
  useEffect(() => { read.current = { target, inBrowser, online, fallback, t, theme }; });
  useEffect(() => {
    if (!shown) return;
    let live = true;
    let frame = 0;
    (async () => {
      try {
        const { target: wanted, inBrowser, online, fallback, t, theme } = read.current;
        const project = await readProject(key, wanted, inBrowser, online, fallback);
        if (!live) return;
        const hall = project?.halls[0];
        if (!project || !hall) { setSettled({ cacheKey, drawn: null }); return; }
        // Building the plan is a short piece of blocking work, so it waits for the frame that painted the rest of the screen.
        await new Promise<void>((paint) => { frame = requestAnimationFrame(() => paint()); });
        if (!live) return;
        const drawn = plans.get(cacheKey) ?? remember(plans, cacheKey, drawPlan(project, hall, wanted, t, theme));
        setSettled((current) => (current?.cacheKey === cacheKey && current.drawn === drawn ? current : { cacheKey, drawn }));
      } catch {
        if (live) setSettled({ cacheKey, drawn: null });
      }
    })();
    return () => { live = false; cancelAnimationFrame(frame); };
  }, [cacheKey, key, shown]);

  // A window without room for the frame gets no frame at all (the CSS rule of `.home-plan` says the same).
  if (!shown) return null;
  const current = settled?.cacheKey === cacheKey ? settled : null;
  // The project at the top of the list could not be read, or has no hall: there is nothing to stand beside the list.
  if (current && !current.drawn) return null;
  // While the next plan is being read, the frame keeps the one that was there, with its own caption.
  const drawn = current ? current.drawn : settled?.drawn ?? null;
  const loading = !current;
  return (
    <figure className="home-plan" data-home-plan={drawn?.id} data-home-plan-state={loading ? 'loading' : 'drawn'} data-home-plan-items={drawn?.count} aria-busy={loading || undefined}>
      <div className="home-plan-frame" style={{ background: tokens(theme).ground }} dangerouslySetInnerHTML={{ __html: drawn?.svg ?? '' }} />
      <figcaption className="home-plan-caption">{drawn?.caption ?? target?.name ?? ''}</figcaption>
    </figure>
  );
}
