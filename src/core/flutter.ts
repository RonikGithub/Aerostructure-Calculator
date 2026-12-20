/**
 * Fin flutter boundary from NACA TN 4197 (Martin, 1958), the form most often
 * used for model and amateur rockets:
 *
 *   V_f = a · √( G / X ),   X = (D_N/p₀) · p · AR³ (λ + 1) / ( 2 (AR + 2) (t/c)³ )
 *
 * D_N = 24 ε γ p₀ / π with γ = 1.4 and ε = 0.25 (section centre of gravity at
 * mid-chord, a quarter chord behind the aerodynamic centre), so D_N/p₀ ≈ 2.674.
 * AR = s²/S is the panel aspect ratio, λ = C_t/C_r, t/c uses the root chord,
 * G is the in-plane shear modulus of the fin material. p and a are the local
 * static pressure and speed of sound; here they come from q and Mach
 * (p = 2q / (γ M²)), so the check is a flutter Mach number against the flight
 * Mach number.
 *
 * The formula is a preliminary estimate for flat, untapered-thickness plates
 * clamped at the root. It is widely regarded as conservative, but it does not
 * cover fin cans, tip-to-tip layups or root-fillet stiffness.
 */

import type { FlightState } from './loads';
import { getMaterial, shearModulus } from './materials';
import type { FinSet, Rocket } from './model';
import type { Status } from './structures';

const GAMMA = 1.4;
const EPSILON = 0.25;
/** D_N / p₀ = 24 ε γ / π */
export const FLUTTER_DN_RATIO = (24 * EPSILON * GAMMA) / Math.PI;

export interface FinGeometryRatios {
  /** Panel aspect ratio s² / S */
  AR: number;
  /** Taper ratio C_t / C_r */
  lambda: number;
  /** Thickness over root chord */
  tOverC: number;
}

export function finRatios(f: FinSet): FinGeometryRatios {
  const S = (f.span * (f.rootChord + f.tipChord)) / 2;
  return {
    AR: S > 0 ? (f.span * f.span) / S : 0,
    lambda: f.rootChord > 0 ? f.tipChord / f.rootChord : 0,
    tOverC: f.rootChord > 0 ? f.thickness / f.rootChord : 0,
  };
}

/** Flutter speed, m/s, for shear modulus G (Pa), static pressure p (Pa) and speed of sound a (m/s). */
export function flutterVelocity(G: number, r: FinGeometryRatios, p: number, a: number): number {
  const { AR, lambda, tOverC } = r;
  if (G <= 0 || AR <= 0 || tOverC <= 0 || p <= 0) return Infinity;
  const X = (FLUTTER_DN_RATIO * p * AR ** 3 * (lambda + 1)) / (2 * (AR + 2) * tOverC ** 3);
  return a * Math.sqrt(G / X);
}

export interface FlutterCheck {
  id: string;
  name: string;
  materialName: string;
  /** Shear modulus used, Pa */
  G: number;
  ratios: FinGeometryRatios;
  /** Governing flight state (lowest flutter-to-flight speed ratio) */
  label: string;
  mach: number;
  /** Flight speed, m/s (null when the state has no velocity) */
  velocity: number | null;
  pressure: number;
  flutterMach: number;
  flutterVelocity: number | null;
  /** Flutter speed / flight speed */
  ratio: number;
  /** Required ratio */
  factor: number;
  margin: number;
  status: Status;
}

/** Required flutter speed / flight speed: 15 % margin on airspeed (MIL-A-8870C). */
export const DEFAULT_FLUTTER_FACTOR = 1.15;

/** Flutter check of every fin set over the flight states; keeps the worst state per fin set. */
export function checkFlutter(rocket: Rocket, states: FlightState[], factor = DEFAULT_FLUTTER_FACTOR): FlutterCheck[] {
  const out: FlutterCheck[] = [];
  for (const c of rocket.components) {
    if (c.type !== 'finset') continue;
    const mat = getMaterial(c.materialId, rocket.customMaterials);
    const G = shearModulus(mat);
    const ratios = finRatios(c);
    let worst: FlutterCheck | null = null;
    for (const s of states) {
      if (!(s.mach > 0) || !(s.q > 0)) continue;
      const p = (2 * s.q) / (GAMMA * s.mach * s.mach);
      const flutterMach = flutterVelocity(G, ratios, p, 1);
      const ratio = flutterMach / s.mach;
      if (worst && ratio >= worst.ratio) continue;
      const a = s.velocity && s.velocity > 0 ? s.velocity / s.mach : null;
      const margin = ratio / factor - 1;
      worst = {
        id: c.id,
        name: c.name,
        materialName: mat.name,
        G,
        ratios,
        label: s.label,
        mach: s.mach,
        velocity: a ? s.velocity! : null,
        pressure: p,
        flutterMach,
        flutterVelocity: a ? flutterMach * a : null,
        ratio,
        factor,
        margin,
        status: margin >= 0 ? 'pass' : 'fail',
      };
    }
    if (worst) out.push(worst);
  }
  return out;
}
