/**
 * Richard Nakka's hand methods, implemented as stand-alone functions so they
 * can be shown next to the detailed method and used in the calculators.
 *
 * Sources:
 *  - RD_body.html  "Rocket Body Design Considerations": two-force bending
 *    model (Eq. 2–8), bending stress (Eq. 9–10), drag and inertia compression
 *    (Eq. 11–13), safety factor (Eq. 14), coupler thickness (Eq. 15–16).
 *  - fusestru.html "Rocket Body Structural Strength": wall stress
 *    f = P / (π D t), allowable load P_max = F_collapse · π D t, supersonic drag.
 *  - RD_Appendix_B.html: N = q · A · CNα · α.
 * The equations on those pages are images; forms here were reconstructed from
 * the variable definitions and checked against the worked numbers on the pages.
 */

// ---------------------------------------------------------------------------
// Two-force bending model (RD_body Eq. 4–8)
// ---------------------------------------------------------------------------

export interface TwoForceInput {
  /** Normal force at the nose CP, N. */
  Nn: number;
  /** Normal force at the fin CP, N. */
  Nf: number;
  /** Distance from nose CP to CG, m. */
  x1: number;
  /** Distance from CG to fin CP, m. */
  x2: number;
}

export interface TwoForceResult {
  /** Uniform inertia line load forward of the CG, N/m (positive opposes the normal forces). */
  w1: number;
  /** Uniform inertia line load aft of the CG, N/m. */
  w2: number;
  L: number;
  /** Shear at the CG station. */
  V1: number;
  Mmax: number;
  /** Location of |M|max measured from the nose CP. */
  xMmax: number;
  shear: (x: number) => number;
  moment: (x: number) => number;
}

/**
 * Beam from nose CP (x = 0) to fin CP (x = L = x1 + x2) loaded by Nn and Nf and
 * by uniform inertia loads w1 on [0, x1] and w2 on [x1, L], found from force and
 * moment equilibrium about the CG:
 *   Nn + Nf = w1·x1 + w2·x2
 *   −Nn·x1 + Nf·x2 + w1·x1²/2 − w2·x2²/2 = 0
 */
export function twoForceBeam({ Nn, Nf, x1, x2 }: TwoForceInput): TwoForceResult {
  const L = x1 + x2;
  if (x1 <= 0 || x2 <= 0) {
    const zero = () => 0;
    return { w1: 0, w2: 0, L, V1: 0, Mmax: 0, xMmax: 0, shear: zero, moment: zero };
  }
  const w1 = (2 * x1 * Nn + x2 * (Nn - Nf)) / (x1 * L);
  const w2 = (2 * x2 * Nf + x1 * (Nf - Nn)) / (x2 * L);
  const V1 = Nn - w1 * x1;
  const shear = (x: number) => {
    if (x < 0 || x > L) return 0;
    return x <= x1 ? Nn - w1 * x : V1 - w2 * (x - x1);
  };
  const moment = (x: number) => {
    if (x <= 0 || x >= L) return 0;
    if (x <= x1) return Nn * x - (w1 * x * x) / 2;
    const u = x - x1;
    return Nn * x - w1 * x1 * (x - x1 / 2) - (w2 * u * u) / 2;
  };
  // Candidates for the extreme moment: shear zero crossings and the CG.
  const candidates = [x1];
  if (w1 !== 0) {
    const xa = Nn / w1;
    if (xa > 0 && xa < x1) candidates.push(xa);
  }
  if (w2 !== 0) {
    const xb = x1 + V1 / w2;
    if (xb > x1 && xb < L) candidates.push(xb);
  }
  let Mmax = 0;
  let xMmax = 0;
  for (const c of candidates) {
    const m = moment(c);
    if (Math.abs(m) > Math.abs(Mmax)) {
      Mmax = m;
      xMmax = c;
    }
  }
  return { w1, w2, L, V1, Mmax, xMmax, shear, moment };
}

// ---------------------------------------------------------------------------
// Aerodynamic normal force (Appendix B Eq. 1, RD_body Eq. 2–3)
// ---------------------------------------------------------------------------

export function normalForce(q: number, refArea: number, cna: number, alpha: number): number {
  return q * refArea * cna * alpha;
}

export function dynamicPressure(rho: number, V: number): number {
  return 0.5 * rho * V * V;
}

/** Drag force, F_d = ½ ρ V² C_d A (RD_body Eq. 1). */
export function dragForce(rho: number, V: number, cd: number, area: number): number {
  return 0.5 * rho * V * V * cd * area;
}

/** Supersonic form used in fusestru: F_d = ½ k p M² C_d A (identical to ½ρV²C_dA). */
export function dragForceFromMach(k: number, p: number, mach: number, cd: number, area: number): number {
  return 0.5 * k * p * mach * mach * cd * area;
}

// ---------------------------------------------------------------------------
// Stresses (RD_body Eq. 9–14)
// ---------------------------------------------------------------------------

/** Section modulus of a round tube, Z = π (D⁴ − d⁴) / (32 D). */
export function tubeSectionModulus(D: number, d: number): number {
  if (D <= 0) return 0;
  return (Math.PI * (D ** 4 - d ** 4)) / (32 * D);
}

export function tubeArea(D: number, d: number): number {
  return (Math.PI * (D * D - d * d)) / 4;
}

/** f_b = M / Z */
export function bendingStress(M: number, Z: number): number {
  return Z > 0 ? Math.abs(M) / Z : Infinity;
}

/** f_ca = F_D / A_c */
export function dragCompressiveStress(Fd: number, A: number): number {
  return A > 0 ? Fd / A : Infinity;
}

/** f_cm = m · g · G_max / A_c */
export function inertiaCompressiveStress(mass: number, gMax: number, A: number, g0 = 9.80665): number {
  return A > 0 ? (mass * g0 * gMax) / A : Infinity;
}

/** SF = S_allowable / f_max */
export function safetyFactor(allowable: number, applied: number): number {
  return applied > 0 ? allowable / applied : Infinity;
}

// ---------------------------------------------------------------------------
// Couplers (RD_body Eq. 15–16)
// ---------------------------------------------------------------------------

/**
 * Coupler wall thickness that gives the coupler the same section modulus as the
 * body tube, with the coupler OD equal to the body ID (Nakka's criterion).
 * Solved exactly; Nakka's page uses a closed-form thin-wall version.
 */
export function couplerThicknessForEqualZ(bodyOD: number, bodyID: number): number {
  const Zb = tubeSectionModulus(bodyOD, bodyID);
  const Dc = bodyID;
  const dc4 = Dc ** 4 - (32 * Dc * Zb) / Math.PI;
  if (dc4 <= 0) return Dc / 2;
  return (Dc - Math.pow(dc4, 0.25)) / 2;
}

// ---------------------------------------------------------------------------
// fusestru: axial strength of a thin-walled body tube
// ---------------------------------------------------------------------------

/** Wall stress under axial load, f = P / (π D t), D = mean diameter. */
export function fusestruWallStress(P: number, Dmean: number, t: number): number {
  return P / (Math.PI * Dmean * t);
}

/** Maximum allowable axial load, P_max = F_collapse · π D t, F_collapse = min(F_cc, F_cy). */
export function fusestruMaxLoad(Fcc: number, Fcy: number, Dmean: number, t: number): number {
  return Math.min(Fcc, Fcy) * Math.PI * Dmean * t;
}

/** Nakka: shell (local) buckling should be considered when D/t > 70. */
export const NAKKA_LOCAL_BUCKLING_DT = 70;
/** Nakka (fusestru): cylinders with L/D > 15 may fail as long columns. */
export const NAKKA_COLUMN_LD = 15;
