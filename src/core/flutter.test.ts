import { describe, expect, it } from 'vitest';
import { atmosphere } from './atmosphere';
import { checkFlutter, finRatios, FLUTTER_DN_RATIO, flutterVelocity } from './flutter';
import type { FlightState } from './loads';
import type { FinSet, Rocket } from './model';

const fin: FinSet = {
  id: 'f', type: 'finset', name: 'Fins', parentId: 'b', position: { ref: 'bottom', offset: 0 }, count: 3,
  rootChord: 0.2, tipChord: 0.08, span: 0.11, sweep: 0.1, thickness: 0.0032, materialId: 'g10', massOverride: null,
};

describe('fin flutter (NACA TN 4197)', () => {
  it('D_N / p₀ = 24 ε γ / π = 2.674 with ε = 0.25, γ = 1.4 (Martin, NACA TN 4197)', () => {
    expect(FLUTTER_DN_RATIO).toBeCloseTo(2.674, 3);
  });

  it('matches the TN 4197 expression evaluated by hand', () => {
    const r = finRatios(fin);
    const S = (0.11 * 0.28) / 2;
    expect(r.AR).toBeCloseTo((0.11 * 0.11) / S, 12);
    expect(r.lambda).toBeCloseTo(0.4, 12);
    expect(r.tOverC).toBeCloseTo(0.016, 12);
    const atm = atmosphere(0);
    const G = 3e9;
    const X = (2.674 * atm.p * r.AR ** 3 * 1.4) / (2 * (r.AR + 2) * 0.016 ** 3);
    expect(flutterVelocity(G, r, atm.p, atm.a)).toBeCloseTo(atm.a * Math.sqrt(G / X), -1);
  });

  it('scales with (t/c)^1.5, √G and 1/√p', () => {
    const r = finRatios(fin);
    const v = flutterVelocity(3e9, r, 1e5, 340);
    expect(flutterVelocity(3e9, { ...r, tOverC: 2 * r.tOverC }, 1e5, 340) / v).toBeCloseTo(2 ** 1.5, 9);
    expect(flutterVelocity(12e9, r, 1e5, 340) / v).toBeCloseTo(2, 9);
    expect(flutterVelocity(3e9, r, 4e5, 340) / v).toBeCloseTo(0.5, 9);
  });

  it('takes the worst flight state and compares flutter speed with flight speed', () => {
    const rocket: Rocket = { name: 't', customMaterials: [], components: [fin] };
    const mk = (h: number, V: number): FlightState => {
      const atm = atmosphere(h);
      const M = V / atm.a;
      return { label: `h${h}`, q: 0.5 * atm.rho * V * V, mach: M, alpha: 0, aSensed: 0, propellantFraction: 0, velocity: V, altitude: h };
    };
    const [c] = checkFlutter(rocket, [mk(3000, 200), mk(0, 200)], 1.15);
    // Sea level has the higher pressure, so the lower flutter speed.
    expect(c.label).toBe('h0');
    const atm = atmosphere(0);
    expect(c.flutterVelocity!).toBeCloseTo(flutterVelocity(3e9, finRatios(fin), atm.p, atm.a), 6);
    expect(c.ratio).toBeCloseTo(c.flutterVelocity! / 200, 9);
    expect(c.margin).toBeCloseTo(c.ratio / 1.15 - 1, 12);
  });
});
