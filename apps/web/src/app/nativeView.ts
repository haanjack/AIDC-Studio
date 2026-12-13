import { create } from 'zustand';
import type { NativeViewSession, Project } from '@aidc/core';
import type { ViewerApi } from '../viewer/types.ts';
import { api } from './api.ts';
import { useApp } from '../store/appStore.ts';
import { prepareNativeField, type NativeFieldSource } from './nativeField.ts';

export function nativeSceneContext(project: Project, hallId: string, scenario = '', libraryVersion = 0) {
  // records the app stores back into the project as it runs are not part of the scene: a CFD snapshot or the document
  // language must not invalidate an exported scene
  const { updatedAt: _updated, createdAt: _created, thermalSnapshots: _snapshots, locale: _locale, ...content } = project;
  return JSON.stringify([hallId, scenario, libraryVersion, content]);
}
const ended = (session: NativeViewSession | null) => !session || session.phase === 'closed' || session.phase === 'error';
let epoch = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
let sourceContext: string | null = null;
let currentContext: string | null = null;
let checking: Promise<void> | undefined;

interface NativeViewState {
  available: boolean | null;
  unavailable: string;
  session: NativeViewSession | null;
  preparing: boolean;
  error: string;
  connect(): Promise<void>;
  invalidate(context: string): void;
  open(viewer: ViewerApi, context: string, quality: 'normal' | 'high', scale: number, backend: 'forward_plus' | 'gl_compatibility', field?: NativeFieldSource, containment?: 'as-designed' | 'none',blanking?:boolean): Promise<void>;
  close(): Promise<void>;
}

function poll(id: string, run: number, failures = 0) {
  if (timer) clearTimeout(timer);
  const delay = failures === 0 ? 600 : Math.min(10_000, 600 * 2 ** failures);
  timer = setTimeout(() => { void api.nativeViewStatus(id).then(session => {
    if (run !== epoch) return;
    if (currentContext !== sourceContext && !ended(session) && session.phase !== 'closing') session = { ...session, phase: 'stale' };
    useNativeView.setState({ session, error: '' });
    if (!ended(session)) poll(id, run, 0);
  }).catch(error => {
    if (run !== epoch) return;
    const message = error instanceof Error ? error.message : String(error);
    const missing = /\b404\b|not found/i.test(message);
    const prev = useNativeView.getState().session;
    if (missing || failures >= 4) {
      useNativeView.setState({
        error: message,
        ...(prev && prev.id === id ? { session: { ...prev, phase: 'closed' } } : {}),
      });
      return;
    }
    useNativeView.setState({ error: message });
    poll(id, run, failures + 1);
  }); }, delay);
}

export const useNativeView = create<NativeViewState>((set, get) => ({
  available: null, unavailable: '', session: null, preparing: false, error: '',
  connect: () => {
    if (checking) return checking;
    const run = epoch;
    checking = api.nativeViewInfo().then(info => {
      set({ available: info.available, unavailable: info.reason ?? '' });
      if (run === epoch && !get().session && info.active.length) {
        const session = info.active[0]; set({ session }); sourceContext = null;
        // A reloaded browser cannot prove this process matches its current unsaved project.
        void api.nativeViewControl(session.id, 'stale').then(updated => { if (run === epoch) set({ session: updated }); }).catch(error => set({ error: String(error) }));
        poll(session.id, run);
      }
    }).catch(error => set({ available: false, unavailable: String(error) })).finally(() => { checking = undefined; });
    return checking;
  },
  invalidate: context => {
    currentContext = context;
    if (sourceContext === context) return;
    const session = get().session;
    if (!ended(session) && session!.phase !== 'stale' && session!.phase !== 'closing') {
      const run = epoch;
      set({ session: { ...session!, phase: 'stale' } });
      void api.nativeViewControl(session!.id, 'stale').then(updated => { if (run === epoch) set({ session: updated }); }).catch(error => set({ error: String(error) }));
    }
  },
  open: async (viewer, context, quality, scale, backend, field, containment = 'as-designed',blanking) => {
    if (get().preparing) return;
    const run = ++epoch;
    if (timer) clearTimeout(timer);
    set({ preparing: true, error: '' }); sourceContext = context; currentContext = context;
    try {
      const previous = get().session;
      if (!ended(previous)) {
        try {
          await api.nativeViewControl(previous!.id, 'close');
          for (let i = 0; i < 30; i++) {
            if (run !== epoch) return;
            const status = await api.nativeViewStatus(previous!.id).catch(() => null);
            if (!status || ended(status)) break;
            await new Promise(resolve => setTimeout(resolve, 200));
          }
        } catch {
          // Previous session may have already exited (404); continue opening the new session.
        }
        // the old process is gone: never leave a dead 'ready' session on screen if the re-open below fails
        if (run === epoch && !ended(get().session)) set({ session: { ...previous!, phase: 'closed' } });
      }
      if (run !== epoch) return;
      const numerical = field ? await prepareNativeField(field) : undefined;
      if (run !== epoch || currentContext !== context) return;
      const physicalBlanking=field?field.inputs.options.overrides?.blanking:blanking;
      const bytes = await viewer.exportGlb({ native: true, analysis: numerical?.context, containment: numerical?.context.containment ?? containment,...(physicalBlanking===undefined?{}:{blanking:physicalBlanking}) });
      if (run !== epoch) return;
      if (currentContext !== context) throw new Error('Project changed while preparing the native scene.');
      const session = await api.nativeViewOpen(bytes, quality, scale, backend, () => run !== epoch || currentContext !== context, numerical?.packet);
      if (run !== epoch) { await api.nativeViewControl(session.id, 'close'); return; }
      set({ session });
      if (currentContext !== context) get().invalidate(currentContext!);
      poll(session.id, run);
    } catch (error) { if (run === epoch) set({ error: error instanceof Error ? error.message : String(error) }); }
    finally { if (run === epoch) set({ preparing: false }); }
  },
  close: async () => {
    const run = ++epoch;
    if (timer) clearTimeout(timer);
    set({ preparing: false, error: '' });
    const session = get().session;
    if (ended(session)) return;
    try {
      const updated = await api.nativeViewControl(session!.id, 'close');
      if (run === epoch) { set({ session: updated }); poll(session!.id, run); }
    } catch (error) { if (run === epoch) set({ error: String(error) }); }
  },
}));

// The desktop view remains owned and observable when the browser's analysis dialog is closed.
let lastObservedContext: string | null = null;
useApp.subscribe((state, previous) => {
  const nv = useNativeView.getState();
  if (ended(nv.session) && !nv.preparing) {
    lastObservedContext = null;
    return;
  }
  if (state.project !== previous.project || state.hallId !== previous.hallId || state.libraryVersion !== previous.libraryVersion) {
    const context = nativeSceneContext(state.project, state.hallId, '', state.libraryVersion);
    const prevContext = lastObservedContext ?? nativeSceneContext(previous.project, previous.hallId, '', previous.libraryVersion);
    lastObservedContext = context;
    if (context !== prevContext) nv.invalidate(context);
  }
});
