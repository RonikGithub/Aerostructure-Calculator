/**
 * Angle-of-attack sweep.
 *
 * Holds one flight state fixed (q, Mach, sensed acceleration, propellant: by
 * default the governing instant of the analysis) and re-runs the station loads
 * and structural checks over a range of α. Gives the factor of safety of each
 * section against α, the peak loads, and the allowable α at which the lowest
 * section margin reaches zero.
 */

import type { AnalysisSettings } from './analysis';
import { loadOptions, nakkaForCase } from './analysis';
import type { AeroSummary } from './aero';
import type { Layout } from './geometry';
import type { FlightState } from './loads';
import { computeStationLoads, makeGrid } from './loads';
import type { Rocket } from './model';
import { checkStructure } from './structures';

export interface SweepSettings {
  /** rad */
  alphaMin: number;
  alphaMax: number;
  /** Number of α values, including both ends. */
  points: number;
}

export const DEFAULT_SWEEP: SweepSettings = { alphaMin: (0.5 * Math.PI) / 180, alphaMax: (15 * Math.PI) / 180, points: 30 };

export interface SweepMemberSeries {
  id: string;
  name: string;
  kind: 'tube' | 'nose' | 'transition' | 'joint';
  sfRequired: number;
  /** Governing SF (lowest of strength, shell and column buckling) at each α. */
  sf: number[];
  sfStrength: number[];
  sfBuckling: number[];
  margin: number[];
}

export interface SweepResult {
  base: FlightState;
  alpha: number[];
  normalForce: number[];
  /** Largest |M| along the airframe, detailed method. */
  peakMoment: number[];
  peakMomentAt: number[];
  /** Nakka two-force M_max (NaN when the method does not apply). */
  nakkaMoment: number[];
  /** Largest equivalent axial load N + 2M/R over the tubes. */
  peakPeq: number[];
  minMargin: number[];
  governing: string[];
  members: SweepMemberSeries[];
  /** α where the lowest section margin first reaches zero (linear interpolation); null if never within the range. */
  alphaAllowable: number | null;
  /** Section that sets alphaAllowable. */
  allowableBy: string | null;
  /** Loads at the allowable α. */
  atAllowable: { peakMoment: number; normalForce: number; peakPeq: number } | null;
}

export function alphaValues(s: SweepSettings): number[] {
  const n = Math.max(2, Math.round(s.points));
  return Array.from({ length: n }, (_, i) => s.alphaMin + ((s.alphaMax - s.alphaMin) * i) / (n - 1));
}

/** Sections (tubes, nose, transitions) and joints that have a coupler or shoulder. */
export function runAoaSweep(rocket: Rocket, layout: Layout, aero: AeroSummary, base: FlightState, settings: AnalysisSettings, sweep: SweepSettings = DEFAULT_SWEEP): SweepResult {
  const alpha = alphaValues(sweep);
  const opts = loadOptions(settings);
  const grid = makeGrid(layout, settings.stations);
  const out: SweepResult = {
    base,
    alpha,
    normalForce: [],
    peakMoment: [],
    peakMomentAt: [],
    nakkaMoment: [],
    peakPeq: [],
    minMargin: [],
    governing: [],
    members: [],
    alphaAllowable: null,
    allowableBy: null,
    atAllowable: null,
  };
  const byId = new Map<string, SweepMemberSeries>();
  const series = (id: string, name: string, kind: SweepMemberSeries['kind'], sfRequired: number) => {
    let s = byId.get(id);
    if (!s) {
      s = { id, name, kind, sfRequired, sf: [], sfStrength: [], sfBuckling: [], margin: [] };
      byId.set(id, s);
      out.members.push(s);
    }
    return s;
  };

  for (const a of alpha) {
    const loads = computeStationLoads(rocket, layout, { ...base, alpha: a, label: `α = ${((a * 180) / Math.PI).toFixed(2)}°` }, opts, grid);
    const st = checkStructure(rocket, layout, [loads], settings.structure);
    out.normalForce.push(loads.normal.total);
    out.peakMoment.push(Math.abs(loads.peaks.moment));
    out.peakMomentAt.push(loads.peaks.momentAt);
    out.nakkaMoment.push(nakkaForCase(layout, aero, loads)?.result.Mmax ?? NaN);
    let peq = 0;
    let minM = Infinity;
    let gov = '';
    for (const m of st.members) {
      const s = series(m.id, m.name, m.kind, m.sfRequired);
      s.sf.push(m.governing.sf);
      s.sfStrength.push(m.sfStrength);
      s.sfBuckling.push(Math.min(m.sfBuckling, m.sfColumn));
      s.margin.push(m.governing.margin);
      if (m.kind === 'tube') peq = Math.max(peq, m.maxPeq);
      if (m.governing.margin < minM) {
        minM = m.governing.margin;
        gov = m.name;
      }
    }
    for (const j of st.joints) {
      if (j.elementKind === 'none' || j.elementKind === 'bonded') continue;
      const s = series(`joint@${j.x.toFixed(4)}`, `Joint ${j.fwdName} / ${j.aftName}`, 'joint', j.sfRequired);
      s.sf.push(j.sfStrength);
      s.sfStrength.push(j.sfStrength);
      s.sfBuckling.push(Infinity);
      s.margin.push(j.margin);
      if (j.margin < minM) {
        minM = j.margin;
        gov = s.name;
      }
    }
    out.peakPeq.push(peq);
    out.minMargin.push(minM);
    out.governing.push(gov);
  }

  // Allowable α: first sign change of the lowest margin, refined by bisection.
  const evalAt = (a: number) => {
    const loads = computeStationLoads(rocket, layout, { ...base, alpha: a }, opts, grid);
    const st = checkStructure(rocket, layout, [loads], settings.structure);
    const peq = Math.max(0, ...st.members.filter((x) => x.kind === 'tube').map((x) => x.maxPeq));
    const at = { peakMoment: Math.abs(loads.peaks.moment), normalForce: loads.normal.total, peakPeq: peq };
    let m = Infinity;
    let by = '';
    for (const x of st.members) if (x.governing.margin < m) [m, by] = [x.governing.margin, x.name];
    for (const x of st.joints) if (x.elementKind !== 'none' && x.elementKind !== 'bonded' && x.margin < m) [m, by] = [x.margin, `Joint ${x.fwdName} / ${x.aftName}`];
    return { m, by, at };
  };
  const k = out.minMargin.findIndex((m) => m < 0);
  if (k === 0) {
    out.alphaAllowable = alpha[0];
    out.allowableBy = out.governing[0];
    out.atAllowable = evalAt(alpha[0]).at;
  } else if (k > 0) {
    let lo = alpha[k - 1];
    let hi = alpha[k];
    for (let it = 0; it < 40 && hi - lo > 1e-7; it++) {
      const mid = (lo + hi) / 2;
      if (evalAt(mid).m >= 0) lo = mid;
      else hi = mid;
    }
    out.alphaAllowable = (lo + hi) / 2;
    out.allowableBy = evalAt(hi).by;
    out.atAllowable = evalAt(out.alphaAllowable).at;
  }
  return out;
}
