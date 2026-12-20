/**
 * Flight conditions. Three ways to describe the design point:
 *  - 'velocity': maximum velocity and the altitude where it occurs (density from USSA-1976)
 *  - 'q':        dynamic pressure and Mach number directly
 *  - 'csv':      a time history (time + altitude, optionally velocity), e.g. an
 *                altimeter log or an OpenRocket CSV export
 *
 * Assumptions for CSV data: near-vertical ascent, so sensed axial acceleration
 * a_s = dV/dt + g; only the ascent (launch to apogee) is analysed.
 */

import { atmosphere } from './atmosphere';
import { G0 } from './units';
import type { FlightState } from './loads';

export type FlightSource = 'velocity' | 'q' | 'csv';
export type Smoothing = 'none' | 'light' | 'medium' | 'heavy';

export interface AoASettings {
  mode: 'fixed' | 'gust';
  /** Design angle of attack, rad (fixed mode) */
  alpha: number;
  /** Horizontal gust speed, m/s (gust mode) */
  gust: number;
  /** Cap on α in gust mode, rad */
  maxAlpha: number;
}

export interface FlightData {
  fileName: string;
  t: number[];
  h: number[];
  /** Optional measured or simulated velocity, m/s */
  v: number[] | null;
}

export interface FlightInput {
  source: FlightSource;
  /** m/s */
  velocity: number;
  /** m above ground level at the design point */
  altitude: number;
  /** Pa */
  q: number;
  mach: number;
  /** Sensed axial acceleration at the design point, in g */
  accelG: number;
  motorState: 'loaded' | 'burnout';
  csv: FlightData | null;
  /** Motor burn time, s. null = time of maximum velocity. */
  burnTime: number | null;
  smoothing: Smoothing;
  /** Launch site elevation above sea level, m */
  siteElevation: number;
  aoa: AoASettings;
}

export const DEFAULT_FLIGHT: FlightInput = {
  source: 'velocity',
  velocity: 260,
  altitude: 600,
  q: 35000,
  mach: 0.75,
  accelG: 12,
  motorState: 'burnout',
  csv: null,
  burnTime: null,
  smoothing: 'medium',
  siteElevation: 0,
  aoa: { mode: 'fixed', alpha: (12 * Math.PI) / 180, gust: 9, maxAlpha: (15 * Math.PI) / 180 },
};

export function alphaFor(aoa: AoASettings, velocity: number): number {
  if (aoa.mode === 'fixed') return aoa.alpha;
  if (velocity <= 0) return aoa.maxAlpha;
  return Math.min(Math.atan(aoa.gust / velocity), aoa.maxAlpha);
}

/** Single design point for the 'velocity' and 'q' sources. */
export function designState(f: FlightInput): FlightState {
  const atm = atmosphere(f.altitude + f.siteElevation);
  let q: number;
  let mach: number;
  let V: number;
  if (f.source === 'q') {
    q = f.q;
    mach = f.mach;
    V = f.mach * atm.a;
  } else {
    V = f.velocity;
    q = 0.5 * atm.rho * V * V;
    mach = V / atm.a;
  }
  return {
    label: 'Design point',
    q,
    mach,
    alpha: alphaFor(f.aoa, V),
    aSensed: f.accelG * G0,
    propellantFraction: f.motorState === 'loaded' ? 1 : 0,
    velocity: V,
    altitude: f.altitude,
  };
}

// ---------------------------------------------------------------------------
// CSV parsing
// ---------------------------------------------------------------------------

export interface CsvTable {
  headers: string[];
  rows: number[][];
}

function splitLine(line: string, delim: string | RegExp): string[] {
  return line.split(delim).map((s) => s.trim().replace(/^"|"$/g, ''));
}

function detectDelimiter(lines: string[]): string | RegExp {
  const sample = lines.slice(0, 20).join('\n');
  const counts: Array<[string | RegExp, number]> = [
    [',', (sample.match(/,/g) || []).length],
    [';', (sample.match(/;/g) || []).length],
    ['\t', (sample.match(/\t/g) || []).length],
  ];
  counts.sort((a, b) => b[1] - a[1]);
  if (counts[0][1] > 0) return counts[0][0];
  return /\s+/;
}

const isNumeric = (s: string) => s !== '' && Number.isFinite(Number(s));

/**
 * Parse delimited text. Comment lines start with '#'. The header is the last
 * non-numeric line (comment or not) before the first numeric row, which handles
 * OpenRocket exports ("# Time (s),Altitude (m),...").
 */
export function parseCsv(text: string): CsvTable {
  const lines = text.split(/\r?\n/).filter((l) => l.trim() !== '');
  const delim = detectDelimiter(lines.filter((l) => !l.startsWith('#')));
  let headers: string[] = [];
  const rows: number[][] = [];
  let headerCandidate: string[] = [];
  for (const raw of lines) {
    const isComment = raw.trim().startsWith('#');
    const line = isComment ? raw.trim().replace(/^#\s*/, '') : raw;
    const parts = splitLine(line, delim);
    const numeric = parts.length > 0 && parts.every(isNumeric);
    if (numeric && !isComment) {
      if (rows.length === 0) headers = headerCandidate;
      rows.push(parts.map(Number));
    } else if (rows.length === 0 && parts.length >= 2) {
      headerCandidate = parts;
    }
  }
  const width = rows[0]?.length ?? 0;
  if (headers.length !== width) headers = Array.from({ length: width }, (_, i) => headers[i] ?? `Column ${i + 1}`);
  return { headers, rows: rows.filter((r) => r.length === width) };
}

export interface ColumnMapping {
  time: number;
  altitude: number;
  velocity: number | null;
  timeScale: number;
  altitudeScale: number;
  velocityScale: number;
}

function unitScale(header: string, kind: 'time' | 'length' | 'velocity'): number {
  const h = header.toLowerCase();
  if (kind === 'time') return /\(ms\)|\bms\b|millis/.test(h) ? 1e-3 : 1;
  if (kind === 'length') return /\(ft\)|\bft\b|feet/.test(h) ? 0.3048 : /\(km\)/.test(h) ? 1000 : 1;
  return /ft\/s|fps|ft\/sec/.test(h) ? 0.3048 : /km\/h|kph/.test(h) ? 1 / 3.6 : /mph/.test(h) ? 0.44704 : 1;
}

export function detectColumns(table: CsvTable): ColumnMapping {
  const H = table.headers.map((h) => h.toLowerCase());
  const find = (re: RegExp) => H.findIndex((h) => re.test(h));
  let time = find(/time/);
  if (time < 0) time = 0;
  let altitude = find(/altitude|height|alt\b|agl/);
  if (altitude < 0) altitude = table.headers.length > 1 ? 1 : 0;
  let velocity: number | null = find(/total velocity/);
  if (velocity < 0) velocity = find(/vertical velocity/);
  if (velocity < 0) velocity = find(/velocity|speed/);
  if (velocity < 0) velocity = null;
  return {
    time,
    altitude,
    velocity,
    timeScale: unitScale(table.headers[time] ?? '', 'time'),
    altitudeScale: unitScale(table.headers[altitude] ?? '', 'length'),
    velocityScale: velocity !== null ? unitScale(table.headers[velocity] ?? '', 'velocity') : 1,
  };
}

export function buildFlightData(fileName: string, table: CsvTable, map: ColumnMapping, maxRows = 6000): FlightData {
  let rows = table.rows;
  if (rows.length > maxRows) {
    const step = rows.length / maxRows;
    rows = Array.from({ length: maxRows }, (_, i) => rows[Math.floor(i * step)]);
  }
  const t = rows.map((r) => r[map.time] * map.timeScale);
  const h = rows.map((r) => r[map.altitude] * map.altitudeScale);
  const v = map.velocity !== null ? rows.map((r) => r[map.velocity!] * map.velocityScale) : null;
  // Sort by time and drop duplicate timestamps.
  const idx = t.map((_, i) => i).sort((a, b) => t[a] - t[b]);
  const out: FlightData = { fileName, t: [], h: [], v: v ? [] : null };
  let last = -Infinity;
  for (const i of idx) {
    if (!(t[i] > last)) continue;
    last = t[i];
    out.t.push(t[i]);
    out.h.push(h[i]);
    if (v && out.v) out.v.push(v[i]);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Time-history processing
// ---------------------------------------------------------------------------

export interface FlightHistory {
  t: number[];
  h: number[];
  v: number[];
  /** Kinematic acceleration along the path, m/s² */
  a: number[];
  /** Sensed axial acceleration, m/s² */
  aSensed: number[];
  mach: number[];
  q: number[];
  rho: number[];
  alpha: number[];
  propellantFraction: number[];
  launchTime: number;
  apogeeTime: number;
  burnTime: number;
  maxQIndex: number;
  maxVIndex: number;
  maxAccelIndex: number;
  warnings: string[];
}

const SMOOTH_WINDOW: Record<Smoothing, number> = { none: 0, light: 0.05, medium: 0.15, heavy: 0.4 };

function movingAverage(y: number[], half: number): number[] {
  if (half <= 0) return y.slice();
  const n = y.length;
  const out = new Array<number>(n);
  const prefix = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) prefix[i + 1] = prefix[i] + y[i];
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - half);
    const b = Math.min(n - 1, i + half);
    out[i] = (prefix[b + 1] - prefix[a]) / (b - a + 1);
  }
  return out;
}

function gradient(y: number[], dt: number): number[] {
  const n = y.length;
  if (n < 2) return y.map(() => 0);
  const g = new Array<number>(n);
  g[0] = (y[1] - y[0]) / dt;
  g[n - 1] = (y[n - 1] - y[n - 2]) / dt;
  for (let i = 1; i < n - 1; i++) g[i] = (y[i + 1] - y[i - 1]) / (2 * dt);
  return g;
}

function interp(xs: number[], ys: number[], x: number): number {
  if (x <= xs[0]) return ys[0];
  if (x >= xs[xs.length - 1]) return ys[ys.length - 1];
  let lo = 0;
  let hi = xs.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (xs[mid] <= x) lo = mid;
    else hi = mid;
  }
  const t = (x - xs[lo]) / (xs[hi] - xs[lo]);
  return ys[lo] + t * (ys[hi] - ys[lo]);
}

export function processFlight(data: FlightData, f: FlightInput): FlightHistory {
  const warnings: string[] = [];
  const empty: FlightHistory = {
    t: [], h: [], v: [], a: [], aSensed: [], mach: [], q: [], rho: [], alpha: [], propellantFraction: [],
    launchTime: 0, apogeeTime: 0, burnTime: 0, maxQIndex: 0, maxVIndex: 0, maxAccelIndex: 0, warnings,
  };
  if (data.t.length < 5) {
    warnings.push('The flight data needs at least 5 rows of time and altitude.');
    return empty;
  }
  // Resample to a uniform time step (median of the raw steps, at least 1 ms).
  const steps: number[] = [];
  for (let i = 1; i < data.t.length; i++) steps.push(data.t[i] - data.t[i - 1]);
  steps.sort((a, b) => a - b);
  const dt = Math.max(steps[Math.floor(steps.length / 2)], 1e-3);
  const t0 = data.t[0];
  const t1 = data.t[data.t.length - 1];
  const n = Math.min(20000, Math.floor((t1 - t0) / dt) + 1);
  const t = Array.from({ length: n }, (_, i) => t0 + i * dt);
  const hRaw = t.map((x) => interp(data.t, data.h, x));
  const half = Math.round(SMOOTH_WINDOW[f.smoothing] / dt / 2);
  // Two passes of a moving average ≈ triangular filter.
  const h = movingAverage(movingAverage(hRaw, half), half);
  let v: number[];
  if (data.v) {
    v = movingAverage(movingAverage(t.map((x) => interp(data.t, data.v!, x)), half), half);
  } else {
    v = movingAverage(gradient(h, dt), half);
  }
  const a = movingAverage(gradient(v, dt), half);

  // Ascent window: launch (altitude 1 m above the start or v > 2 m/s) to apogee.
  const hStart = h[0];
  let iLaunch = h.findIndex((y, i) => y > hStart + 1 || v[i] > 2);
  if (iLaunch < 0) iLaunch = 0;
  iLaunch = Math.max(0, iLaunch - Math.round(0.2 / dt));
  let iApogee = iLaunch;
  for (let i = iLaunch; i < n; i++) if (h[i] > h[iApogee]) iApogee = i;
  if (iApogee - iLaunch < 3) {
    warnings.push('Could not find an ascent in the flight data (altitude never rises).');
    return { ...empty, warnings };
  }
  const sl = (arr: number[]) => arr.slice(iLaunch, iApogee + 1);
  const T = sl(t);
  const Hh = sl(h).map((y) => y - hStart);
  const Vv = sl(v).map((y) => Math.max(y, 0));
  const Aa = sl(a);
  const launchTime = T[0];
  let maxVIndex = 0;
  for (let i = 0; i < Vv.length; i++) if (Vv[i] > Vv[maxVIndex]) maxVIndex = i;
  const burnTime = f.burnTime ?? Math.max(T[maxVIndex] - launchTime, dt);

  const out: FlightHistory = {
    t: T.map((x) => x - launchTime),
    h: Hh,
    v: Vv,
    a: Aa,
    aSensed: [],
    mach: [],
    q: [],
    rho: [],
    alpha: [],
    propellantFraction: [],
    launchTime,
    apogeeTime: T[T.length - 1] - launchTime,
    burnTime,
    maxQIndex: 0,
    maxVIndex,
    maxAccelIndex: 0,
    warnings,
  };
  for (let i = 0; i < T.length; i++) {
    const atm = atmosphere(Hh[i] + f.siteElevation);
    const V = Vv[i];
    out.rho.push(atm.rho);
    out.mach.push(V / atm.a);
    out.q.push(0.5 * atm.rho * V * V);
    out.aSensed.push(Aa[i] + G0);
    out.alpha.push(alphaFor(f.aoa, V));
    out.propellantFraction.push(Math.min(1, Math.max(0, 1 - out.t[i] / burnTime)));
  }
  for (let i = 0; i < T.length; i++) {
    if (out.q[i] > out.q[out.maxQIndex]) out.maxQIndex = i;
    if (out.aSensed[i] > out.aSensed[out.maxAccelIndex]) out.maxAccelIndex = i;
  }
  if (!data.v) warnings.push('Velocity was derived from altitude assuming vertical flight; check smoothing if the curves look noisy.');
  return out;
}

/** Pick load cases from a history: uniform samples plus the key instants. */
export function historyStates(hist: FlightHistory, maxCases = 120): { states: FlightState[]; indices: number[] } {
  const n = hist.t.length;
  if (n === 0) return { states: [], indices: [] };
  const set = new Set<number>();
  const step = Math.max(1, Math.floor(n / maxCases));
  for (let i = 0; i < n; i += step) set.add(i);
  set.add(n - 1);
  set.add(hist.maxQIndex);
  set.add(hist.maxAccelIndex);
  set.add(hist.maxVIndex);
  // Peak q·α (bending driver)
  let iqa = 0;
  for (let i = 0; i < n; i++) if (hist.q[i] * hist.alpha[i] > hist.q[iqa] * hist.alpha[iqa]) iqa = i;
  set.add(iqa);
  const indices = [...set].sort((a, b) => a - b);
  const states = indices.map((i) => ({
    label: `t = ${hist.t[i].toFixed(2)} s`,
    q: hist.q[i],
    mach: hist.mach[i],
    alpha: hist.alpha[i],
    aSensed: hist.aSensed[i],
    propellantFraction: hist.propellantFraction[i],
    velocity: hist.v[i],
    altitude: hist.h[i],
    time: hist.t[i],
  }));
  return { states, indices };
}

/** Generate a synthetic flight CSV for demos and tests (boost then coast, vertical). */
export function syntheticFlightCsv(opts: { burnTime: number; accel: number; cd: number; massOverArea: number; dt?: number } = { burnTime: 2.5, accel: 110, cd: 0.5, massOverArea: 700 }): string {
  const dt = opts.dt ?? 0.02;
  let t = 0;
  let h = 0;
  let v = 0;
  const lines = ['Time (s),Altitude (m),Vertical velocity (m/s)'];
  while (t < 60) {
    const atm = atmosphere(h);
    const drag = (0.5 * atm.rho * v * v * opts.cd) / opts.massOverArea;
    const thrustAcc = t < opts.burnTime ? opts.accel : 0;
    const acc = thrustAcc - drag * Math.sign(v) - G0;
    v += acc * dt;
    h += v * dt;
    t += dt;
    lines.push(`${t.toFixed(3)},${h.toFixed(3)},${v.toFixed(3)}`);
    if (v < 0 && t > opts.burnTime) break;
  }
  return lines.join('\n');
}
