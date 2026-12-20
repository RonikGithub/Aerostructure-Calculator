/**
 * Station loads along the airframe (detailed method).
 *
 * The rocket is treated as a free body in flight (Nakka, RD_body Fig. 2–3).
 * Lateral: aerodynamic normal forces are reacted by the inertia of the real
 * mass distribution, which undergoes a lateral acceleration a_n = ΣN / m and
 * a pitch acceleration θ̈ = M_cg / I_cg (D'Alembert). Axial: drag and thrust
 * are reacted by the inertia of the mass under the sensed acceleration
 * a_s = (T − D) / m. Gravity loads every mass equally and so cancels out of the
 * internal loads.
 *
 * All loads are lumped onto a uniform station grid (linear split between the
 * two neighbouring nodes, which preserves force and first moment exactly), then
 * integrated: V = Σ f forward of the cut, M_{i+1} = M_i + V_i · Δx.
 */

import type { AeroOptions, DragDistribution, DragModel, LineLoad, NormalForceBreakdown } from './aero';
import { dragCoefficient, dragLoads, normalForceLoads } from './aero';
import type { Layout } from './geometry';
import type { MassProperties, MassSegment } from './mass';
import { massProperties, massSegments } from './mass';
import type { Rocket } from './model';

export interface FlightState {
  label: string;
  /** Dynamic pressure, Pa */
  q: number;
  mach: number;
  /** Angle of attack, rad */
  alpha: number;
  /** Sensed axial acceleration (non-gravitational), m/s², positive forward. */
  aSensed: number;
  /** Fraction of propellant remaining, 0–1. */
  propellantFraction: number;
  velocity?: number;
  altitude?: number;
  time?: number;
}

export interface LoadOptions {
  aero: AeroOptions;
  dragModel: DragModel;
  cd0: number;
  dragDistribution: DragDistribution;
  /** Number of stations in the grid. */
  stations: number;
}

export interface StationLoads {
  state: FlightState;
  x: number[];
  /** Shear force just aft of each station, N. */
  shear: number[];
  /** Bending moment at each station, N·m. */
  moment: number[];
  /** Axial force just aft of each station, N, positive in compression. */
  axial: number[];
  /** Lateral aerodynamic line load at each station, N/m (for drawing). */
  aeroLine: number[];
  /** Lateral inertial line load at each station, N/m (for drawing). */
  inertiaLine: number[];
  mass: MassProperties;
  normal: { total: number; xcp: number; breakdown: NormalForceBreakdown[] };
  drag: number;
  cd: number;
  thrust: number;
  /** Station where thrust is applied. */
  thrustStation: number;
  /** Sensed axial acceleration actually used (may differ from input if thrust would be negative). */
  aSensed: number;
  lateralAccel: number;
  pitchAccel: number;
  peaks: {
    moment: number;
    momentAt: number;
    shear: number;
    shearAt: number;
    compression: number;
    compressionAt: number;
    tension: number;
    tensionAt: number;
  };
  warnings: string[];
}

class NodalField {
  readonly v: Float64Array;
  constructor(
    readonly x0: number,
    readonly h: number,
    readonly n: number,
  ) {
    this.v = new Float64Array(n);
  }
  addPoint(x: number, F: number) {
    const s = (x - this.x0) / this.h;
    let i = Math.floor(s);
    if (i < 0) i = 0;
    if (i > this.n - 2) i = this.n - 2;
    let t = s - i;
    if (t < 0) t = 0;
    if (t > 1) t = 1;
    this.v[i] += F * (1 - t);
    this.v[i + 1] += F * t;
  }
  addUniform(a: number, b: number, F: number) {
    const len = b - a;
    if (len <= this.h * 1e-6) {
      this.addPoint((a + b) / 2, F);
      return;
    }
    const pieces = Math.max(1, Math.ceil((2 * len) / this.h));
    const dl = len / pieces;
    for (let k = 0; k < pieces; k++) this.addPoint(a + (k + 0.5) * dl, F / pieces);
  }
  addLoad(l: LineLoad | MassSegment, value: number) {
    this.addUniform(l.x0, l.x1, value);
  }
}

export interface Grid {
  x0: number;
  h: number;
  n: number;
  x: number[];
}

export function makeGrid(layout: Layout, stations: number): Grid {
  const n = Math.max(50, Math.round(stations));
  const x0 = Math.min(0, layout.xMin);
  const x1 = Math.max(layout.xMax, layout.stackLength, 1e-3);
  const h = (x1 - x0) / (n - 1);
  const x = Array.from({ length: n }, (_, i) => x0 + i * h);
  return { x0, h, n, x };
}

/** Station where thrust is applied: aft end of the first motor, else the tail. */
export function thrustStation(rocket: Rocket, layout: Layout): number {
  for (const c of rocket.components) {
    if (c.type === 'mass' && c.kind === 'motor') {
      const p = layout.placed.get(c.id);
      if (p) return p.x1;
    }
  }
  return layout.stackLength;
}

export function computeStationLoads(rocket: Rocket, layout: Layout, state: FlightState, opts: LoadOptions, grid?: Grid): StationLoads {
  const g = grid ?? makeGrid(layout, opts.stations);
  const { x0, h, n } = g;
  const warnings: string[] = [];

  // Mass
  const segs = massSegments(rocket, layout, state.propellantFraction);
  const massF = new NodalField(x0, h, n);
  for (const s of segs) massF.addLoad(s, s.mass);
  const mp = massProperties(segs);
  let M = 0;
  let Mx = 0;
  for (let i = 0; i < n; i++) {
    M += massF.v[i];
    Mx += massF.v[i] * g.x[i];
  }
  const cg = M > 0 ? Mx / M : 0;
  let I = 0;
  for (let i = 0; i < n; i++) I += massF.v[i] * (g.x[i] - cg) ** 2;

  // Lateral aerodynamic loads
  const nf = normalForceLoads(rocket, layout, state.q, state.alpha, state.mach, opts.aero);
  const aeroF = new NodalField(x0, h, n);
  for (const l of nf.loads) aeroF.addLoad(l, l.F);

  let Fn = 0;
  let Mcg = 0;
  for (let i = 0; i < n; i++) {
    Fn += aeroF.v[i];
    Mcg += aeroF.v[i] * (g.x[i] - cg);
  }
  const aN = M > 0 ? Fn / M : 0;
  const thetaDD = I > 0 ? Mcg / I : 0;

  const lateral = new Float64Array(n);
  const inertia = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    inertia[i] = -massF.v[i] * (aN + thetaDD * (g.x[i] - cg));
    lateral[i] = aeroF.v[i] + inertia[i];
  }

  // Axial loads
  const cd = dragCoefficient(opts.dragModel, opts.cd0, state.mach);
  const D = state.q * cd * layout.refArea;
  let aS = state.aSensed;
  let T = M * aS + D;
  if (T < 0) {
    // Small mismatches are normal right after burnout (smoothing spreads the thrust cut-off),
    // so only report a clear disagreement between the data and the drag model.
    if (-T > 0.25 * D)
      warnings.push(
        `At "${state.label}" the rocket slows down faster than the drag model allows (the drag coefficient may be too low, or the data noisy). Thrust was set to zero and the acceleration to −D/m.`,
      );
    T = 0;
    aS = M > 0 ? -D / M : 0;
  }
  const xT = thrustStation(rocket, layout);
  const dragF = new NodalField(x0, h, n);
  for (const l of dragLoads(rocket, layout, D, opts.dragDistribution)) dragF.addLoad(l, l.F);
  const thrustF = new NodalField(x0, h, n);
  if (T > 0) thrustF.addPoint(xT, T);

  // Integrate
  const shear = new Array<number>(n);
  const moment = new Array<number>(n);
  const axial = new Array<number>(n);
  let V = 0;
  let Mb = 0;
  let C = 0;
  for (let i = 0; i < n; i++) {
    moment[i] = Mb;
    V += lateral[i];
    C += massF.v[i] * aS + dragF.v[i] - thrustF.v[i];
    shear[i] = V;
    axial[i] = C;
    Mb += V * h;
  }
  // Clean numerical residue at the tail end (equilibrium closes to ~1e-12 relative).
  shear[n - 1] = 0;
  axial[n - 1] = 0;

  const aeroLine = Array.from(aeroF.v, (v) => v / h);
  const inertiaLine = Array.from(inertia, (v) => v / h);

  const peaks = { moment: 0, momentAt: 0, shear: 0, shearAt: 0, compression: 0, compressionAt: 0, tension: 0, tensionAt: 0 };
  for (let i = 0; i < n; i++) {
    if (Math.abs(moment[i]) > Math.abs(peaks.moment)) {
      peaks.moment = moment[i];
      peaks.momentAt = g.x[i];
    }
    if (Math.abs(shear[i]) > Math.abs(peaks.shear)) {
      peaks.shear = shear[i];
      peaks.shearAt = g.x[i];
    }
    if (axial[i] > peaks.compression) {
      peaks.compression = axial[i];
      peaks.compressionAt = g.x[i];
    }
    if (-axial[i] > peaks.tension) {
      peaks.tension = -axial[i];
      peaks.tensionAt = g.x[i];
    }
  }

  if (Math.abs(state.alpha) > (10 * Math.PI) / 180) {
    warnings.push(`Angle of attack ${((state.alpha * 180) / Math.PI).toFixed(1)}° in "${state.label}" exceeds the 10° limit of the Barrowman method.`);
  }
  if (state.mach > 0.9) {
    warnings.push(
      `Mach ${state.mach.toFixed(2)} in "${state.label}": Barrowman is a subsonic method and becomes unconservative above Mach 1 (Nakka). Use larger margins.`,
    );
  }

  return {
    state,
    x: g.x,
    shear,
    moment,
    axial,
    aeroLine,
    inertiaLine,
    mass: { mass: mp.mass, cg: mp.cg, Icg: mp.Icg },
    normal: { total: nf.total, xcp: nf.xcp, breakdown: nf.breakdown },
    drag: D,
    cd,
    thrust: T,
    thrustStation: xT,
    aSensed: aS,
    lateralAccel: aN,
    pitchAccel: thetaDD,
    peaks,
    warnings,
  };
}

/** Linear interpolation of a station quantity at x. */
export function valueAt(xs: number[], ys: number[], x: number): number {
  if (xs.length === 0) return 0;
  if (x <= xs[0]) return ys[0];
  const last = xs.length - 1;
  if (x >= xs[last]) return ys[last];
  const h = xs[1] - xs[0];
  const i = Math.min(last - 1, Math.max(0, Math.floor((x - xs[0]) / h)));
  const t = (x - xs[i]) / (xs[i + 1] - xs[i]);
  return ys[i] + t * (ys[i + 1] - ys[i]);
}
