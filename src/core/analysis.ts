/**
 * Orchestrates a full analysis: geometry -> mass -> aero -> station loads for
 * every load case -> structural checks, plus Nakka's hand method for the
 * governing case.
 */

import type { AeroOptions, AeroSummary, DragDistribution, DragModel } from './aero';
import { barrowman, DEFAULT_AERO_OPTIONS, FIN_SUPERSONIC_MIN_MACH } from './aero';
import { atmosphere } from './atmosphere';
import type { FlightHistory, FlightInput } from './flight';
import { designState, historyStates, processFlight } from './flight';
import type { Layout } from './geometry';
import { layoutRocket } from './geometry';
import type { FlightState, LoadOptions, StationLoads } from './loads';
import { computeStationLoads, makeGrid } from './loads';
import type { MassProperties } from './mass';
import { rocketMassProperties } from './mass';
import type { Rocket } from './model';
import type { TwoForceResult } from './nakka';
import { twoForceBeam } from './nakka';
import type { StructureResult, StructureSettings } from './structures';
import { checkStructure, DEFAULT_STRUCTURE_SETTINGS } from './structures';

export interface AnalysisSettings {
  aero: AeroOptions;
  dragModel: DragModel;
  cd0: number;
  dragDistribution: DragDistribution;
  stations: number;
  maxCases: number;
  structure: StructureSettings;
}

export const DEFAULT_SETTINGS: AnalysisSettings = {
  aero: DEFAULT_AERO_OPTIONS,
  dragModel: 'constant',
  cd0: 0.5,
  dragDistribution: 'nose',
  stations: 601,
  maxCases: 120,
  structure: DEFAULT_STRUCTURE_SETTINGS,
};

export interface Stability {
  cg: number;
  cp: number;
  /** Static margin in calibres */
  margin: number;
}

export interface NakkaComparison {
  Nn: number;
  Nf: number;
  xNoseCp: number;
  xFinCp: number;
  xCg: number;
  x1: number;
  x2: number;
  result: TwoForceResult;
}

export interface Envelope {
  x: number[];
  momentMax: number[];
  momentMin: number[];
  shearMax: number[];
  shearMin: number[];
  axialMax: number[];
  axialMin: number[];
}

export interface CaseSeries {
  t: number[];
  peakMoment: number[];
  peakCompression: number[];
  normalForce: number[];
}

export interface AnalysisResult {
  ok: boolean;
  layout: Layout;
  massLoaded: MassProperties;
  massBurnout: MassProperties;
  aero: AeroSummary;
  stabilityLoaded: Stability;
  stabilityBurnout: Stability;
  cases: StationLoads[];
  /** Index of the case with the largest bending moment */
  designIndex: number;
  history: FlightHistory | null;
  caseSeries: CaseSeries | null;
  envelope: Envelope;
  nakka: NakkaComparison | null;
  structure: StructureResult | null;
  warnings: string[];
}

function stability(layout: Layout, mp: MassProperties, aero: AeroSummary): Stability {
  return { cg: mp.cg, cp: aero.xcp, margin: (aero.xcp - mp.cg) / layout.refDiameter };
}

export function loadOptions(s: AnalysisSettings): LoadOptions {
  return { aero: s.aero, dragModel: s.dragModel, cd0: s.cd0, dragDistribution: s.dragDistribution, stations: s.stations };
}

export function nakkaForCase(layout: Layout, aero: AeroSummary, loads: StationLoads): NakkaComparison | null {
  const { q, alpha } = loads.state;
  // Nakka's two forces: the nose force (with any body transitions ahead of the CG)
  // and the fin force (with transitions and steps aft of the CG, e.g. a boattail).
  const xCg0 = loads.mass.cg;
  const body = (c: (typeof aero.contributions)[number]) => c.kind === 'transition' || c.kind === 'step';
  const noses = aero.contributions.filter((c) => c.kind === 'nose' || (body(c) && c.xcp < xCg0));
  const fins = aero.contributions.filter((c) => c.kind === 'fins' || (body(c) && c.xcp >= xCg0));
  if (!noses.some((c) => c.kind === 'nose') || !fins.some((c) => c.kind === 'fins')) return null;
  if (noses.length === 0 || fins.length === 0) return null;
  const cnaN = noses.reduce((s, c) => s + c.cna, 0);
  const cnaF = fins.reduce((s, c) => s + c.cna, 0);
  const xNoseCp = noses.reduce((s, c) => s + c.cna * c.xcp, 0) / cnaN;
  const xFinCp = fins.reduce((s, c) => s + c.cna * c.xcp, 0) / cnaF;
  const Nn = q * layout.refArea * cnaN * alpha;
  const Nf = q * layout.refArea * cnaF * alpha;
  const xCg = loads.mass.cg;
  const x1 = xCg - xNoseCp;
  const x2 = xFinCp - xCg;
  if (x1 <= 0 || x2 <= 0) return null;
  return { Nn, Nf, xNoseCp, xFinCp, xCg, x1, x2, result: twoForceBeam({ Nn, Nf, x1, x2 }) };
}

function envelopeOf(cases: StationLoads[]): Envelope {
  const x = cases[0]?.x ?? [];
  const e: Envelope = {
    x,
    momentMax: x.map(() => -Infinity),
    momentMin: x.map(() => Infinity),
    shearMax: x.map(() => -Infinity),
    shearMin: x.map(() => Infinity),
    axialMax: x.map(() => -Infinity),
    axialMin: x.map(() => Infinity),
  };
  for (const c of cases) {
    for (let i = 0; i < x.length; i++) {
      e.momentMax[i] = Math.max(e.momentMax[i], c.moment[i]);
      e.momentMin[i] = Math.min(e.momentMin[i], c.moment[i]);
      e.shearMax[i] = Math.max(e.shearMax[i], c.shear[i]);
      e.shearMin[i] = Math.min(e.shearMin[i], c.shear[i]);
      e.axialMax[i] = Math.max(e.axialMax[i], c.axial[i]);
      e.axialMin[i] = Math.min(e.axialMin[i], c.axial[i]);
    }
  }
  return e;
}

export function validateRocket(rocket: Rocket): string[] {
  const errors: string[] = [];
  const stack = rocket.components.filter((c) => c.type === 'nosecone' || c.type === 'bodytube');
  if (stack.length === 0) errors.push('Add a nose cone and at least one body tube.');
  if (!rocket.components.some((c) => c.type === 'bodytube')) errors.push('Add at least one body tube.');
  for (const c of rocket.components) {
    if (c.type === 'bodytube' && (c.outerDiameter <= 0 || c.length <= 0 || c.wallThickness <= 0 || c.wallThickness * 2 >= c.outerDiameter))
      errors.push(`${c.name}: check length, diameter and wall thickness.`);
    if (c.type === 'nosecone' && (c.length <= 0 || c.wallThickness <= 0)) errors.push(`${c.name}: check length and wall thickness.`);
  }
  return errors;
}

/** Turbulent recovery factor, r ≈ Pr^(1/3) (Anderson, Hypersonic and High-Temperature Gas Dynamics). */
const RECOVERY_FACTOR = 0.89;

/** Above-subsonic warnings: fin method in use and aerodynamic heating. */
function machWarnings(states: FlightState[], flight: FlightInput, settings: AnalysisSettings): string[] {
  const out: string[] = [];
  if (states.length === 0) return out;
  const s = states.reduce((a, b) => (b.mach > a.mach ? b : a), states[0]);
  const M = s.mach;
  if (M <= 0.9) return out;
  if (!settings.aero.compressibility) {
    out.push(`Mach ${M.toFixed(2)}: Mach effects on fin lift are switched off, so fin forces use the incompressible Barrowman value. Barrowman is a subsonic method (Nakka).`);
  } else if (M < FIN_SUPERSONIC_MIN_MACH) {
    out.push(`Mach ${M.toFixed(2)} is transonic: fin lift and CP are blended between subsonic Barrowman (Mach 0.9) and supersonic linear theory (Mach 1.5). Transonic loads are uncertain: use larger margins.`);
  } else {
    out.push(`Mach ${M.toFixed(2)}: fins use linearised supersonic (Ackeret) theory, which ignores tip losses and shock interaction. The nose and body keep slender-body values. Treat supersonic loads and CP as approximate.`);
  }
  if (M >= 2) {
    const T = atmosphere((s.altitude ?? flight.altitude) + flight.siteElevation).T;
    const Tr = T * (1 + RECOVERY_FACTOR * 0.2 * M * M);
    out.push(
      `Mach ${M.toFixed(2)}: skin recovery temperature about ${Math.round(Tr)} K (${Math.round(Tr - 273.15)} °C). Material allowables are room-temperature values; resins soften near 120–180 °C. Check heating and use hot allowables.`,
    );
  }
  return out;
}

export function runAnalysis(rocket: Rocket, flight: FlightInput, settings: AnalysisSettings = DEFAULT_SETTINGS): AnalysisResult {
  const layout = layoutRocket(rocket);
  const warnings: string[] = [];
  const massLoaded = rocketMassProperties(rocket, layout, 1);
  const massBurnout = rocketMassProperties(rocket, layout, 0);
  const errors = validateRocket(rocket);

  // States
  let states: FlightState[] = [];
  let history: FlightHistory | null = null;
  if (flight.source === 'csv') {
    if (flight.csv) {
      history = processFlight(flight.csv, flight);
      warnings.push(...history.warnings);
      states = historyStates(history, settings.maxCases).states;
    } else warnings.push('Load a flight-data CSV, or switch to maximum velocity or dynamic pressure.');
  } else states = [designState(flight)];

  const designMach = states.length ? states.reduce((a, s) => (s.q > a.q ? s : a), states[0]).mach : 0;
  const aero = barrowman(rocket, layout, designMach, settings.aero);
  const aero0 = barrowman(rocket, layout, 0, settings.aero);
  const stabilityLoaded = stability(layout, massLoaded, aero0);
  const stabilityBurnout = stability(layout, massBurnout, aero0);
  if (stabilityLoaded.margin < 1 || stabilityBurnout.margin < 1) {
    warnings.push('Static margin is below 1 calibre. Nakka notes bending loads can far exceed axial loads on a marginally stable rocket.');
  }

  if (errors.length || states.length === 0) {
    return {
      ok: false,
      layout,
      massLoaded,
      massBurnout,
      aero,
      stabilityLoaded,
      stabilityBurnout,
      cases: [],
      designIndex: 0,
      history,
      caseSeries: null,
      envelope: envelopeOf([]),
      nakka: null,
      structure: null,
      warnings: [...errors, ...warnings],
    };
  }

  const opts = loadOptions(settings);
  const grid = makeGrid(layout, settings.stations);
  const cases = states.map((s) => computeStationLoads(rocket, layout, s, opts, grid));
  const seen = new Set<string>();
  for (const c of cases) {
    for (const w of c.warnings) {
      const key = w.replace(/"[^"]*"/, '');
      if (!seen.has(key)) {
        seen.add(key);
        warnings.push(w);
      }
    }
  }
  warnings.push(...machWarnings(states, flight, settings));

  let designIndex = 0;
  for (let i = 0; i < cases.length; i++) if (Math.abs(cases[i].peaks.moment) > Math.abs(cases[designIndex].peaks.moment)) designIndex = i;

  const caseSeries: CaseSeries | null = history
    ? {
        t: cases.map((c) => c.state.time ?? 0),
        peakMoment: cases.map((c) => Math.abs(c.peaks.moment)),
        peakCompression: cases.map((c) => c.peaks.compression),
        normalForce: cases.map((c) => c.normal.total),
      }
    : null;

  const structure = checkStructure(rocket, layout, cases, settings.structure);
  const nakka = nakkaForCase(layout, aero, cases[designIndex]);
  if (!nakka) warnings.push("Nakka's two-force method needs a nose cone, fins, and the CG between the nose CP and the fin CP.");

  return {
    ok: true,
    layout,
    massLoaded,
    massBurnout,
    aero,
    stabilityLoaded,
    stabilityBurnout,
    cases,
    designIndex,
    history,
    caseSeries,
    envelope: envelopeOf(cases),
    nakka,
    structure,
    warnings,
  };
}
