/**
 * Display-unit handling. The engineering core is SI-only; this module converts
 * SI values to and from the unit system the user picked.
 */

export type UnitSystem = 'SI' | 'US';

export type QuantityKind =
  | 'length' // component dimensions
  | 'thickness' // wall thickness
  | 'position' // station along the airframe
  | 'mass'
  | 'force'
  | 'moment'
  | 'stress'
  | 'modulus'
  | 'pressure' // dynamic pressure
  | 'velocity'
  | 'altitude'
  | 'acceleration' // shown in g in both systems
  | 'density'
  | 'angle'
  | 'time'
  | 'lineLoad'
  | 'area'
  | 'inertia' // area moment of inertia
  | 'sectionModulus'
  | 'massInertia' // mass moment of inertia
  | 'ratio';

export interface UnitDef {
  /** Unit label shown to the user. */
  label: string;
  /** Multiply a display value by this to get SI. */
  toSI: number;
  /** Default number of decimals for display. */
  decimals: number;
}

export const G0 = 9.80665;

const IN = 0.0254;
const FT = 0.3048;
const LB = 0.45359237;
const LBF = 4.4482216152605;
const PSI = 6894.757293168;

export const UNIT_TABLE: Record<UnitSystem, Record<QuantityKind, UnitDef>> = {
  SI: {
    length: { label: 'mm', toSI: 1e-3, decimals: 1 },
    thickness: { label: 'mm', toSI: 1e-3, decimals: 2 },
    position: { label: 'mm', toSI: 1e-3, decimals: 0 },
    mass: { label: 'kg', toSI: 1, decimals: 3 },
    force: { label: 'N', toSI: 1, decimals: 0 },
    moment: { label: 'N·m', toSI: 1, decimals: 1 },
    stress: { label: 'MPa', toSI: 1e6, decimals: 1 },
    modulus: { label: 'GPa', toSI: 1e9, decimals: 1 },
    pressure: { label: 'kPa', toSI: 1e3, decimals: 1 },
    velocity: { label: 'm/s', toSI: 1, decimals: 1 },
    altitude: { label: 'm', toSI: 1, decimals: 0 },
    acceleration: { label: 'g', toSI: G0, decimals: 1 },
    density: { label: 'kg/m³', toSI: 1, decimals: 0 },
    angle: { label: '°', toSI: Math.PI / 180, decimals: 1 },
    time: { label: 's', toSI: 1, decimals: 2 },
    lineLoad: { label: 'N/m', toSI: 1, decimals: 0 },
    area: { label: 'mm²', toSI: 1e-6, decimals: 0 },
    inertia: { label: 'mm⁴', toSI: 1e-12, decimals: 0 },
    sectionModulus: { label: 'mm³', toSI: 1e-9, decimals: 0 },
    massInertia: { label: 'kg·m²', toSI: 1, decimals: 3 },
    ratio: { label: '', toSI: 1, decimals: 2 },
  },
  US: {
    length: { label: 'in', toSI: IN, decimals: 2 },
    thickness: { label: 'in', toSI: IN, decimals: 3 },
    position: { label: 'in', toSI: IN, decimals: 1 },
    mass: { label: 'lb', toSI: LB, decimals: 3 },
    force: { label: 'lbf', toSI: LBF, decimals: 0 },
    moment: { label: 'lbf·in', toSI: LBF * IN, decimals: 0 },
    stress: { label: 'psi', toSI: PSI, decimals: 0 },
    modulus: { label: 'Msi', toSI: PSI * 1e6, decimals: 2 },
    pressure: { label: 'psi', toSI: PSI, decimals: 2 },
    velocity: { label: 'ft/s', toSI: FT, decimals: 0 },
    altitude: { label: 'ft', toSI: FT, decimals: 0 },
    acceleration: { label: 'g', toSI: G0, decimals: 1 },
    density: { label: 'lb/in³', toSI: LB / (IN * IN * IN), decimals: 4 },
    angle: { label: '°', toSI: Math.PI / 180, decimals: 1 },
    time: { label: 's', toSI: 1, decimals: 2 },
    lineLoad: { label: 'lbf/in', toSI: LBF / IN, decimals: 1 },
    area: { label: 'in²', toSI: IN * IN, decimals: 3 },
    inertia: { label: 'in⁴', toSI: IN ** 4, decimals: 4 },
    sectionModulus: { label: 'in³', toSI: IN ** 3, decimals: 4 },
    massInertia: { label: 'lb·in²', toSI: LB * IN * IN, decimals: 1 },
    ratio: { label: '', toSI: 1, decimals: 2 },
  },
};

export function unitOf(system: UnitSystem, kind: QuantityKind): UnitDef {
  return UNIT_TABLE[system][kind];
}

export function toDisplay(system: UnitSystem, kind: QuantityKind, si: number): number {
  return si / UNIT_TABLE[system][kind].toSI;
}

export function fromDisplay(system: UnitSystem, kind: QuantityKind, value: number): number {
  return value * UNIT_TABLE[system][kind].toSI;
}

export interface FormatOptions {
  decimals?: number;
  /** Append the unit label (default true). */
  unit?: boolean;
  /** Use significant figures instead of fixed decimals. */
  sig?: number;
}

/** Format an SI value in the given unit system, e.g. fmt('SI','force',1234) -> "1,234 N". */
export function fmt(system: UnitSystem, kind: QuantityKind, si: number | null | undefined, opts: FormatOptions = {}): string {
  const u = UNIT_TABLE[system][kind];
  if (si === null || si === undefined || !Number.isFinite(si)) return '—';
  const v = si / u.toSI;
  const text = formatNumber(v, opts.sig !== undefined ? { sig: opts.sig } : { decimals: opts.decimals ?? u.decimals });
  if (opts.unit === false || !u.label) return text;
  return u.label === '°' ? `${text}°` : `${text} ${u.label}`;
}

export function formatNumber(v: number, opts: { decimals?: number; sig?: number } = {}): string {
  if (!Number.isFinite(v)) return '—';
  if (opts.sig !== undefined) {
    if (v === 0) return '0';
    const mag = Math.floor(Math.log10(Math.abs(v)));
    const decimals = Math.max(0, opts.sig - 1 - mag);
    return v.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  }
  const d = opts.decimals ?? 2;
  // Avoid "-0"
  const rounded = Math.abs(v) < 0.5 * 10 ** -d ? 0 : v;
  return rounded.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
}

export const UNIT_CONSTANTS = { IN, FT, LB, LBF, PSI };
