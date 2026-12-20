import { describe, expect, it } from 'vitest';
import {
  couplerThicknessForEqualZ,
  dragForceFromMach,
  dynamicPressure,
  fusestruMaxLoad,
  fusestruWallStress,
  normalForce,
  tubeSectionModulus,
  twoForceBeam,
} from './nakka';

describe('Nakka fusestru worked examples (US units)', () => {
  it('Coke-can wall stress: 160 lb on D = 2.58 in, t = 0.0043 in gives about 4600 psi', () => {
    const f = fusestruWallStress(160, 2.58, 0.0043);
    expect(f).toBeGreaterThan(4500);
    expect(f).toBeLessThan(4650);
  });

  it('Body tube allowable load: F = 15,000 psi, D = 2.234 in, t = 0.016 in gives about 1680 lb', () => {
    // Page prints 1675 lb; the exact product is 1684 lb.
    const P = fusestruMaxLoad(16000, 15000, 2.234, 0.016);
    expect(P).toBeCloseTo(1684.3, 0);
  });

  it('Supersonic drag: ½·1.4·14.7 psia·1.5²·1.55·3.98 in² ≈ 143 lb', () => {
    expect(dragForceFromMach(1.4, 14.7, 1.5, 1.55, 3.98)).toBeCloseTo(142.8, 0);
  });

  it('½kpM² equals ½ρV² for the same flight condition', () => {
    // Sea level SI: p = 101325 Pa, a = 340.29 m/s, M = 1.5
    const qFromMach = 0.5 * 1.4 * 101325 * 1.5 * 1.5;
    const V = 1.5 * 340.294;
    expect(dynamicPressure(1.225, V)).toBeCloseTo(qFromMach, -1);
  });
});

describe('Nakka Appendix B worked example (metric)', () => {
  it('q = ½ · 1.10 · 300² = 0.0495 N/mm²', () => {
    expect(dynamicPressure(1.1, 300) / 1e6).toBeCloseTo(0.0495, 4);
  });

  it('Nose normal force at α = 10°, d = 75 mm: N = q A CNα α', () => {
    const A = (Math.PI / 4) * 0.075 ** 2; // 4418 mm²
    expect(A * 1e6).toBeCloseTo(4418, 0);
    const N = normalForce(49500, A, 2, (10 * Math.PI) / 180);
    expect(N).toBeCloseTo(76.3, 1);
  });
});

describe('Nakka RD_body couplers', () => {
  it('Coupler for equal section modulus: 75 mm OD × 1.65 mm tube needs about 1.8 mm', () => {
    const t = couplerThicknessForEqualZ(0.075, 0.0717);
    // Exact Z-matching gives 1.83 mm (Nakka's thin-wall closed form prints 1.92 mm).
    expect(t * 1000).toBeGreaterThan(1.75);
    expect(t * 1000).toBeLessThan(1.95);
    const Zb = tubeSectionModulus(0.075, 0.0717);
    const Zc = tubeSectionModulus(0.0717, 0.0717 - 2 * t);
    expect(Zc).toBeCloseTo(Zb, 10);
  });

});

describe('Nakka two-force bending model', () => {
  const input = { Nn: 80, Nf: 300, x1: 1.1, x2: 0.6 };
  const r = twoForceBeam(input);

  it('satisfies force equilibrium', () => {
    expect(r.w1 * input.x1 + r.w2 * input.x2).toBeCloseTo(input.Nn + input.Nf, 8);
  });

  it('satisfies moment equilibrium about the CG', () => {
    const m = -input.Nn * input.x1 + input.Nf * input.x2 + (r.w1 * input.x1 ** 2) / 2 - (r.w2 * input.x2 ** 2) / 2;
    expect(m).toBeCloseTo(0, 8);
  });

  it('has zero moment at both ends and shear closing to −Nf at the fin CP', () => {
    expect(r.moment(0)).toBe(0);
    expect(r.moment(r.L - 1e-12)).toBeCloseTo(0, 6);
    expect(r.shear(r.L)).toBeCloseTo(-input.Nf, 6);
  });

  it('symmetric case gives the textbook result Mmax = N L / 4 (w = 2N/L)', () => {
    const s = twoForceBeam({ Nn: 100, Nf: 100, x1: 0.5, x2: 0.5 });
    expect(s.w1).toBeCloseTo(200, 8);
    expect(Math.abs(s.Mmax)).toBeCloseTo(25, 8);
    expect(s.xMmax).toBeCloseTo(0.5, 8);
  });

  it('Mmax lies where the shear is zero', () => {
    expect(Math.abs(r.shear(r.xMmax))).toBeLessThan(1e-6 * (input.Nn + input.Nf) + 1e-9 + Math.abs(r.shear(input.x1)) * (r.xMmax === input.x1 ? 1 : 0));
  });
});
