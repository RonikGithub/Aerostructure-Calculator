/**
 * Elastic bending deflection of the airframe under the flight loads.
 *
 * Euler–Bernoulli beam: v'' = M / EI, integrated twice along the stack.
 * The rocket is a free body, so the rigid-body part is arbitrary; it is
 * removed by measuring v from the chord through the nose tip and the tail
 * (v = 0 at both ends). Only the shell wall is counted in EI (couplers,
 * motor cases and internals are ignored), which overstates the deflection.
 * The result is for display: the shape is drawn exaggerated.
 */

import type { Layout } from './geometry';
import { outerRadiusAt, stackComponentAt } from './geometry';
import { getMaterial } from './materials';
import type { Rocket } from './model';
import type { StationLoads } from './loads';
import { tubeSection } from './structures';

export interface Deflection {
  x: number[];
  /** Lateral deflection from the nose-to-tail chord, m (positive = direction of the normal force). */
  v: number[];
  /** Largest |v|, m, and where it occurs */
  maxAbs: number;
  xAtMax: number;
}

/** Bending stiffness EI of the airframe shell at station x, N·m². */
export function airframeEI(rocket: Rocket, layout: Layout, x: number): number {
  const s = stackComponentAt(layout, x);
  if (!s) return 0;
  const R = outerRadiusAt(rocket, layout, x);
  if (R <= 0) return 0;
  const mat = getMaterial(s.c.materialId, rocket.customMaterials);
  return mat.E * tubeSection(2 * R, s.c.wallThickness).I;
}

/**
 * Integrate v'' = M/EI twice (trapezoidal rule) and subtract the chord so that
 * v(x₀) = v(xₙ) = 0. EI values at or below zero are floored to 0.1 % of the
 * largest EI so the slender nose tip cannot divide by zero.
 */
export function deflectionFromMoment(x: number[], M: number[], EI: number[]): Deflection {
  const n = x.length;
  const v = new Array<number>(n).fill(0);
  if (n < 2) return { x, v, maxAbs: 0, xAtMax: x[0] ?? 0 };
  const eiMax = Math.max(...EI);
  const floor = eiMax > 0 ? eiMax * 1e-3 : 1;
  const kappa = M.map((m, i) => m / Math.max(EI[i], floor));
  const theta = new Array<number>(n).fill(0);
  for (let i = 1; i < n; i++) {
    const dx = x[i] - x[i - 1];
    theta[i] = theta[i - 1] + 0.5 * (kappa[i] + kappa[i - 1]) * dx;
    v[i] = v[i - 1] + 0.5 * (theta[i] + theta[i - 1]) * dx;
  }
  const L = x[n - 1] - x[0];
  const vEnd = v[n - 1];
  let maxAbs = 0;
  let xAtMax = x[0];
  for (let i = 0; i < n; i++) {
    v[i] -= L > 0 ? (vEnd * (x[i] - x[0])) / L : 0;
    if (Math.abs(v[i]) > maxAbs) {
      maxAbs = Math.abs(v[i]);
      xAtMax = x[i];
    }
  }
  return { x, v, maxAbs, xAtMax };
}

/** Deflected shape of the stack (nose tip to tail) for one load case. */
export function airframeDeflection(rocket: Rocket, layout: Layout, loads: StationLoads): Deflection {
  const xs: number[] = [];
  const ms: number[] = [];
  const eis: number[] = [];
  for (let i = 0; i < loads.x.length; i++) {
    const x = loads.x[i];
    if (x < 0 || x > layout.stackLength + 1e-9) continue;
    xs.push(x);
    ms.push(loads.moment[i]);
    eis.push(airframeEI(rocket, layout, x));
  }
  return deflectionFromMoment(xs, ms, eis);
}
