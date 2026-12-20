import { describe, expect, it } from 'vitest';
import { atmosphere } from './atmosphere';
import { barrowman, dragCoefficient, finsetCna, normalForceLoads } from './aero';
import { finCpFromRootLE, layoutRocket, noseProperties } from './geometry';
import { computedComponentMass } from './mass';
import type { BodyTube, FinSet, NoseCone, Rocket, Transition } from './model';

const nose = (shape: NoseCone['shape'], L = 0.4, param = 0): NoseCone => ({
  id: 'n', type: 'nosecone', name: 'Nose', shape, shapeParam: param, length: L, baseDiameter: 0.1, wallThickness: 0.002,
  materialId: 'al-6061-t6', shoulderLength: 0, shoulderThickness: 0.002, massOverride: null,
});

describe('US Standard Atmosphere 1976', () => {
  it('sea level', () => {
    const s = atmosphere(0);
    expect(s.T).toBeCloseTo(288.15, 6);
    expect(s.p).toBeCloseTo(101325, 3);
    expect(s.rho).toBeCloseTo(1.225, 3);
    expect(s.a).toBeCloseTo(340.29, 1);
  });
  it('tropopause (11 km geopotential)', () => {
    const z = (6356766 * 11000) / (6356766 - 11000);
    const s = atmosphere(z);
    expect(s.T).toBeCloseTo(216.65, 3);
    expect(s.p).toBeCloseTo(22632, -1);
    expect(s.rho).toBeCloseTo(0.3639, 3);
  });
});

describe('nose cone CP (slender-body = Barrowman)', () => {
  it('conical nose CP at 2/3 L', () => {
    const p = noseProperties(nose('conical'), 0.05, 400);
    expect(p.xcp / 0.4).toBeCloseTo(2 / 3, 4);
  });
  it('tangent ogive CP close to Barrowman 0.466 L', () => {
    const p = noseProperties(nose('ogive', 0.4), 0.05, 400);
    expect(p.xcp / 0.4).toBeGreaterThan(0.45);
    expect(p.xcp / 0.4).toBeLessThan(0.48);
  });
  it('Barrowman "parabolic" nose (paraboloid, power series n = ½) CP at 0.5 L', () => {
    const p = noseProperties(nose('powerseries', 0.4, 0.5), 0.05, 2000);
    expect(p.xcp / 0.4).toBeCloseTo(0.5, 3);
  });
});

describe('Barrowman fins', () => {
  const fin: FinSet = {
    id: 'f', type: 'finset', name: 'Fins', parentId: 't', position: { ref: 'bottom', offset: 0 }, count: 4,
    rootChord: 0.1, tipChord: 0.05, span: 0.08, sweep: 0.05, thickness: 0.003, materialId: 'g10', massOverride: null,
  };

  it('matches a hand calculation of the Barrowman finset formula', () => {
    const R = 0.05;
    const d = 0.1;
    const l = Math.hypot(0.08, 0.05 + 0.025 - 0.05);
    const expected = (1 + R / (0.08 + R)) * (4 * 4 * (0.08 / d) ** 2) / (1 + Math.sqrt(1 + ((2 * l) / 0.15) ** 2));
    expect(finsetCna(fin, R, d)).toBeCloseTo(expected, 10);
  });

  it('six fins use half the interference term', () => {
    const six = { ...fin, count: 6 };
    const R = 0.05;
    const ratio = finsetCna(six, R, 0.1) / finsetCna(fin, R, 0.1);
    const k6 = 1 + (0.5 * R) / (0.08 + R);
    const k4 = 1 + R / (0.08 + R);
    expect(ratio).toBeCloseTo((6 / 4) * (k6 / k4), 10);
  });

  it('compressibility raises fin lift, clamped at Mach 0.9', () => {
    const a = finsetCna(fin, 0.05, 0.1, 0.0, true);
    const b = finsetCna(fin, 0.05, 0.1, 0.7, true);
    const c = finsetCna(fin, 0.05, 0.1, 0.9, true);
    const d = finsetCna(fin, 0.05, 0.1, 1.5, true);
    expect(b).toBeGreaterThan(a);
    expect(c).toBeGreaterThan(b);
    expect(d).toBeCloseTo(c, 12);
  });

  it('fin CP for a rectangular fin is at the quarter chord... of the mean: (1/6)(2C − C/2) = C/4', () => {
    const rect = { ...fin, rootChord: 0.1, tipChord: 0.1, sweep: 0 };
    expect(finCpFromRootLE(rect)).toBeCloseTo(0.025, 12);
  });
});

describe('normal force distribution', () => {
  const rocket: Rocket = {
    name: 't',
    customMaterials: [],
    components: [
      nose('ogive', 0.4),
      { id: 't', type: 'bodytube', name: 'Tube', length: 1.2, outerDiameter: 0.1, wallThickness: 0.002, materialId: 'al-6061-t6', massOverride: null },
      {
        id: 'f', type: 'finset', name: 'Fins', parentId: 't', position: { ref: 'bottom', offset: 0 }, count: 3,
        rootChord: 0.15, tipChord: 0.06, span: 0.09, sweep: 0.08, thickness: 0.003, materialId: 'g10', massOverride: null,
      },
    ],
  };
  const layout = layoutRocket(rocket);

  it('nose distributed load integrates to q A 2 α and acts at the Barrowman CP', () => {
    const q = 30000;
    const alpha = 0.05;
    const res = normalForceLoads(rocket, layout, q, alpha, 0, { compressibility: false, bodyLift: false });
    const noseB = res.breakdown.find((b) => b.kind === 'nose')!;
    expect(noseB.F).toBeCloseTo(q * layout.refArea * 2 * alpha, 6);
    const aero = barrowman(rocket, layout, 0, { compressibility: false, bodyLift: false });
    const noseC = aero.contributions.find((c) => c.kind === 'nose')!;
    expect(noseB.x).toBeCloseTo(noseC.xcp, 2);
  });

  it('total linear force equals q A CNα α', () => {
    const res = normalForceLoads(rocket, layout, 30000, 0.05, 0, { compressibility: false, bodyLift: false });
    const aero = barrowman(rocket, layout, 0, { compressibility: false, bodyLift: false });
    expect(res.total).toBeCloseTo(30000 * layout.refArea * aero.cna * 0.05, 6);
    expect(res.xcp).toBeCloseTo(aero.xcp, 2);
  });

  it('body lift adds a force proportional to α²', () => {
    const lin = normalForceLoads(rocket, layout, 30000, 0.1, 0, { compressibility: false, bodyLift: false }).total;
    const withBody = normalForceLoads(rocket, layout, 30000, 0.1, 0, { compressibility: false, bodyLift: true }).total;
    const aero = barrowman(rocket, layout, 0, { compressibility: false, bodyLift: true });
    expect(withBody - lin).toBeCloseTo(30000 * 1.1 * aero.bodyPlanformArea * 0.01, 6);
  });
});

describe('drag coefficient model', () => {
  it('constant model ignores Mach', () => {
    expect(dragCoefficient('constant', 0.5, 1.2)).toBe(0.5);
  });
  it('mach model rises through the transonic region', () => {
    expect(dragCoefficient('mach', 0.5, 0.5)).toBeCloseTo(0.5);
    expect(dragCoefficient('mach', 0.5, 1.05)).toBeCloseTo(1.1);
  });
});

describe('transitions (Barrowman, Nakka Appendix B)', () => {
  const tube = (id: string, D: number, L = 0.5): BodyTube => ({ id, type: 'bodytube', name: id, length: L, outerDiameter: D, wallThickness: 0.002, materialId: 'al-6061-t6', massOverride: null });
  const trans = (d1: number | null, d2: number | null, L = 0.2): Transition => ({
    id: 't', type: 'transition', name: 'Transition', shape: 'conical', shapeParam: 0, length: L, foreDiameter: d1, aftDiameter: d2,
    wallThickness: 0.002, foreShoulderLength: 0, aftShoulderLength: 0, shoulderThickness: 0.002, materialId: 'al-6061-t6', massOverride: null,
  });
  const rocketOf = (t: Transition): Rocket => ({ name: 'T', components: [{ ...nose('conical'), baseDiameter: null }, tube('a', 0.1), t, tube('b', 0.06)], customMaterials: [] });

  it('conical boattail: CNα = 2[(d2/d)² − (d1/d)²] and Barrowman CP L/3·[1 + (1 − d1/d2)/(1 − (d1/d2)²)]', () => {
    const r = rocketOf(trans(null, null));
    const a = barrowman(r, layoutRocket(r));
    const c = a.contributions.find((x) => x.kind === 'transition')!;
    const d1 = 0.1, d2 = 0.06, L = 0.2;
    expect(c.cna).toBeCloseTo(2 * ((d2 / 0.1) ** 2 - (d1 / 0.1) ** 2), 9);
    const k = d1 / d2;
    expect(c.xcp - 0.9).toBeCloseTo((L / 3) * (1 + (1 - k) / (1 - k * k)), 4);
    // No separate diameter step: the transition carries the whole change.
    expect(a.contributions.some((x) => x.kind === 'step')).toBe(false);
  });

  it('auto diameters follow the neighbouring tubes', () => {
    const r = rocketOf(trans(null, null));
    const L = layoutRocket(r);
    expect(L.stackLength).toBeCloseTo(0.4 + 0.5 + 0.2 + 0.5, 9);
    expect(L.refDiameter).toBeCloseTo(0.1, 9);
  });

  it('conical shell mass is the frustum surface × t × ρ', () => {
    const t = trans(0.1, 0.06);
    const r = rocketOf(t);
    const slant = Math.hypot(0.2, 0.02);
    expect(computedComponentMass(r, layoutRocket(r), t)).toBeCloseTo(Math.PI * (0.05 + 0.03) * slant * 0.002 * 2700, 4);
  });
});
