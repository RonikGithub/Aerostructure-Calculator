import { describe, expect, it } from 'vitest';
import { eulerLoad, shellBuckling, stressAt, tubeSection } from './structures';

describe('tube section properties', () => {
  it('matches closed-form values for a 100 mm × 2 mm tube', () => {
    const s = tubeSection(0.1, 0.002);
    expect(s.Di).toBeCloseTo(0.096, 12);
    expect(s.A).toBeCloseTo((Math.PI * (0.1 ** 2 - 0.096 ** 2)) / 4, 12);
    expect(s.I).toBeCloseTo((Math.PI * (0.1 ** 4 - 0.096 ** 4)) / 64, 14);
    expect(s.Z).toBeCloseTo(s.I / 0.05, 14);
    expect(s.Rm).toBeCloseTo(0.049, 12);
  });
});

describe('NASA SP-8007 shell buckling', () => {
  it('knockdown factors at R/t = 100: φ = 0.625, γ_axial = 0.581, γ_bending = 0.660', () => {
    const b = shellBuckling(70e9, 0.3, 0.1, 0.001);
    expect(b.Rt).toBeCloseTo(100, 8);
    expect(b.phi).toBeCloseTo(0.625, 6);
    expect(b.gammaAxial).toBeCloseTo(1 - 0.901 * (1 - Math.exp(-0.625)), 8);
    expect(b.gammaAxial).toBeCloseTo(0.581, 3);
    expect(b.gammaBending).toBeCloseTo(0.660, 3);
  });

  it('classical critical stress is 0.605 E t / R for ν = 0.3', () => {
    const b = shellBuckling(70e9, 0.3, 0.1, 0.001);
    expect(b.sigmaClassical / (70e9 * 0.01)).toBeCloseTo(0.605, 3);
  });

  it('bending allowable is always above the axial allowable', () => {
    for (const Rt of [20, 100, 500, 1500]) {
      const b = shellBuckling(70e9, 0.33, Rt * 0.001, 0.001);
      expect(b.sigmaCrBending).toBeGreaterThan(b.sigmaCrAxial);
    }
  });
});

describe('Euler column', () => {
  it('P = π² E I / L²', () => {
    expect(eulerLoad(200e9, 1e-8, 1)).toBeCloseTo(Math.PI ** 2 * 2000, 6);
  });
});

describe('station stress', () => {
  const sec = tubeSection(0.1, 0.002);
  const buck = shellBuckling(70e9, 0.33, sec.Rm, sec.t);

  it('adds axial and bending stress on the compression side (Nakka Eq. 13)', () => {
    const sp = stressAt(sec, buck, 240e6, 1000, 100);
    expect(sp.sigmaAxial).toBeCloseTo(1000 / sec.A, 6);
    expect(sp.sigmaBending).toBeCloseTo(100 / sec.Z, 6);
    expect(sp.sigmaCompMax).toBeCloseTo(sp.sigmaAxial + sp.sigmaBending, 6);
    expect(sp.sfStrength).toBeCloseTo(240e6 / sp.sigmaCompMax, 6);
  });

  it('equivalent axial load approaches N + 2M/R for a thin wall', () => {
    const thin = tubeSection(0.2, 0.0005);
    const sp = stressAt(thin, null, 1, 1000, 200);
    const approx = 1000 + (2 * 200) / thin.Rm;
    expect(Math.abs(sp.Peq - approx) / approx).toBeLessThan(0.01);
  });

  it('tension-side stress governs when the tube is in axial tension', () => {
    const sp = stressAt(sec, buck, 240e6, -2000, 10);
    expect(sp.sigmaMax).toBeCloseTo(sp.sigmaTensMax, 8);
    expect(sp.Rc).toBe(0);
  });
});
