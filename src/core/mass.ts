/**
 * Mass model: every component becomes one or more uniformly distributed
 * mass segments along x. From these we get total mass, CG and the pitch
 * moment of inertia, and the loads module lumps them onto the station grid.
 */

import type { Layout } from './geometry';
import {
  couplerOuterDiameter,
  finAxialExtent,
  finArea,
  finSliceHeight,
  noseBaseDiameter,
  noseProperties,
  noseShoulderDiameter,
  stackProfileProperties,
  transitionShoulderDiameters,
} from './geometry';
import { getMaterial } from './materials';
import type { MassComponent, Rocket, RocketComponent } from './model';

export interface MassSegment {
  x0: number;
  x1: number;
  mass: number;
  componentId: string;
}

export interface MassProperties {
  mass: number;
  cg: number;
  /** Pitch moment of inertia about the CG, kg·m² (slender-body: axial distribution only). */
  Icg: number;
}

function annulusArea(D: number, t: number): number {
  const d = Math.max(0, D - 2 * t);
  return (Math.PI * (D * D - d * d)) / 4;
}

/** Mass of a motor (or any mass component) for a given fraction of propellant remaining. */
export function massComponentMass(m: MassComponent, propellantFraction = 1): number {
  if (m.kind !== 'motor') return m.mass;
  const f = Math.min(Math.max(propellantFraction, 0), 1);
  return m.mass - m.propellantMass * (1 - f);
}

/** Segments for one component, before any mass override is applied. */
function rawSegments(rocket: Rocket, layout: Layout, c: RocketComponent, propellantFraction: number): MassSegment[] {
  const p = layout.placed.get(c.id);
  if (!p) return [];
  const mat = 'materialId' in c ? getMaterial(c.materialId, rocket.customMaterials) : undefined;
  const id = c.id;
  switch (c.type) {
    case 'nosecone': {
      const R = noseBaseDiameter(rocket, c) / 2;
      const props = noseProperties(c, R, 80);
      const rho = mat!.density;
      const segs: MassSegment[] = props.areaSlices.map(([a, b, area]) => ({
        x0: p.x0 + a,
        x1: p.x0 + b,
        mass: area * c.wallThickness * rho,
        componentId: id,
      }));
      if (c.shoulderLength > 0) {
        const Ds = noseShoulderDiameter(rocket, c);
        segs.push({
          x0: p.x1,
          x1: p.x1 + c.shoulderLength,
          mass: annulusArea(Ds, c.shoulderThickness) * c.shoulderLength * rho,
          componentId: id,
        });
      }
      return segs;
    }
    case 'bodytube':
      return [{ x0: p.x0, x1: p.x1, mass: annulusArea(c.outerDiameter, c.wallThickness) * c.length * mat!.density, componentId: id }];
    case 'transition': {
      // Thin shell over the conical/curved surface, plus any shoulder.
      const props = stackProfileProperties(rocket, c, 60);
      const rho = mat!.density;
      const segs: MassSegment[] = props.areaSlices.map(([a0, b0, area]) => ({ x0: p.x0 + a0, x1: p.x0 + b0, mass: area * c.wallThickness * rho, componentId: id }));
      const sh = transitionShoulderDiameters(rocket, c);
      if (c.foreShoulderLength > 0)
        segs.push({ x0: p.x0 - c.foreShoulderLength, x1: p.x0, mass: annulusArea(sh.fore, c.shoulderThickness) * c.foreShoulderLength * rho, componentId: id });
      if (c.aftShoulderLength > 0)
        segs.push({ x0: p.x1, x1: p.x1 + c.aftShoulderLength, mass: annulusArea(sh.aft, c.shoulderThickness) * c.aftShoulderLength * rho, componentId: id });
      return segs;
    }
    case 'coupler': {
      const D = couplerOuterDiameter(rocket, c);
      return [{ x0: p.x0, x1: p.x1, mass: annulusArea(D, c.wallThickness) * c.length * mat!.density, componentId: id }];
    }
    case 'finset': {
      const total = finArea(c) * c.thickness * mat!.density * c.count;
      const [e0, e1] = finAxialExtent(c);
      const n = 24;
      const h = (e1 - e0) / n;
      const weights: number[] = [];
      let sum = 0;
      for (let i = 0; i < n; i++) {
        const w = finSliceHeight(c, e0 + (i + 0.5) * h);
        weights.push(w);
        sum += w;
      }
      if (sum <= 0) return [{ x0: p.x0, x1: p.x1, mass: total, componentId: id }];
      return weights.map((w, i) => ({
        x0: p.x0 + e0 + i * h,
        x1: p.x0 + e0 + (i + 1) * h,
        mass: (total * w) / sum,
        componentId: id,
      }));
    }
    case 'mass':
      return [{ x0: p.x0, x1: p.x1, mass: massComponentMass(c, propellantFraction), componentId: id }];
  }
}

export function componentSegments(rocket: Rocket, layout: Layout, c: RocketComponent, propellantFraction = 1): MassSegment[] {
  const segs = rawSegments(rocket, layout, c, propellantFraction);
  if ('massOverride' in c && c.massOverride !== null && c.massOverride >= 0) {
    const sum = segs.reduce((s, g) => s + g.mass, 0);
    if (sum > 0) {
      const k = c.massOverride / sum;
      return segs.map((g) => ({ ...g, mass: g.mass * k }));
    }
  }
  return segs;
}

export function componentMass(rocket: Rocket, layout: Layout, c: RocketComponent, propellantFraction = 1): number {
  return componentSegments(rocket, layout, c, propellantFraction).reduce((s, g) => s + g.mass, 0);
}

/** Computed (not overridden) structural mass, used to show "calculated" next to an override. */
export function computedComponentMass(rocket: Rocket, layout: Layout, c: RocketComponent): number {
  return rawSegments(rocket, layout, c, 1).reduce((s, g) => s + g.mass, 0);
}

export function massSegments(rocket: Rocket, layout: Layout, propellantFraction = 1): MassSegment[] {
  const out: MassSegment[] = [];
  for (const c of rocket.components) out.push(...componentSegments(rocket, layout, c, propellantFraction));
  return out.filter((s) => s.mass > 0);
}

export function massProperties(segs: MassSegment[]): MassProperties {
  let m = 0;
  let mx = 0;
  for (const s of segs) {
    m += s.mass;
    mx += s.mass * (s.x0 + s.x1) / 2;
  }
  const cg = m > 0 ? mx / m : 0;
  let I = 0;
  for (const s of segs) {
    const xc = (s.x0 + s.x1) / 2;
    const L = s.x1 - s.x0;
    I += s.mass * ((xc - cg) * (xc - cg) + (L * L) / 12);
  }
  return { mass: m, cg, Icg: I };
}

export function rocketMassProperties(rocket: Rocket, layout: Layout, propellantFraction = 1): MassProperties {
  return massProperties(massSegments(rocket, layout, propellantFraction));
}

/** Total propellant mass of all motors. */
export function totalPropellantMass(rocket: Rocket): number {
  return rocket.components.reduce((s, c) => (c.type === 'mass' && c.kind === 'motor' ? s + c.propellantMass : s), 0);
}
