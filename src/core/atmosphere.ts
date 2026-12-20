/**
 * U.S. Standard Atmosphere, 1976 — lower seven layers (0 to 86 km geometric).
 * Input is geometric altitude above mean sea level in metres.
 */

export interface AtmosphereState {
  /** Temperature, K */
  T: number;
  /** Static pressure, Pa */
  p: number;
  /** Density, kg/m³ */
  rho: number;
  /** Speed of sound, m/s */
  a: number;
}

const R_AIR = 287.05287; // J/(kg·K)
const GAMMA = 1.4;
const G0 = 9.80665;
const R_EARTH = 6356766; // m, effective radius used by USSA-1976

// Geopotential base altitude (m'), lapse rate (K/m')
const LAYERS: Array<{ h: number; L: number }> = [
  { h: 0, L: -0.0065 },
  { h: 11000, L: 0 },
  { h: 20000, L: 0.001 },
  { h: 32000, L: 0.0028 },
  { h: 47000, L: 0 },
  { h: 51000, L: -0.0028 },
  { h: 71000, L: -0.002 },
];
const H_TOP = 84852;

// Precompute base temperature and pressure for each layer.
const BASE: Array<{ h: number; L: number; T: number; p: number }> = [];
{
  let T = 288.15;
  let p = 101325;
  for (let i = 0; i < LAYERS.length; i++) {
    const { h, L } = LAYERS[i];
    BASE.push({ h, L, T, p });
    const hNext = i + 1 < LAYERS.length ? LAYERS[i + 1].h : H_TOP;
    const dh = hNext - h;
    if (L === 0) {
      p = p * Math.exp((-G0 * dh) / (R_AIR * T));
    } else {
      const Tn = T + L * dh;
      p = p * Math.pow(Tn / T, -G0 / (R_AIR * L));
      T = Tn;
    }
  }
}

export function geopotentialAltitude(zGeometric: number): number {
  return (R_EARTH * zGeometric) / (R_EARTH + zGeometric);
}

export function atmosphere(altitudeMSL: number): AtmosphereState {
  const z = Math.min(Math.max(altitudeMSL, -5000), 86000);
  const h = Math.min(geopotentialAltitude(z), H_TOP);
  let layer = BASE[0];
  for (const b of BASE) {
    if (h >= b.h) layer = b;
  }
  const dh = h - layer.h;
  let T: number;
  let p: number;
  if (layer.L === 0) {
    T = layer.T;
    p = layer.p * Math.exp((-G0 * dh) / (R_AIR * T));
  } else {
    T = layer.T + layer.L * dh;
    p = layer.p * Math.pow(T / layer.T, -G0 / (R_AIR * layer.L));
  }
  const rho = p / (R_AIR * T);
  const a = Math.sqrt(GAMMA * R_AIR * T);
  return { T, p, rho, a };
}

export const AIR = { R: R_AIR, gamma: GAMMA };
