import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, runAnalysis } from './analysis';
import { DEFAULT_FLIGHT } from './flight';
import { TEMPLATE_ALPHA_DEG, TEMPLATES, templateFlight } from './templates';

describe('example rockets', () => {
  it('have unique ids', () => {
    expect(new Set(TEMPLATES.map((t) => t.id)).size).toBe(TEMPLATES.length);
  });

  for (const t of TEMPLATES) {
    it(`"${t.name}" is stable, in equilibrium and passes at its own design condition`, () => {
      const rocket = t.build();
      const flight = templateFlight(t, DEFAULT_FLIGHT);
      const res = runAnalysis(rocket, flight, DEFAULT_SETTINGS);
      expect(res.ok).toBe(true);
      // Stable on the pad and at burnout (at least one calibre).
      expect(res.stabilityLoaded.margin).toBeGreaterThan(1);
      expect(res.stabilityBurnout.margin).toBeGreaterThan(1);
      // Equilibrium: shear and moment return to zero at the tail.
      const loads = res.cases[res.designIndex];
      const n = loads.x.length - 1;
      expect(Math.abs(loads.shear[n])).toBeLessThan(1e-6 * Math.max(1, loads.peaks.shear));
      expect(Math.abs(loads.moment[n])).toBeLessThan(1e-6 * Math.max(1, loads.peaks.moment));
      // Every example is a sound design: all sections and joints pass.
      expect(res.structure!.status).toBe('pass');
      expect(Number.isFinite(res.structure!.minMargin)).toBe(true);
    });
  }

  it('examples use the default 15° design angle of attack', () => {
    for (const t of TEMPLATES) {
      const f = templateFlight(t, DEFAULT_FLIGHT);
      expect(f.source).toBe('velocity');
      expect(f.aoa.mode).toBe('fixed');
      expect(f.aoa.alpha).toBeCloseTo(DEFAULT_FLIGHT.aoa.alpha, 12);
      expect((f.aoa.alpha * 180) / Math.PI).toBeCloseTo(TEMPLATE_ALPHA_DEG, 9);
    }
  });
});
