/**
 * Application state: the design (rocket), the flight input, analysis
 * settings and display preferences. Persisted to localStorage.
 */

import type { SweepResult, SweepSettings } from '../core/sweep';
import { DEFAULT_SWEEP, runAoaSweep } from '../core/sweep';
import { useMemo } from 'react';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { AnalysisResult, AnalysisSettings } from '../core/analysis';
import { DEFAULT_SETTINGS, runAnalysis } from '../core/analysis';
import type { FlightInput } from '../core/flight';
import type { Material } from '../core/materials';
import { DEFAULT_FLIGHT } from '../core/flight';
import type { ComponentType, MassKind, Rocket, RocketComponent } from '../core/model';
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

function withComponents(rocket: Rocket, components: RocketComponent[]): Rocket {
  return { ...rocket, components };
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
