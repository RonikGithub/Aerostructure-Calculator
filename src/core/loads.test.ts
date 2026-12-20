import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, runAnalysis } from './analysis';
import { DEFAULT_FLIGHT } from './flight';
import { layoutRocket } from './geometry';
import type { LoadOptions } from './loads';
import { computeStationLoads, valueAt } from './loads';
import { rocketMassProperties } from './mass';
import type { Rocket } from './model';
import { TEMPLATES } from './templates';

const opts: LoadOptions = {
  aero: { compressibility: false, bodyLift: false },
  dragModel: 'constant',
  cd0: 0.5,
  dragDistribution: 'nose',
  stations: 801,
};

describe('station loads: equilibrium', () => {
  for (const tpl of TEMPLATES) {
    it(`${tpl.name}: shear and moment close to zero at the tail`, () => {
      const rocket = tpl.build();
      const layout = layoutRocket(rocket);
      const res = computeStationLoads(rocket, layout, { label: 't', q: 40000, mach: 0.7, alpha: 0.087, aSensed: 100, propellantFraction: 0.5 }, opts);
      const n = res.x.length;
      // Pre-cleanup residues: recompute from the last interior station.
      const Mpeak = Math.abs(res.peaks.moment);
      expect(Mpeak).toBeGreaterThan(0);
      expect(Math.abs(res.moment[n - 1]) / Mpeak).toBeLessThan(1e-6);
      expect(Math.abs(res.shear[n - 2]) / Math.abs(res.peaks.shear)).toBeLessThan(0.05 + 1e-9);
    });
  }
});

describe('station loads: axial', () => {
  const rocket: Rocket = {
    name: 'uniform',
    customMaterials: [],
    components: [
      { id: 'n', type: 'nosecone', name: 'Nose', shape: 'conical', shapeParam: 0, length: 0.3, baseDiameter: null, wallThickness: 0.002, materialId: 'al-6061-t6', shoulderLength: 0, shoulderThickness: 0.002, massOverride: 0.2 },
      { id: 't', type: 'bodytube', name: 'Tube', length: 1.0, outerDiameter: 0.1, wallThickness: 0.002, materialId: 'al-6061-t6', massOverride: 1.0 },
      { id: 'm', type: 'mass', name: 'Motor', parentId: 't', position: { ref: 'bottom', offset: 0 }, length: 0.3, diameter: null, mass: 1.5, kind: 'motor', propellantMass: 0.5 },
    ],
  };
  const layout = layoutRocket(rocket);

  it('compression just forward of the thrust point equals m_fwd·a_s + drag (all drag at the nose)', () => {
    const aS = 150;
    const q = 20000;
    const res = computeStationLoads(rocket, layout, { label: 't', q, mach: 0.5, alpha: 0, aSensed: aS, propellantFraction: 1 }, opts);
    const D = q * 0.5 * layout.refArea;
    // At the motor's fore end (x = 1.0) the mass forward is nose + 0.7 m of tube.
    const x = 1.0;
    const mFwd = 0.2 + 0.7 * 1.0;
    expect(valueAt(res.x, res.axial, x - 0.002)).toBeCloseTo(mFwd * aS + D, -1);
  });

  it('thrust equals m·a_s + D', () => {
    const res = computeStationLoads(rocket, layout, { label: 't', q: 20000, mach: 0.5, alpha: 0, aSensed: 150, propellantFraction: 1 }, opts);
    const mp = rocketMassProperties(rocket, layout, 1);
    expect(res.thrust).toBeCloseTo(mp.mass * 150 + res.drag, 6);
  });

  it('negative implied thrust is clamped and warned about', () => {
    const res = computeStationLoads(rocket, layout, { label: 'coast', q: 20000, mach: 0.5, alpha: 0, aSensed: -500, propellantFraction: 0 }, opts);
    expect(res.thrust).toBe(0);
    expect(res.warnings.length).toBeGreaterThan(0);
  });

  it('a small mismatch with the drag model is clamped without a warning', () => {
    const mp = rocketMassProperties(rocket, layout, 0);
    const D0 = computeStationLoads(rocket, layout, { label: 'coast', q: 20000, mach: 0.5, alpha: 0, aSensed: 0, propellantFraction: 0 }, opts).drag;
    const aS = -(1.1 * D0) / mp.mass; // 10 % more deceleration than drag gives
    const res = computeStationLoads(rocket, layout, { label: 'coast', q: 20000, mach: 0.5, alpha: 0, aSensed: aS, propellantFraction: 0 }, opts);
    expect(res.thrust).toBe(0);
    expect(res.warnings.some((w) => w.includes('slows down faster'))).toBe(false);
  });
});

describe('closed-form check', () => {
  it('uniform free-free beam with a central point load: |M|max = F L / 8 at mid-length', () => {
    const rocket: Rocket = {
      name: 'beam',
      customMaterials: [],
      components: [
        { id: 't', type: 'bodytube', name: 'Tube', length: 1.0, outerDiameter: 0.1, wallThickness: 0.002, materialId: 'al-6061-t6', massOverride: 1.0 },
        // Rectangular fin: Barrowman CP at C/4 from the root LE, placed so the CP is at x = 0.5.
        { id: 'f', type: 'finset', name: 'Fins', parentId: 't', position: { ref: 'top', offset: 0.5 - 0.025 }, count: 4, rootChord: 0.1, tipChord: 0.1, span: 0.08, sweep: 0, thickness: 0.003, materialId: 'g10', massOverride: 0 },
      ],
    };
    const layout = layoutRocket(rocket);
    const res = computeStationLoads(rocket, layout, { label: 't', q: 30000, mach: 0, alpha: 0.05, aSensed: 0, propellantFraction: 1 }, { ...opts, stations: 1001 });
    const F = res.normal.total;
    expect(F).toBeGreaterThan(0);
    expect(Math.abs(res.peaks.moment)).toBeCloseTo((F * 1.0) / 8, 1);
    expect(res.peaks.momentAt).toBeCloseTo(0.5, 2);
    expect(Math.abs(res.pitchAccel)).toBeLessThan(1e-6 * Math.abs(res.lateralAccel));
  });
});

describe('detailed method vs Nakka two-force method', () => {
  for (const tpl of TEMPLATES) {
    it(`${tpl.name}: Nakka's uniform-mass model is conservative (≥ detailed, within 3×)`, () => {
      const res = runAnalysis(tpl.build(), DEFAULT_FLIGHT, { ...DEFAULT_SETTINGS, aero: { compressibility: false, bodyLift: false } });
      expect(res.ok).toBe(true);
      const detailed = Math.abs(res.cases[res.designIndex].peaks.moment);
      const nakka = Math.abs(res.nakka!.result.Mmax);
      expect(nakka / detailed).toBeGreaterThan(1.0);
      expect(nakka / detailed).toBeLessThan(3.0);
    });
  }
});
