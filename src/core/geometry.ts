/**
 * Geometry: absolute placement of components, nose-cone shapes, the outer
 * radius profile, fin planform helpers and section properties of the stack.
 * x is measured aft from the nose tip, in metres.
 */

import type { AttachedComponent, BodyTube, Coupler, FinSet, MassComponent, NoseCone, NoseShape, Rocket, RocketComponent, StackComponent, Transition } from './model';
import { isStack } from './model';

export interface Placed<C extends RocketComponent = RocketComponent> {
  c: C;
  x0: number;
  x1: number;
}

export interface Joint {
  /** Station of the joint plane. */
  x: number;
  fwd: Placed<StackComponent>;
  aft: Placed<StackComponent>;
  /** The two parts are bonded into one piece (no separate joint element). */
  bonded: boolean;
}

export interface Layout {
  placed: Map<string, Placed>;
  stack: Placed<StackComponent>[];
  /** Nose tip to the aft end of the last stack component. */
  stackLength: number;
  /** Overall extents including attached parts that protrude (motor, swept fins). */
  xMin: number;
  xMax: number;
  refDiameter: number;
  refArea: number;
  joints: Joint[];
}

// ---------------------------------------------------------------------------
// Nose cone shapes
// ---------------------------------------------------------------------------

/** Radius of a nose cone of length L and base radius R at distance xi from the tip. */
export function noseRadius(shape: NoseShape, param: number, L: number, R: number, xi: number): number {
  if (L <= 0 || R <= 0) return 0;
  const s = Math.min(Math.max(xi / L, 0), 1);
  switch (shape) {
    case 'conical':
      return R * s;
    case 'ogive': {
      const rho = (R * R + L * L) / (2 * R);
      const v = rho * rho - (L - xi) * (L - xi);
      return Math.max(0, Math.sqrt(Math.max(v, 0)) + R - rho);
    }
    case 'elliptical':
      return R * Math.sqrt(Math.max(0, 1 - (1 - s) * (1 - s)));
    case 'parabolic': {
      const k = Math.min(Math.max(param, 0), 1);
      return (R * (2 * s - k * s * s)) / (2 - k);
    }
    case 'powerseries': {
      const n = Math.min(Math.max(param, 0.05), 1);
      return R * Math.pow(s, n);
    }
    case 'haack': {
      const C = Math.min(Math.max(param, 0), 1 / 3);
      const theta = Math.acos(1 - 2 * s);
      const v = theta - Math.sin(2 * theta) / 2 + C * Math.pow(Math.sin(theta), 3);
      return (R * Math.sqrt(Math.max(v, 0))) / Math.sqrt(Math.PI);
    }
  }
}

export interface NoseProperties {
  /** Enclosed volume, m³ */
  volume: number;
  /** Outer wetted surface area, m² */
  wettedArea: number;
  /** Side-view planform area, m² */
  planformArea: number;
  /** Planform centroid from the tip, m */
  planformCentroid: number;
  /** Slender-body CP from the tip: L − V/S_base, m */
  xcp: number;
  /** Surface-area samples for distributing shell mass: [xi0, xi1, area] */
  areaSlices: Array<[number, number, number]>;
}

export function noseProperties(nose: NoseCone, baseRadius: number, slices = 200): NoseProperties {
  const L = nose.length;
  const R = baseRadius;
  let volume = 0;
  let wetted = 0;
  let planform = 0;
  let planformMoment = 0;
  const areaSlices: Array<[number, number, number]> = [];
  for (let i = 0; i < slices; i++) {
    const a = (L * i) / slices;
    const b = (L * (i + 1)) / slices;
    const ra = noseRadius(nose.shape, nose.shapeParam, L, R, a);
    const rb = noseRadius(nose.shape, nose.shapeParam, L, R, b);
    const h = b - a;
    // Frustum volume and lateral area: exact for piecewise-linear profile.
    volume += (Math.PI * h * (ra * ra + ra * rb + rb * rb)) / 3;
    const slant = Math.hypot(h, rb - ra);
    const dA = Math.PI * (ra + rb) * slant;
    wetted += dA;
    areaSlices.push([a, b, dA]);
    const dP = (ra + rb) * h; // 2 * average radius * h
    planform += dP;
    planformMoment += dP * (a + b) / 2;
  }
  const Sbase = Math.PI * R * R;
  return {
    volume,
    wettedArea: wetted,
    planformArea: planform,
    planformCentroid: planform > 0 ? planformMoment / planform : L / 2,
    xcp: Sbase > 0 ? L - volume / Sbase : (2 * L) / 3,
    areaSlices,
  };
}

// ---------------------------------------------------------------------------
// Diameters
// ---------------------------------------------------------------------------

export function tubeInnerDiameter(t: BodyTube): number {
  return Math.max(0, t.outerDiameter - 2 * t.wallThickness);
}

function stackNeighbour(rocket: Rocket, c: StackComponent, dir: -1 | 1): StackComponent | undefined {
  const stack = rocket.components.filter(isStack);
  return stack[stack.indexOf(c) + dir];
}

/** Auto nose base: the next part's fore diameter (a tube, or a transition with a set fore diameter), else the first tube. */
export function noseBaseDiameter(rocket: Rocket, nose: NoseCone): number {
  if (nose.baseDiameter !== null && nose.baseDiameter > 0) return nose.baseDiameter;
  const next = stackNeighbour(rocket, nose, 1);
  if (next?.type === 'bodytube') return next.outerDiameter;
  if (next?.type === 'transition' && next.foreDiameter !== null && next.foreDiameter > 0) return next.foreDiameter;
  const tube = rocket.components.find((c): c is BodyTube => c.type === 'bodytube');
  return tube?.outerDiameter ?? 0.1;
}

/** Shoulder OD: inner diameter of the part directly aft of the nose. */
export function noseShoulderDiameter(rocket: Rocket, nose: NoseCone): number {
  const next = stackNeighbour(rocket, nose, 1);
  if (next?.type === 'bodytube') return tubeInnerDiameter(next);
  if (next?.type === 'transition') return Math.max(0, transitionDiameters(rocket, next).fore - 2 * next.wallThickness);
  return noseBaseDiameter(rocket, nose) - 2 * nose.wallThickness;
}

/**
 * Fore and aft outer diameters of a transition. An auto end takes the
 * diameter of the neighbouring part on that side (through other auto
 * transitions), or the largest tube when there is none.
 */
export function transitionDiameters(rocket: Rocket, t: Transition): { fore: number; aft: number } {
  const look = (dir: -1 | 1): number => {
    let n = stackNeighbour(rocket, t, dir);
    while (n) {
      if (n.type === 'bodytube') return n.outerDiameter;
      if (n.type === 'nosecone') return noseBaseDiameter(rocket, n);
      const facing = dir === -1 ? n.aftDiameter : n.foreDiameter;
      if (facing !== null && facing >= 0) return facing;
      const far = dir === -1 ? n.foreDiameter : n.aftDiameter;
      if (far !== null && far >= 0) return far;
      n = stackNeighbour(rocket, n, dir);
    }
    const tubes = rocket.components.filter((c): c is BodyTube => c.type === 'bodytube');
    return tubes.reduce((m, c) => Math.max(m, c.outerDiameter), 0) || 0.1;
  };
  const fore = t.foreDiameter !== null && t.foreDiameter >= 0 ? t.foreDiameter : look(-1);
  const aft = t.aftDiameter !== null && t.aftDiameter >= 0 ? t.aftDiameter : look(1);
  return { fore, aft };
}

/** Shoulder ODs of a transition: the inner diameter of the tube each one slides into. */
export function transitionShoulderDiameters(rocket: Rocket, t: Transition): { fore: number; aft: number } {
  const d = transitionDiameters(rocket, t);
  const inner = (n: StackComponent | undefined, fallback: number) =>
    n?.type === 'bodytube' ? tubeInnerDiameter(n) : Math.max(0, fallback - 2 * t.wallThickness);
  return { fore: inner(stackNeighbour(rocket, t, -1), d.fore), aft: inner(stackNeighbour(rocket, t, 1), d.aft) };
}

/** Outer radius of a transition at distance xi from its fore end (OpenRocket's profile). */
export function transitionRadius(t: Transition, fore: number, aft: number, xi: number): number {
  const rf = fore / 2;
  const ra = aft / 2;
  if (Math.abs(ra - rf) < 1e-12) return rf;
  if (ra > rf) return rf + noseRadius(t.shape, t.shapeParam, t.length, ra - rf, xi);
  return ra + noseRadius(t.shape, t.shapeParam, t.length, rf - ra, t.length - xi);
}

/** Fore and aft outer diameters of any stack part (0 at a nose tip). */
export function stackEndDiameters(rocket: Rocket, c: StackComponent): { fore: number; aft: number } {
  if (c.type === 'nosecone') return { fore: 0, aft: noseBaseDiameter(rocket, c) };
  if (c.type === 'bodytube') return { fore: c.outerDiameter, aft: c.outerDiameter };
  return transitionDiameters(rocket, c);
}

/** Local outer radius of a stack part at distance xi from its fore end. */
export function stackRadiusAt(rocket: Rocket, c: StackComponent, xi: number): number {
  if (c.type === 'bodytube') return c.outerDiameter / 2;
  if (c.type === 'nosecone') return noseRadius(c.shape, c.shapeParam, c.length, noseBaseDiameter(rocket, c) / 2, xi);
  const d = transitionDiameters(rocket, c);
  return transitionRadius(c, d.fore, d.aft, xi);
}

/** Volume, areas and slender-body CP of a stack part from its radius profile. */
export function stackProfileProperties(rocket: Rocket, c: StackComponent, slices = 120): NoseProperties & { foreArea: number; aftArea: number } {
  const L = c.length;
  let volume = 0;
  let wetted = 0;
  let planform = 0;
  let planformMoment = 0;
  const areaSlices: Array<[number, number, number]> = [];
  for (let i = 0; i < slices; i++) {
    const a = (L * i) / slices;
    const b = (L * (i + 1)) / slices;
    const ra = stackRadiusAt(rocket, c, a);
    const rb = stackRadiusAt(rocket, c, b);
    const h = b - a;
    volume += (Math.PI * h * (ra * ra + ra * rb + rb * rb)) / 3;
    const dA = Math.PI * (ra + rb) * Math.hypot(h, rb - ra);
    wetted += dA;
    areaSlices.push([a, b, dA]);
    const dP = (ra + rb) * h;
    planform += dP;
    planformMoment += (dP * (a + b)) / 2;
  }
  const d = stackEndDiameters(rocket, c);
  const Sf = (Math.PI * d.fore * d.fore) / 4;
  const Sa = (Math.PI * d.aft * d.aft) / 4;
  // Slender body: x_cp = (L·S_aft − V) / (S_aft − S_fore) from the fore end.
  const xcp = Math.abs(Sa - Sf) > 1e-12 ? (L * Sa - volume) / (Sa - Sf) : L / 2;
  return { volume, wettedArea: wetted, planformArea: planform, planformCentroid: planform > 0 ? planformMoment / planform : L / 2, xcp, areaSlices, foreArea: Sf, aftArea: Sa };
}

export function couplerOuterDiameter(rocket: Rocket, c: Coupler): number {
  if (c.outerDiameter !== null && c.outerDiameter > 0) return c.outerDiameter;
  const parent = rocket.components.find((p) => p.id === c.parentId);
  if (parent && parent.type === 'bodytube') return tubeInnerDiameter(parent);
  return 0.09;
}

/** Largest outer diameter of a stack part. */
export function stackOuterDiameter(rocket: Rocket, c: StackComponent): number {
  const d = stackEndDiameters(rocket, c);
  return Math.max(d.fore, d.aft);
}

export function massDrawDiameter(rocket: Rocket, m: MassComponent): number {
  if (m.diameter !== null && m.diameter > 0) return m.diameter;
  const parent = rocket.components.find((p) => p.id === m.parentId);
  if (parent?.type === 'bodytube') return tubeInnerDiameter(parent) * 0.8;
  if (parent?.type === 'nosecone') return noseBaseDiameter(rocket, parent) * 0.5;
  if (parent?.type === 'transition') {
    const d = transitionDiameters(rocket, parent);
    return (Math.min(d.fore, d.aft) - 2 * parent.wallThickness) * 0.8;
  }
  return 0.05;
}

// ---------------------------------------------------------------------------
// Fins
// ---------------------------------------------------------------------------

/** Fin planform polygon in (axial from root LE, radial from root) coordinates. */
export function finPolygon(f: FinSet): Array<[number, number]> {
  return [
    [0, 0],
    [f.sweep, f.span],
    [f.sweep + f.tipChord, f.span],
    [f.rootChord, 0],
  ];
}

export function finArea(f: FinSet): number {
  return (f.span * (f.rootChord + f.tipChord)) / 2;
}

/** Length of the mid-chord line (Barrowman's l). */
export function finMidChordLength(f: FinSet): number {
  return Math.hypot(f.span, f.sweep + f.tipChord / 2 - f.rootChord / 2);
}

/** Barrowman fin CP measured aft from the root leading edge. */
export function finCpFromRootLE(f: FinSet): number {
  const Cr = f.rootChord;
  const Ct = f.tipChord;
  const sum = Cr + Ct;
  if (sum <= 0) return 0;
  return (f.sweep / 3) * ((Cr + 2 * Ct) / sum) + (1 / 6) * (sum - (Cr * Ct) / sum);
}

/** Axial extent of the fin relative to the root LE. */
export function finAxialExtent(f: FinSet): [number, number] {
  return [Math.min(0, f.sweep), Math.max(f.rootChord, f.sweep + f.tipChord)];
}

/** Radial height of the fin planform cut by a station at axial offset a from the root LE. */
export function finSliceHeight(f: FinSet, a: number): number {
  const poly = finPolygon(f);
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i < poly.length; i++) {
    const [x0, y0] = poly[i];
    const [x1, y1] = poly[(i + 1) % poly.length];
    if ((a >= Math.min(x0, x1) && a <= Math.max(x0, x1)) && x0 !== x1) {
      const y = y0 + ((a - x0) / (x1 - x0)) * (y1 - y0);
      lo = Math.min(lo, y);
      hi = Math.max(hi, y);
    } else if (x0 === x1 && Math.abs(a - x0) < 1e-12) {
      lo = Math.min(lo, y0, y1);
      hi = Math.max(hi, y0, y1);
    }
  }
  return hi > lo ? hi - lo : 0;
}

// ---------------------------------------------------------------------------
// Layout
// ---------------------------------------------------------------------------

function attachedLength(c: AttachedComponent): number {
  switch (c.type) {
    case 'coupler':
      return c.length;
    case 'finset':
      return c.rootChord;
    case 'mass':
      return c.length;
  }
}

function placeAttached(c: AttachedComponent, parent: Placed): Placed {
  const len = attachedLength(c);
  const { ref, offset } = c.position;
  let x0: number;
  if (ref === 'top') x0 = parent.x0 + offset;
  else if (ref === 'bottom') x0 = parent.x1 + offset - len;
  else x0 = (parent.x0 + parent.x1) / 2 + offset - len / 2;
  return { c, x0, x1: x0 + len };
}

/** Convert an absolute fore-end station back into an AxialPosition offset for a given reference. */
export function offsetForStation(ref: AttachedComponent['position']['ref'], x0: number, len: number, parent: Placed): number {
  if (ref === 'top') return x0 - parent.x0;
  if (ref === 'bottom') return x0 + len - parent.x1;
  return x0 + len / 2 - (parent.x0 + parent.x1) / 2;
}

export function layoutRocket(rocket: Rocket): Layout {
  const placed = new Map<string, Placed>();
  const stack: Placed<StackComponent>[] = [];
  let x = 0;
  for (const c of rocket.components) {
    if (!isStack(c)) continue;
    const p: Placed<StackComponent> = { c, x0: x, x1: x + c.length };
    stack.push(p);
    placed.set(c.id, p);
    x += c.length;
  }
  const stackLength = x;
  let xMin = 0;
  let xMax = stackLength;
  for (const c of rocket.components) {
    if (isStack(c)) continue;
    const parent = placed.get(c.parentId);
    if (!parent) continue;
    const p = placeAttached(c, parent);
    if (c.type === 'finset') {
      const [e0, e1] = finAxialExtent(c);
      xMin = Math.min(xMin, p.x0 + e0);
      xMax = Math.max(xMax, p.x0 + e1);
    } else {
      xMin = Math.min(xMin, p.x0);
      xMax = Math.max(xMax, p.x1);
    }
    placed.set(c.id, p);
  }
  let refDiameter = 0;
  for (const s of stack) refDiameter = Math.max(refDiameter, stackOuterDiameter(rocket, s.c));
  if (refDiameter <= 0) refDiameter = 0.1;
  const joints: Joint[] = [];
  for (let i = 0; i + 1 < stack.length; i++) joints.push({ x: stack[i].x1, fwd: stack[i], aft: stack[i + 1], bonded: !!stack[i].c.bondedAft });
  return {
    placed,
    stack,
    stackLength,
    xMin,
    xMax,
    refDiameter,
    refArea: (Math.PI * refDiameter * refDiameter) / 4,
    joints,
  };
}

/** Outer radius of the airframe at station x (0 outside the stack). */
export function outerRadiusAt(rocket: Rocket, layout: Layout, x: number): number {
  for (const s of layout.stack) {
    if (x >= s.x0 && x <= s.x1) return stackRadiusAt(rocket, s.c, x - s.x0);
  }
  return 0;
}

export function stackComponentAt(layout: Layout, x: number): Placed<StackComponent> | undefined {
  for (const s of layout.stack) if (x >= s.x0 && x < s.x1) return s;
  const last = layout.stack[layout.stack.length - 1];
  if (last && Math.abs(x - last.x1) < 1e-9) return last;
  return undefined;
}
