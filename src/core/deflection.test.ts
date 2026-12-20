import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, runAnalysis } from './analysis';
import { airframeDeflection, deflectionFromMoment } from './deflection';
import { DEFAULT_FLIGHT } from './flight';
import { TEMPLATES, templateFlight } from './templates';

const grid = (L: number, n: number) => Array.from({ length: n + 1 }, (_, i) => (L * i) / n);

describe('bending deflection', () => {
  it('pure bending: midspan deflection M L² / (8 EI) from the chord (Gere, Mechanics of Materials, Table G-2)', () => {
    const L = 2;
    const EI = 1500;
    const M0 = 30;
    const x = grid(L, 400);
    const d = deflectionFromMoment(x, x.map(() => M0), x.map(() => EI));
    const mid = d.v[200];
    expect(mid).toBeCloseTo((-M0 * L * L) / (8 * EI), 6);
    expect(d.maxAbs).toBeCloseTo((M0 * L * L) / (8 * EI), 6);
    expect(d.xAtMax).toBeCloseTo(L / 2, 6);
  });

  it('simply supported beam, central point load: δ = P L³ / (48 EI) (Gere, Table G-2)', () => {
    const L = 1.5;
    const EI = 800;
    const P = 120;
    const x = grid(L, 600);
    const M = x.map((xi) => (P / 2) * Math.min(xi, L - xi));
    const d = deflectionFromMoment(x, M, x.map(() => EI));
    expect(d.maxAbs).toBeCloseTo((P * L ** 3) / (48 * EI), 6);
  });

  it('is zero at the nose tip and the tail and finite for every example rocket', () => {
    for (const t of TEMPLATES) {
      const rocket = t.build();
      const res = runAnalysis(rocket, templateFlight(t, DEFAULT_FLIGHT), DEFAULT_SETTINGS);
      const d = airframeDeflection(rocket, res.layout, res.cases[res.designIndex]);
      expect(d.v[0]).toBeCloseTo(0, 12);
      expect(d.v[d.v.length - 1]).toBeCloseTo(0, 12);
      expect(Number.isFinite(d.maxAbs)).toBe(true);
      expect(d.maxAbs).toBeGreaterThan(0);
      // Elastic deflection stays a small fraction of the length.
      expect(d.maxAbs).toBeLessThan(0.01 * res.layout.stackLength);
    }
  });
});
