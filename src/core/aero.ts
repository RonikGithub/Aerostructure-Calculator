/**
 * Aerodynamics for structural loads.
 *
 * Normal force follows the Barrowman method (Nakka, Appendix B):
 *   N_c = q · A_ref · (CNα)_c · α
 * - Nose (and any diameter step): slender-body theory, dN/dx = 2 q α dS/dx.
 *   Integrated over the nose this gives CNα = 2 (per rad) acting at
 *   x_cp = L − V/S_base, which reproduces Barrowman's CP for every shape.
 * - Fins: Barrowman's finset formula with body interference
 *   K = 1 + f·R/(s + R), f = 1 for 3–4 fins and 0.5 for 6 fins.
 *   Optional subsonic compressibility (Diederich form, β = √(1 − M²)).
 *   Above Mach 1.5 the fins use linearised supersonic (Ackeret) thin-plate
 *   theory, CNα = 4/√(M² − 1) per panel, with the CP at the mid-chord of the
 *   mean aerodynamic chord. Between Mach 0.9 and 1.5 both are blended linearly.
 * - Optional body lift (Galejs): C_N = K · (A_plan / A_ref) · α², K = 1.1.
 */

import type { Layout } from './geometry';
import { finArea, finCpFromRootLE, finMidChordLength, finSliceHeight, finAxialExtent, noseBaseDiameter, noseProperties, stackEndDiameters, stackProfileProperties, stackRadiusAt } from './geometry';
import type { FinSet, Rocket } from './model';
import { isStack } from './model';

export interface AeroOptions {
  /** Apply Mach effects to fin lift: subsonic compressibility to M 0.9, supersonic theory above M 1.5. */
  compressibility: boolean;
  /** Include Galejs body lift (non-linear in α). */
  bodyLift: boolean;
}

export const DEFAULT_AERO_OPTIONS: AeroOptions = { compressibility: true, bodyLift: true };

export interface AeroContribution {
  id: string;
  name: string;
  kind: 'nose' | 'transition' | 'step' | 'fins';
  /** Normal-force coefficient slope, per radian, referenced to A_ref. */
  cna: number;
  /** Centre of pressure station, m from the nose tip. */
  xcp: number;
}

export interface AeroSummary {
  refDiameter: number;
  refArea: number;
  mach: number;
  /** Total linear CNα (nose + steps + fins), per radian. */
  cna: number;
  /** Linear-theory CP (Barrowman), m from the nose tip. */
  xcp: number;
  contributions: AeroContribution[];
  /** Side-view planform area of the body (nose + tubes), m². */
  bodyPlanformArea: number;
  bodyPlanformCentroid: number;
}

const GALEJS_K = 1.1;

export function compressibilityBeta(mach: number): number {
  const M = Math.min(Math.max(mach, 0), 0.9);
  return Math.sqrt(1 - M * M);
}

/** Upper end of the subsonic fin method and start of the supersonic one. */
export const FIN_SUBSONIC_MAX_MACH = 0.9;
export const FIN_SUPERSONIC_MIN_MACH = 1.5;

export type FinRegime = 'subsonic' | 'transonic' | 'supersonic';

/** Which fin method applies, and the weight of the supersonic value (0 to 1). */
export function finRegime(mach: number, compressibility = true): { regime: FinRegime; w: number } {
  if (!compressibility || mach <= FIN_SUBSONIC_MAX_MACH) return { regime: 'subsonic', w: 0 };
  if (mach >= FIN_SUPERSONIC_MIN_MACH) return { regime: 'supersonic', w: 1 };
  return { regime: 'transonic', w: (mach - FIN_SUBSONIC_MAX_MACH) / (FIN_SUPERSONIC_MIN_MACH - FIN_SUBSONIC_MAX_MACH) };
}

/** Fin–body interference factor K = 1 + f·R/(s + R). */
export function finInterference(f: FinSet, bodyRadius: number): number {
  return 1 + ((f.count <= 4 ? 1 : 0.5) * bodyRadius) / (f.span + bodyRadius);
}

/** Barrowman subsonic finset CNα (per radian, referenced to the area of diameter d). */
export function finsetCnaSubsonic(f: FinSet, bodyRadius: number, refDiameter: number, mach = 0, compressibility = false): number {
  const s = f.span;
  const N = f.count;
  if (s <= 0 || N <= 0 || f.rootChord + f.tipChord <= 0) return 0;
  const K = finInterference(f, bodyRadius);
  const beta = compressibility ? compressibilityBeta(mach) : 1;
  const l = finMidChordLength(f);
  const term = (beta * 2 * l) / (f.rootChord + f.tipChord);
  return (K * 4 * N * (s / refDiameter) ** 2) / (1 + Math.sqrt(1 + term * term));
}

/**
 * Supersonic finset CNα from linearised (Ackeret) thin-plate theory:
 * each panel has CNα = 4/β on its own area, β = √(M² − 1); n fins act as n/2
 * panels normal to the flow (Barrowman), times the body interference K.
 */
export function finsetCnaSupersonic(f: FinSet, bodyRadius: number, refDiameter: number, mach: number): number {
  if (f.span <= 0 || f.count <= 0 || mach <= 1) return 0;
  const beta = Math.sqrt(mach * mach - 1);
  const Aref = (Math.PI * refDiameter * refDiameter) / 4;
  return (finInterference(f, bodyRadius) * (f.count / 2) * (4 / beta) * finArea(f)) / Aref;
}

/** Finset CNα at Mach M: subsonic Barrowman, supersonic Ackeret, blended between Mach 0.9 and 1.5. */
export function finsetCna(f: FinSet, bodyRadius: number, refDiameter: number, mach = 0, compressibility = false): number {
  const { regime, w } = finRegime(mach, compressibility);
  if (regime === 'subsonic') return finsetCnaSubsonic(f, bodyRadius, refDiameter, mach, compressibility);
  const sup = finsetCnaSupersonic(f, bodyRadius, refDiameter, Math.max(mach, FIN_SUPERSONIC_MIN_MACH));
  if (regime === 'supersonic') return finsetCnaSupersonic(f, bodyRadius, refDiameter, mach);
  const sub = finsetCnaSubsonic(f, bodyRadius, refDiameter, FIN_SUBSONIC_MAX_MACH, true);
  return sub + w * (sup - sub);
}

/** Mean aerodynamic chord of a trapezoidal fin and the axial station of its leading edge (from the root LE). */
export function finMac(f: FinSet): { mac: number; xLE: number } {
  const Cr = f.rootChord;
  const Ct = f.tipChord;
  const sum = Cr + Ct;
  if (sum <= 0) return { mac: 0, xLE: 0 };
  return { mac: (2 / 3) * (sum - (Cr * Ct) / sum), xLE: (f.sweep * (Cr + 2 * Ct)) / (3 * sum) };
}

/** Fin CP aft of the root LE: Barrowman subsonic, mid-MAC supersonic, blended between. */
export function finCpAt(f: FinSet, mach = 0, compressibility = false): number {
  const { w } = finRegime(mach, compressibility);
  const sub = finCpFromRootLE(f);
  if (w === 0) return sub;
  const { mac, xLE } = finMac(f);
  const sup = xLE + 0.5 * mac;
  return sub + w * (sup - sub);
}

function finBodyRadius(rocket: Rocket, f: FinSet): number {
  const parent = rocket.components.find((c) => c.id === f.parentId);
  if (parent?.type === 'bodytube') return parent.outerDiameter / 2;
  if (parent && isStack(parent)) return stackEndDiameters(rocket, parent).aft / 2;
  return 0.05;
}

/** Diameter steps between consecutive stack components (nose base to tube, tube to tube). */
function diameterSteps(rocket: Rocket, layout: Layout): Array<{ x: number; dS: number; name: string; id: string }> {
  const out: Array<{ x: number; dS: number; name: string; id: string }> = [];
  for (const j of layout.joints) {
    const d1 = stackEndDiameters(rocket, j.fwd.c).aft;
    const d2 = stackEndDiameters(rocket, j.aft.c).fore;
    const dS = (Math.PI / 4) * (d2 * d2 - d1 * d1);
    if (Math.abs(dS) > 1e-10) out.push({ x: j.x, dS, name: `Step at ${j.aft.c.name}`, id: j.aft.c.id });
  }
  return out;
}

function bodyPlanform(rocket: Rocket, layout: Layout): { area: number; centroid: number } {
  let area = 0;
  let moment = 0;
  for (const s of layout.stack) {
    if (s.c.type === 'bodytube') {
      const a = s.c.outerDiameter * s.c.length;
      area += a;
      moment += a * (s.x0 + s.x1) / 2;
    } else {
      const props = stackProfileProperties(rocket, s.c, 120);
      area += props.planformArea;
      moment += props.planformArea * (s.x0 + props.planformCentroid);
    }
  }
  return { area, centroid: area > 0 ? moment / area : 0 };
}

export function barrowman(rocket: Rocket, layout: Layout, mach = 0, opts: AeroOptions = DEFAULT_AERO_OPTIONS): AeroSummary {
  const A = layout.refArea;
  const contributions: AeroContribution[] = [];
  for (const s of layout.stack) {
    if (s.c.type !== 'nosecone') continue;
    const R = noseBaseDiameter(rocket, s.c) / 2;
    const props = noseProperties(s.c, R, 200);
    const Sb = Math.PI * R * R;
    contributions.push({ id: s.c.id, name: s.c.name, kind: 'nose', cna: (2 * Sb) / A, xcp: s.x0 + props.xcp });
  }
  // Transitions: slender body, CNα = 2 (S_aft − S_fore) / A_ref (Barrowman).
  for (const s of layout.stack) {
    if (s.c.type !== 'transition') continue;
    const props = stackProfileProperties(rocket, s.c, 200);
    const dS = props.aftArea - props.foreArea;
    if (Math.abs(dS) < 1e-12) continue;
    contributions.push({ id: s.c.id, name: s.c.name, kind: 'transition', cna: (2 * dS) / A, xcp: s.x0 + props.xcp });
  }
  for (const st of diameterSteps(rocket, layout)) {
    contributions.push({ id: st.id, name: st.name, kind: 'step', cna: (2 * st.dS) / A, xcp: st.x });
  }
  for (const c of rocket.components) {
    if (c.type !== 'finset') continue;
    const p = layout.placed.get(c.id);
    if (!p) continue;
    const cna = finsetCna(c, finBodyRadius(rocket, c), layout.refDiameter, mach, opts.compressibility);
    contributions.push({ id: c.id, name: c.name, kind: 'fins', cna, xcp: p.x0 + finCpAt(c, mach, opts.compressibility) });
  }
  const cna = contributions.reduce((s, c) => s + c.cna, 0);
  const xcp = cna !== 0 ? contributions.reduce((s, c) => s + c.cna * c.xcp, 0) / cna : 0;
  const pf = bodyPlanform(rocket, layout);
  return {
    refDiameter: layout.refDiameter,
    refArea: A,
    mach,
    cna,
    xcp,
    contributions,
    bodyPlanformArea: pf.area,
    bodyPlanformCentroid: pf.centroid,
  };
}

/** CP including body lift at angle of attack α (rad). */
export function cpWithBodyLift(aero: AeroSummary, alpha: number): number {
  const a = Math.abs(alpha);
  const cnLin = aero.cna * a;
  const cnBody = (GALEJS_K * aero.bodyPlanformArea * a * a) / aero.refArea;
  const total = cnLin + cnBody;
  if (total <= 0) return aero.xcp;
  return (cnLin * aero.xcp + cnBody * aero.bodyPlanformCentroid) / total;
}

// ---------------------------------------------------------------------------
// Load distributions
// ---------------------------------------------------------------------------

export type LoadSource = 'nose' | 'transition' | 'step' | 'fins' | 'body' | 'drag' | 'thrust';

export interface LineLoad {
  /** Fore and aft stations; x0 === x1 marks a point load. */
  x0: number;
  x1: number;
  /** Total force carried by this piece, N. */
  F: number;
  source: LoadSource;
  componentId?: string;
}

export interface NormalForceBreakdown {
  label: string;
  kind: LoadSource;
  componentId?: string;
  F: number;
  /** Point of action, m. */
  x: number;
}

export interface NormalForceResult {
  loads: LineLoad[];
  breakdown: NormalForceBreakdown[];
  total: number;
  xcp: number;
}

export function normalForceLoads(
  rocket: Rocket,
  layout: Layout,
  q: number,
  alpha: number,
  mach: number,
  opts: AeroOptions = DEFAULT_AERO_OPTIONS,
): NormalForceResult {
  const loads: LineLoad[] = [];
  const breakdown: NormalForceBreakdown[] = [];

  // Nose cones: slender-body distribution, dN = 2 q α dS.
  // Transitions use the same distribution; a boattail gives a negative force.
  for (const s of layout.stack) {
    if (s.c.type === 'bodytube') continue;
    const part = s.c;
    const source: LoadSource = part.type === 'nosecone' ? 'nose' : 'transition';
    const n = 60;
    let Fsum = 0;
    let Fx = 0;
    for (let i = 0; i < n; i++) {
      const a = (part.length * i) / n;
      const b = (part.length * (i + 1)) / n;
      const ra = stackRadiusAt(rocket, part, a);
      const rb = stackRadiusAt(rocket, part, b);
      const dS = Math.PI * (rb * rb - ra * ra);
      const F = 2 * q * alpha * dS;
      if (F !== 0) loads.push({ x0: s.x0 + a, x1: s.x0 + b, F, source, componentId: part.id });
      Fsum += F;
      Fx += F * (s.x0 + (a + b) / 2);
    }
    if (source === 'transition' && Math.abs(Fsum) < 1e-12) continue;
    breakdown.push({ label: part.name, kind: source, componentId: part.id, F: Fsum, x: Fsum !== 0 ? Fx / Fsum : s.x0 + part.length * 0.5 });
  }

  for (const st of diameterSteps(rocket, layout)) {
    const F = 2 * q * alpha * st.dS;
    loads.push({ x0: st.x, x1: st.x, F, source: 'step', componentId: st.id });
    breakdown.push({ label: st.name, kind: 'step', componentId: st.id, F, x: st.x });
  }

  for (const c of rocket.components) {
    if (c.type !== 'finset') continue;
    const p = layout.placed.get(c.id);
    if (!p) continue;
    const cna = finsetCna(c, finBodyRadius(rocket, c), layout.refDiameter, mach, opts.compressibility);
    const F = q * layout.refArea * cna * alpha;
    const x = p.x0 + finCpAt(c, mach, opts.compressibility);
    loads.push({ x0: x, x1: x, F, source: 'fins', componentId: c.id });
    breakdown.push({ label: c.name, kind: 'fins', componentId: c.id, F, x });
  }

  if (opts.bodyLift) {
    const pf = bodyPlanform(rocket, layout);
    const Ftot = q * GALEJS_K * pf.area * alpha * Math.abs(alpha);
    if (pf.area > 0 && Ftot !== 0) {
      for (const s of layout.stack) {
        const n = s.c.type === 'bodytube' ? Math.max(4, Math.ceil(s.c.length / 0.05)) : 30;
        for (let i = 0; i < n; i++) {
          const a = s.x0 + ((s.x1 - s.x0) * i) / n;
          const b = s.x0 + ((s.x1 - s.x0) * (i + 1)) / n;
          const width = stackRadiusAt(rocket, s.c, a - s.x0) + stackRadiusAt(rocket, s.c, b - s.x0);
          const dA = width * (b - a);
          loads.push({ x0: a, x1: b, F: (Ftot * dA) / pf.area, source: 'body' });
        }
      }
      breakdown.push({ label: 'Body lift', kind: 'body', F: Ftot, x: pf.centroid });
    }
  }

  const total = breakdown.reduce((s, b) => s + b.F, 0);
  const xcp = total !== 0 ? breakdown.reduce((s, b) => s + b.F * b.x, 0) / total : 0;
  return { loads, breakdown, total, xcp };
}

// ---------------------------------------------------------------------------
// Drag
// ---------------------------------------------------------------------------

export type DragModel = 'constant' | 'mach';
export type DragDistribution = 'nose' | 'wetted';

/**
 * Drag coefficient. 'mach' scales the subsonic value with a generic transonic
 * rise (peak ≈ 2.2 × Cd0 near Mach 1.05), similar in shape to Nakka RD_body Fig. 1.
 */
export function dragCoefficient(model: DragModel, cd0: number, mach: number): number {
  if (model === 'constant') return cd0;
  const table: Array<[number, number]> = [
    [0, 1.0],
    [0.8, 1.0],
    [0.95, 1.5],
    [1.05, 2.2],
    [1.2, 2.0],
    [1.5, 1.75],
    [2.0, 1.5],
    [3.0, 1.25],
    [5.0, 1.05],
  ];
  const M = Math.max(0, mach);
  for (let i = 0; i + 1 < table.length; i++) {
    const [m0, k0] = table[i];
    const [m1, k1] = table[i + 1];
    if (M <= m1) return cd0 * (k0 + ((k1 - k0) * (M - m0)) / (m1 - m0));
  }
  return cd0 * table[table.length - 1][1];
}

/**
 * Split a total drag force along the airframe.
 * 'nose' puts it all at the nose tip (conservative for compression: Nakka, fusestru).
 * 'wetted' spreads it in proportion to wetted area (body and fins).
 */
export function dragLoads(rocket: Rocket, layout: Layout, D: number, distribution: DragDistribution): LineLoad[] {
  if (D === 0) return [];
  if (distribution === 'nose' || layout.stack.length === 0) return [{ x0: 0, x1: 0, F: D, source: 'drag' }];
  const pieces: Array<{ x0: number; x1: number; w: number }> = [];
  for (const s of layout.stack) {
    const n = s.c.type === 'bodytube' ? Math.max(4, Math.ceil(s.c.length / 0.05)) : 30;
    for (let i = 0; i < n; i++) {
      const a = s.x0 + ((s.x1 - s.x0) * i) / n;
      const b = s.x0 + ((s.x1 - s.x0) * (i + 1)) / n;
      const r = stackRadiusAt(rocket, s.c, (a + b) / 2 - s.x0);
      pieces.push({ x0: a, x1: b, w: 2 * Math.PI * r * (b - a) });
    }
  }
  for (const c of rocket.components) {
    if (c.type !== 'finset') continue;
    const p = layout.placed.get(c.id);
    if (!p) continue;
    const [e0, e1] = finAxialExtent(c);
    const n = 12;
    const h = (e1 - e0) / n;
    for (let i = 0; i < n; i++) {
      const hgt = finSliceHeight(c, e0 + (i + 0.5) * h);
      pieces.push({ x0: p.x0 + e0 + i * h, x1: p.x0 + e0 + (i + 1) * h, w: 2 * c.count * hgt * h });
    }
  }
  const sum = pieces.reduce((s, p) => s + p.w, 0);
  if (sum <= 0) return [{ x0: 0, x1: 0, F: D, source: 'drag' }];
  return pieces.map((p) => ({ x0: p.x0, x1: p.x1, F: (D * p.w) / sum, source: 'drag' as const }));
}
