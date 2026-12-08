// The hall plan on the start screen: the 2D view's own scene and palette (buildHallPrims → projectPlan, palette2d), drawn
// small in the layers the 2D view shows by default and at the detail it shows when zoomed out. The geometry is the
// project's own. Only a first run shows something the user did not make — the built-in example hall that sits under the
// start screen — and the caption says so.
import { useEffect, useMemo, useState } from 'react';
import { buildHallPrims, LAYERS, projectPlan, type DrawList2D, type LayerId, type Project } from '@aidc/core';
import { api, type ProjectListItem } from '../app/api.ts';
import { readOfflineProject, readProjectDraft } from '../app/projectDrafts.ts';
import { useApp } from '../store/appStore.ts';
import { useI18n } from '../i18n/index.ts';
import { canvasStyle, tokens, type Theme2D } from '../view2d/palette2d.ts';

/** The layers the 2D view shows until the user picks others. */
const DEFAULT_LAYERS: ReadonlySet<LayerId> = new Set(LAYERS.filter((layer) => layer.defaultOn).map((layer) => layer.id));
/** What the 2D view draws when zoomed out: whole footprints, no ticks or tags. */
const FIGURE_LOD = 1;
/** margin around the hall, in metres of the plan */
const MARGIN = 0.4;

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
  return { width, height, count: parts.length, svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="${escape(label)}">${parts.join('')}</svg>` };
}

/** Projects already fetched for the figure, by id and last change: coming back to Home does not fetch again. */
const fetched = new Map<string, Project | null>();

export function HomeHallPlan({ target, inBrowser, fallback }: { target: ProjectListItem | null; inBrowser: boolean; fallback: Project | null }) {
  const { t } = useI18n();
  const theme: Theme2D = useApp((s) => s.theme) === 'light' ? 'paper' : 'dark';
  const online = useApp((s) => s.serverOnline);
  const [ready, setReady] = useState<{ key: string; project: Project | null } | null>(null);
  const [built, setBuilt] = useState(false);

  // null target = a first run: the example hall that sits under the start screen stands in, and is labelled as an example.
  const key = target ? `${target.id}:${target.savedAt ?? target.updatedAt}` : 'example';
  useEffect(() => {
    let live = true;
    setReady(null);
    setBuilt(false);
    (async () => {
      let project: Project | null;
      if (!target) project = fallback;
      else if (fallback?.id === target.id) project = fallback;
      else if (fetched.has(key)) project = fetched.get(key) ?? null;
      else {
        try {
          // A project kept in this browser is read from there first: it is at hand, and it is there when the server is not.
          project = inBrowser
            ? (await readOfflineProject(target.id)) ?? (await readProjectDraft(target.id))?.project ?? (online ? await api.getProject(target.id) : null)
            : online ? await api.getProject(target.id) : null;
        } catch { project = null; }
        fetched.set(key, project);
      }
      if (live) setReady({ key, project });
    })();
    return () => { live = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps -- the key carries the target's identity and version

  const project = ready?.key === key ? ready.project : undefined;
  const hall = project?.halls[0];
  // Building the plan is a short blocking piece of work, so it waits for the frame that painted the rest of the screen.
  useEffect(() => {
    if (project === undefined) return;
    const frame = requestAnimationFrame(() => setBuilt(true));
    return () => cancelAnimationFrame(frame);
  }, [key, project?.updatedAt, theme]);
  const example = !target;
  const caption = example ? `${t('shell.home.plan.example')} · ${hall?.name ?? ''}` : `${target.name} · ${hall?.name ?? ''}`;
  const figure = useMemo(
    () => (built && project && hall ? planFigure(projectPlan(buildHallPrims(project, null, { hallId: hall.id, detail: 'pod' })), theme, `${t('shell.home.plan.title')} — ${caption}`) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the figure follows the project's version, not object identity
    [built, project?.id, project?.updatedAt, hall?.id, theme, caption],
  );
  if (!figure) return null;
  return (
    <figure className="home-plan" data-home-plan={example ? 'example' : target.id} data-home-plan-items={figure.count}>
      <div className="home-plan-frame" style={{ background: tokens(theme).ground }} dangerouslySetInnerHTML={{ __html: figure.svg }} />
      <figcaption className="home-plan-caption">
        <span>{caption}</span>
      </figcaption>
    </figure>
  );
}
