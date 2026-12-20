/**
 * Application state: the design (rocket), the flight input, analysis
 * settings and display preferences. Persisted to localStorage.
 */

import type { SweepResult, SweepSettings } from '../core/sweep';
import { DEFAULT_SWEEP, runAoaSweep } from '../core/sweep';
import { useMemo } from 'react';
import { deflateSync, inflateSync, strFromU8, strToU8 } from 'fflate';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { AnalysisResult, AnalysisSettings } from '../core/analysis';
import { DEFAULT_SETTINGS, runAnalysis } from '../core/analysis';
import type { FlightData, FlightInput } from '../core/flight';
import type { Material } from '../core/materials';
import { DEFAULT_FLIGHT } from '../core/flight';
import type { ComponentType, Coupler, MassKind, Rocket, RocketComponent } from '../core/model';
import { tubeInnerDiameter } from '../core/geometry';
import { couplerThicknessForEqualZ } from '../core/nakka';
import { createComponent, createMassComponent, emptyRocket, findComponent, isStack } from '../core/model';
import type { OrkImport } from '../core/ork';
import type { StructureSettings } from '../core/structures';
import { defaultRocket, templateFlight, TEMPLATES } from '../core/templates';
import type { UnitSystem } from '../core/units';

export const DESIGN_FORMAT = 'aerostructure-design';
export const DESIGN_VERSION = 1;

export interface DesignFile {
  format: typeof DESIGN_FORMAT;
  version: number;
  savedAt: string;
  rocket: Rocket;
  flight: FlightInput;
  settings: AnalysisSettings;
}

interface AppState {
  rocket: Rocket;
  flight: FlightInput;
  settings: AnalysisSettings;
  units: UnitSystem;
  sweep: SweepSettings;
  selectedId: string | null;

  setSweep: (patch: Partial<SweepSettings>) => void;

  setUnits: (u: UnitSystem) => void;
  select: (id: string | null) => void;
  setRocketName: (name: string) => void;
  setCustomMaterials: (materials: Material[]) => void;
  updateComponent: (id: string, patch: Partial<RocketComponent>) => void;
  addComponent: (type: ComponentType, parentId?: string, kind?: MassKind) => string;
  removeComponent: (id: string) => void;
  moveComponent: (id: string, dir: -1 | 1) => void;
  /** Mark the joint at the aft end of stack part fwdId as bonded (one piece), or not. */
  setBonded: (fwdId: string, bonded: boolean) => void;
  /** Add a coupler centred on the joint at the aft end of stack part fwdId, sized for equal section modulus. */
  addJointCoupler: (fwdId: string) => string;
  setFlight: (patch: Partial<FlightInput>) => void;
  setSettings: (patch: Partial<AnalysisSettings>) => void;
  setStructureSettings: (patch: Partial<StructureSettings>) => void;
  loadTemplate: (id: string) => void;
  newRocket: () => void;
  loadDesign: (file: DesignFile) => void;
  /** Last OpenRocket import report, shown on the Airframe page. Not persisted. */
  orkImport: { fileName: string; result: OrkImport } | null;
  importOrk: (fileName: string, result: OrkImport) => void;
  clearOrkImport: () => void;
}

/** Next stack part after each stack part. */
function nextInStack(components: RocketComponent[]): Map<string, string | null> {
  const stack = components.filter(isStack);
  return new Map(stack.map((c, i) => [c.id, stack[i + 1]?.id ?? null]));
}

/** New component list, dropping bonds whose two parts are no longer neighbours. */
function withComponents(rocket: Rocket, components: RocketComponent[]): Rocket {
  const before = nextInStack(rocket.components);
  const after = nextInStack(components);
  const fixed = components.map((c) =>
    isStack(c) && c.bondedAft && (before.get(c.id) !== after.get(c.id) || after.get(c.id) === null) ? ({ ...c, bondedAft: false } as RocketComponent) : c,
  );
  return { ...rocket, components: fixed };
}

export const useStore = create<AppState>()(
  persist(
    (set, get) => ({
      rocket: defaultRocket(),
      flight: DEFAULT_FLIGHT,
      settings: DEFAULT_SETTINGS,
      sweep: DEFAULT_SWEEP,
      setSweep: (patch) => set((s) => ({ sweep: { ...s.sweep, ...patch } })),
      units: 'SI',
      selectedId: null,

      setUnits: (units) => set({ units }),
      select: (selectedId) => set({ selectedId }),
      setRocketName: (name) => set((s) => ({ rocket: { ...s.rocket, name } })),
      setCustomMaterials: (customMaterials) => set((s) => ({ rocket: { ...s.rocket, customMaterials } })),

      updateComponent: (id, patch) =>
        set((s) => ({
          rocket: withComponents(
            s.rocket,
            s.rocket.components.map((c) => (c.id === id ? ({ ...c, ...patch } as RocketComponent) : c)),
          ),
        })),

      addComponent: (type, parentId, kind) => {
        const s = get();
        const rocket = s.rocket;
        let comp: RocketComponent;
        if (type === 'mass') {
          const pid = parentId ?? rocket.components.filter(isStack).slice(-1)[0]?.id ?? '';
          comp = createMassComponent(rocket, pid, kind ?? 'generic');
        } else if (type === 'coupler' || type === 'finset') {
          const tubes = rocket.components.filter((c) => c.type === 'bodytube');
          const parent = findComponent(rocket, parentId);
          const pid = parent?.type === 'bodytube' ? parent.id : tubes[tubes.length - 1]?.id ?? '';
          comp = createComponent(rocket, type, pid);
        } else {
          comp = createComponent(rocket, type);
        }
        let components: RocketComponent[];
        if (type === 'nosecone') {
          if (rocket.components.some((c) => c.type === 'nosecone')) return '';
          components = [comp, ...rocket.components];
        } else if (type === 'bodytube' || type === 'transition') {
          // Insert after the selected stack component, else at the end of the stack.
          const sel = findComponent(rocket, s.selectedId);
          const anchor = sel && isStack(sel) ? sel : rocket.components.filter(isStack).slice(-1)[0];
          const idx = anchor ? rocket.components.indexOf(anchor) + 1 : rocket.components.length;
          components = [...rocket.components.slice(0, idx), comp, ...rocket.components.slice(idx)];
        } else components = [...rocket.components, comp];
        set({ rocket: withComponents(rocket, components), selectedId: comp.id });
        return comp.id;
      },

      removeComponent: (id) =>
        set((s) => {
          const ids = new Set([id]);
          // Removing a stack component removes everything attached to it.
          for (const c of s.rocket.components) if (!isStack(c) && c.parentId === id) ids.add(c.id);
          return {
            rocket: withComponents(
              s.rocket,
              s.rocket.components.filter((c) => !ids.has(c.id)),
            ),
            selectedId: s.selectedId && ids.has(s.selectedId) ? null : s.selectedId,
          };
        }),

      moveComponent: (id, dir) =>
        set((s) => {
          const comps = [...s.rocket.components];
          const c = comps.find((x) => x.id === id);
          if (!c || !isStack(c) || c.type === 'nosecone') return {};
          const stackIdx = comps.map((x, i) => (isStack(x) ? i : -1)).filter((i) => i >= 0);
          const pos = stackIdx.indexOf(comps.indexOf(c));
          const targetPos = pos + dir;
          if (targetPos < 0 || targetPos >= stackIdx.length) return {};
          const other = comps[stackIdx[targetPos]];
          if (other.type === 'nosecone') return {};
          const a = stackIdx[pos];
          const b = stackIdx[targetPos];
          [comps[a], comps[b]] = [comps[b], comps[a]];
          return { rocket: withComponents(s.rocket, comps) };
        }),

      setBonded: (fwdId, bonded) =>
        set((s) => ({
          rocket: { ...s.rocket, components: s.rocket.components.map((c) => (c.id === fwdId && isStack(c) ? ({ ...c, bondedAft: bonded } as RocketComponent) : c)) },
        })),

      addJointCoupler: (fwdId) => {
        const s = get();
        const stack = s.rocket.components.filter(isStack);
        const i = stack.findIndex((c) => c.id === fwdId);
        const fwd = stack[i];
        const aft = stack[i + 1];
        if (!fwd || !aft) return '';
        // Host the coupler on a body tube next to the joint: the forward one if it is a tube, else the aft one.
        const host = fwd.type === 'bodytube' ? fwd : aft.type === 'bodytube' ? aft : null;
        if (!host || host.type !== 'bodytube') return '';
        const base = createComponent(s.rocket, 'coupler', host.id) as Coupler;
        const t = couplerThicknessForEqualZ(host.outerDiameter, tubeInnerDiameter(host));
        // About a calibre each side of the joint, but never past the end of a short part (a tail cone, say).
        const half = base.length / 2;
        const fwdSide = Math.min(half, fwd.length);
        const aftSide = Math.min(half, aft.length);
        const coupler: Coupler = {
          ...base,
          name: `${fwd.name} / ${aft.name} coupler`,
          length: Math.round((fwdSide + aftSide) * 1e6) / 1e6,
          position: host === fwd ? { ref: 'bottom', offset: aftSide } : { ref: 'top', offset: -fwdSide },
          wallThickness: Number.isFinite(t) && t > 0 ? Math.ceil(t * 1e4) / 1e4 : base.wallThickness,
        };
        set({ rocket: withComponents(s.rocket, [...s.rocket.components, coupler]), selectedId: coupler.id });
        return coupler.id;
      },

      setFlight: (patch) => set((s) => ({ flight: { ...s.flight, ...patch } })),
      setSettings: (patch) => set((s) => ({ settings: { ...s.settings, ...patch } })),
      setStructureSettings: (patch) => set((s) => ({ settings: { ...s.settings, structure: { ...s.settings.structure, ...patch } } })),

      loadTemplate: (id) => {
        const t = TEMPLATES.find((x) => x.id === id);
        if (t) set((s) => ({ rocket: t.build(), selectedId: null, orkImport: null, flight: templateFlight(t, s.flight) }));
      },
      newRocket: () => set({ rocket: emptyRocket(), selectedId: null, orkImport: null }),
      orkImport: null,
      importOrk: (fileName, result) => set({ rocket: result.rocket, selectedId: null, orkImport: { fileName, result } }),
      clearOrkImport: () => set({ orkImport: null }),
      loadDesign: (file) =>
        set({
          rocket: file.rocket,
          flight: { ...DEFAULT_FLIGHT, ...file.flight, aoa: { ...DEFAULT_FLIGHT.aoa, ...(file.flight?.aoa ?? {}) } },
          settings: {
            ...DEFAULT_SETTINGS,
            ...file.settings,
            aero: { ...DEFAULT_SETTINGS.aero, ...(file.settings?.aero ?? {}) },
            structure: { ...DEFAULT_SETTINGS.structure, ...(file.settings?.structure ?? {}) },
          },
          selectedId: null,
        }),
    }),
    {
      name: 'aerostructure-calculator',
      version: DESIGN_VERSION,
      partialize: (s) => ({ rocket: s.rocket, flight: s.flight, settings: s.settings, units: s.units, sweep: s.sweep }),
      merge: (persisted, current) => {
        const p = persisted as Partial<AppState> | undefined;
        if (!p) return current;
        return {
          ...current,
          ...p,
          sweep: { ...DEFAULT_SWEEP, ...(p.sweep ?? {}) },
          flight: { ...DEFAULT_FLIGHT, ...(p.flight ?? {}), aoa: { ...DEFAULT_FLIGHT.aoa, ...(p.flight?.aoa ?? {}) } },
          settings: {
            ...DEFAULT_SETTINGS,
            ...(p.settings ?? {}),
            aero: { ...DEFAULT_SETTINGS.aero, ...(p.settings?.aero ?? {}) },
            structure: { ...DEFAULT_SETTINGS.structure, ...(p.settings?.structure ?? {}) },
          },
        };
      },
    },
  ),
);

export function makeDesignFile(): DesignFile {
  const s = useStore.getState();
  return { format: DESIGN_FORMAT, version: DESIGN_VERSION, savedAt: new Date().toISOString(), rocket: s.rocket, flight: s.flight, settings: s.settings };
}

export function parseDesignFile(text: string): DesignFile {
  const data = JSON.parse(text);
  if (!data || data.format !== DESIGN_FORMAT || !data.rocket || !Array.isArray(data.rocket.components)) {
    throw new Error('This file is not an Aerostructure Calculator design (.json saved from this app).');
  }
  if (typeof data.version === 'number' && data.version > DESIGN_VERSION) {
    throw new Error('This design was saved by a newer version of the app.');
  }
  data.rocket.customMaterials ??= [];
  return data as DesignFile;
}

// Single-entry cache so every component asking for the analysis shares one result.
let cache: { rocket: Rocket; flight: FlightInput; settings: AnalysisSettings; result: AnalysisResult } | null = null;

export function analyse(rocket: Rocket, flight: FlightInput, settings: AnalysisSettings): AnalysisResult {
  if (cache && cache.rocket === rocket && cache.flight === flight && cache.settings === settings) return cache.result;
  const result = runAnalysis(rocket, flight, settings);
  cache = { rocket, flight, settings, result };
  return result;
}

/** AoA sweep at the governing instant of the current analysis (null when the analysis has no result). */
export function useSweep(res: AnalysisResult): SweepResult | null {
  const rocket = useStore((s) => s.rocket);
  const settings = useStore((s) => s.settings);
  const sweep = useStore((s) => s.sweep);
  return useMemo(() => {
    if (!res.ok || res.cases.length === 0) return null;
    return runAoaSweep(rocket, res.layout, res.aero, res.cases[res.designIndex].state, settings, sweep);
  }, [res, rocket, settings, sweep]);
}

export function useAnalysis(): AnalysisResult {
  const rocket = useStore((s) => s.rocket);
  const flight = useStore((s) => s.flight);
  const settings = useStore((s) => s.settings);
  return useMemo(() => analyse(rocket, flight, settings), [rocket, flight, settings]);
}

// ---------------------------------------------------------------------------
// Undo / redo for the design (rocket, flight, settings). Not persisted.
// Changes less than COALESCE_MS apart (typing in a field) merge into one step.
// ---------------------------------------------------------------------------

interface Snapshot {
  rocket: Rocket;
  flight: FlightInput;
  settings: AnalysisSettings;
}

const HISTORY_LIMIT = 100;
const COALESCE_MS = 700;

interface HistoryState {
  past: Snapshot[];
  future: Snapshot[];
}

export const useHistory = create<HistoryState>()(() => ({ past: [], future: [] }));

let applying = false;
let lastPush = 0;

const snap = (s: Snapshot): Snapshot => ({ rocket: s.rocket, flight: s.flight, settings: s.settings });

useStore.subscribe((state, prev) => {
  if (applying) return;
  if (state.rocket === prev.rocket && state.flight === prev.flight && state.settings === prev.settings) return;
  const now = Date.now();
  const h = useHistory.getState();
  if (now - lastPush < COALESCE_MS && h.past.length > 0) {
    // Same burst of edits: keep the snapshot from before the burst.
    useHistory.setState({ future: [] });
  } else {
    useHistory.setState({ past: [...h.past, snap(prev)].slice(-HISTORY_LIMIT), future: [] });
  }
  lastPush = now;
});

function apply(s: Snapshot) {
  applying = true;
  useStore.setState({ rocket: s.rocket, flight: s.flight, settings: s.settings });
  applying = false;
  lastPush = 0;
}

export function undo(): boolean {
  const h = useHistory.getState();
  const prev = h.past[h.past.length - 1];
  if (!prev) return false;
  const cur = snap(useStore.getState());
  useHistory.setState({ past: h.past.slice(0, -1), future: [cur, ...h.future].slice(0, HISTORY_LIMIT) });
  apply(prev);
  return true;
}

export function redo(): boolean {
  const h = useHistory.getState();
  const next = h.future[0];
  if (!next) return false;
  const cur = snap(useStore.getState());
  useHistory.setState({ past: [...h.past, cur].slice(-HISTORY_LIMIT), future: h.future.slice(1) });
  apply(next);
  return true;
}

/** Forget the history (tests). */
export function clearHistory() {
  useHistory.setState({ past: [], future: [] });
  lastPush = 0;
}

// ---------------------------------------------------------------------------
// Share by link: the design file, deflated and base64url-encoded, in ?d=
// ---------------------------------------------------------------------------

export const SHARE_PARAM = 'd';

function toBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(s: string): Uint8Array {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

const LINK_MAX_ROWS = 120;

/**
 * Flight data for a share link: the ascent only (loads are not computed after
 * apogee), thinned to LINK_MAX_ROWS evenly spaced samples that always keep the
 * first, maximum-velocity and apogee samples.
 */
export function compactFlightData(csv: FlightData): FlightData {
  let apo = 0;
  for (let i = 1; i < csv.h.length; i++) if (csv.h[i] > csv.h[apo]) apo = i;
  const end = Math.min(csv.t.length - 1, apo + 2);
  const keep = new Set<number>([0, apo, end]);
  if (csv.v) {
    let vmax = 0;
    for (let i = 1; i <= end; i++) if (csv.v[i] > csv.v[vmax]) vmax = i;
    keep.add(vmax);
  }
  const n = end + 1;
  if (n <= LINK_MAX_ROWS) for (let i = 0; i < n; i++) keep.add(i);
  else for (let k = 0; k < LINK_MAX_ROWS; k++) keep.add(Math.round((k * end) / (LINK_MAX_ROWS - 1)));
  const idx = [...keep].sort((a, b) => a - b);
  return { ...csv, t: idx.map((i) => csv.t[i]), h: idx.map((i) => csv.h[i]), v: csv.v ? idx.map((i) => csv.v![i]) : null };
}

/** Flight data packed for a link: integer deltas of ms, cm and cm/s. */
interface PackedFlight {
  f: string;
  t: number[];
  h: number[];
  v: number[] | null;
}

const deltas = (a: number[], scale: number) => a.map((x, i) => Math.round(x * scale) - (i ? Math.round(a[i - 1] * scale) : 0));
const undelta = (d: number[], scale: number) => {
  let acc = 0;
  return d.map((x) => (acc += x) / scale);
};

function packFlight(csv: FlightData): PackedFlight {
  const c = compactFlightData(csv);
  return { f: c.fileName, t: deltas(c.t, 1000), h: deltas(c.h, 100), v: c.v ? deltas(c.v, 100) : null };
}

function unpackFlight(p: PackedFlight): FlightData {
  return { fileName: p.f, t: undelta(p.t, 1000), h: undelta(p.h, 100), v: p.v ? undelta(p.v, 100) : null };
}

/** Encode a design file for a share link (flight data compacted and packed). */
export function encodeDesign(file: DesignFile): string {
  const csv = file.flight.csv;
  const compact = csv ? { ...file, flight: { ...file.flight, csv: null, csvPacked: packFlight(csv) } } : file;
  return toBase64Url(deflateSync(strToU8(JSON.stringify(compact)), { level: 9 }));
}

/** Decode a share-link payload; throws with a readable message when it is not a design. */
export function decodeDesign(payload: string): DesignFile {
  let text: string;
  try {
    text = strFromU8(inflateSync(fromBase64Url(payload)));
  } catch {
    throw new Error('This link is damaged or incomplete. Ask for the link again.');
  }
  try {
    const data = JSON.parse(text);
    if (data?.flight?.csvPacked) {
      data.flight.csv = unpackFlight(data.flight.csvPacked);
      delete data.flight.csvPacked;
      text = JSON.stringify(data);
    }
  } catch {
    /* parseDesignFile reports it */
  }
  return parseDesignFile(text);
}

/** Full share URL for the current design, opening on the given route. */
export function shareUrl(route = '/airframe'): string {
  const { origin, pathname } = window.location;
  return `${origin}${pathname}?${SHARE_PARAM}=${encodeDesign(makeDesignFile())}#${route}`;
}
