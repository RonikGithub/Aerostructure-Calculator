import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, runAnalysis } from './analysis';
import { DEFAULT_FLIGHT } from './flight';
import { alphaValues, runAoaSweep } from './sweep';
import { defaultRocket } from './templates';

const deg = Math.PI / 180;
const linear = { ...DEFAULT_SETTINGS, aero: { compressibility: true, bodyLift: false } };

describe('angle-of-attack sweep', () => {
  const rocket = defaultRocket();
  const res = runAnalysis(rocket, DEFAULT_FLIGHT, linear);
  const base = res.cases[res.designIndex].state;

  it('spaces α evenly between the limits', () => {
    const a = alphaValues({ alphaMin: 1 * deg, alphaMax: 10 * deg, points: 10 });
    expect(a.length).toBe(10);
    expect(a[0]).toBeCloseTo(1 * deg, 12);
    expect(a[9]).toBeCloseTo(10 * deg, 12);
    expect(a[1] - a[0]).toBeCloseTo(1 * deg, 12);
  });

  it('reproduces the main analysis at the design α', () => {
    const s = runAoaSweep(rocket, res.layout, res.aero, base, linear, { alphaMin: base.alpha, alphaMax: 2 * base.alpha, points: 2 });
    for (const m of res.structure!.members) {
      const ser = s.members.find((x) => x.id === m.id)!;
      expect(ser.sf[0]).toBeCloseTo(m.governing.sf, 6);
    }
    expect(s.peakMoment[0]).toBeCloseTo(Math.abs(res.cases[res.designIndex].peaks.moment), 6);
  });

  it('bending moment is linear in α without body lift (Barrowman N = q A CNα α)', () => {
    const s = runAoaSweep(rocket, res.layout, res.aero, base, linear, { alphaMin: 2 * deg, alphaMax: 4 * deg, points: 2 });
    expect(s.peakMoment[1] / s.peakMoment[0]).toBeCloseTo(2, 6);
    expect(s.normalForce[1] / s.normalForce[0]).toBeCloseTo(2, 6);
  });

  it('the allowable α puts the lowest section at zero margin', () => {
    // Thin-walled variant so a section reaches zero margin well inside the sweep.
    const thin = { ...rocket, components: rocket.components.map((c) => (c.type === 'bodytube' ? { ...c, wallThickness: 0.0005 } : c)) };
    const r2 = runAnalysis(thin, DEFAULT_FLIGHT, linear);
    const b2 = r2.cases[r2.designIndex].state;
    const s = runAoaSweep(thin, r2.layout, r2.aero, b2, linear, { alphaMin: 1 * deg, alphaMax: 60 * deg, points: 30 });
    expect(s.alphaAllowable).not.toBeNull();
    const a = s.alphaAllowable!;
    const at = runAoaSweep(thin, r2.layout, r2.aero, b2, linear, { alphaMin: a, alphaMax: a + 1e-6, points: 2 });
    expect(Math.abs(at.minMargin[0])).toBeLessThan(1e-4);
    // Factor of safety falls as α grows.
    const m = s.members.find((x) => x.kind === 'tube')!;
    expect(m.sf[10]).toBeLessThan(m.sf[0]);
  });
});
