/**
 * Material library. Values are typical room-temperature properties intended for
 * preliminary sizing. Composite and paper-based tube properties vary widely
 * between suppliers and layups: replace them with supplier data or coupon tests
 * before relying on a result.
 */

export type MaterialCategory = 'metal' | 'composite' | 'polymer' | 'paper' | 'wood';

export interface Material {
  id: string;
  name: string;
  category: MaterialCategory;
  /** Young's modulus (axial), Pa */
  E: number;
  /** Poisson's ratio */
  nu: number;
  /** In-plane shear modulus, Pa (fin flutter). When absent, E / (2(1 + ν)). */
  G?: number;
  /** Density, kg/m³ */
  density: number;
  /** Compressive yield strength (or compressive allowable for non-metals), Pa */
  yieldStrength: number;
  /** Ultimate strength, Pa */
  ultimateStrength: number;
  /** Ultimate bearing strength (e/D = 2), Pa */
  bearingStrength: number;
  /** True for materials where isotropic shell-buckling theory is a rough approximation. */
  anisotropic?: boolean;
  notes?: string;
  /** True for user-defined materials stored in the design file. */
  custom?: boolean;
}

const MPa = 1e6;
const GPa = 1e9;

export const MATERIALS: Material[] = [
  {
    id: 'al-6061-t6',
    name: 'Aluminium 6061-T6',
    category: 'metal',
    E: 68.9 * GPa,
    nu: 0.33,
    density: 2700,
    yieldStrength: 241 * MPa,
    ultimateStrength: 290 * MPa,
    bearingStrength: 607 * MPa,
    notes: 'Drawn tube, MMPDS-like design values (Fcy ≈ 35 ksi; Nakka uses 34 ksi).',
  },
  {
    id: 'al-7075-t6',
    name: 'Aluminium 7075-T6',
    category: 'metal',
    E: 71.7 * GPa,
    nu: 0.33,
    density: 2810,
    yieldStrength: 503 * MPa,
    ultimateStrength: 572 * MPa,
    bearingStrength: 1000 * MPa,
    notes: 'Typical values.',
  },
  {
    id: 'al-2024-t3',
    name: 'Aluminium 2024-T3',
    category: 'metal',
    E: 73.1 * GPa,
    nu: 0.33,
    density: 2780,
    yieldStrength: 345 * MPa,
    ultimateStrength: 483 * MPa,
    bearingStrength: 800 * MPa,
    notes: 'Typical values.',
  },
  {
    id: 'steel-4130',
    name: 'Steel 4130 (normalised)',
    category: 'metal',
    E: 205 * GPa,
    nu: 0.29,
    density: 7850,
    yieldStrength: 435 * MPa,
    ultimateStrength: 670 * MPa,
    bearingStrength: 1150 * MPa,
    notes: 'Typical values.',
  },
  {
    id: 'fiberglass-fw',
    name: 'Fibreglass, filament wound (G12-type)',
    category: 'composite',
    E: 15 * GPa,
    nu: 0.3,
    density: 1850,
    yieldStrength: 170 * MPa,
    ultimateStrength: 240 * MPa,
    bearingStrength: 280 * MPa,
    anisotropic: true,
    notes: 'Highly layup-dependent. Axial modulus and compressive strength must be verified.',
  },
  {
    id: 'carbon-fw',
    name: 'Carbon fibre, filament wound / roll wrapped',
    category: 'composite',
    E: 55 * GPa,
    nu: 0.3,
    density: 1550,
    yieldStrength: 350 * MPa,
    ultimateStrength: 500 * MPa,
    bearingStrength: 400 * MPa,
    anisotropic: true,
    notes: 'Highly layup-dependent. Axial modulus and compressive strength must be verified.',
  },
  {
    id: 'blue-tube',
    name: 'Vulcanised fibre (Blue Tube type)',
    category: 'paper',
    E: 6 * GPa,
    nu: 0.3,
    density: 1300,
    yieldStrength: 45 * MPa,
    ultimateStrength: 70 * MPa,
    bearingStrength: 120 * MPa,
    anisotropic: true,
    notes: 'Approximate. Verify with supplier data or a coupon test.',
  },
  {
    id: 'phenolic',
    name: 'Phenolic (kraft paper)',
    category: 'paper',
    E: 7 * GPa,
    nu: 0.3,
    density: 1150,
    yieldStrength: 40 * MPa,
    ultimateStrength: 60 * MPa,
    bearingStrength: 100 * MPa,
    anisotropic: true,
    notes: 'Brittle. Approximate values.',
  },
  {
    id: 'kraft',
    name: 'Spiral-wound kraft paper',
    category: 'paper',
    E: 3.5 * GPa,
    nu: 0.3,
    density: 700,
    yieldStrength: 15 * MPa,
    ultimateStrength: 25 * MPa,
    bearingStrength: 30 * MPa,
    anisotropic: true,
    notes: 'Low-power model rocket tube. Approximate values.',
  },
  {
    id: 'pvc',
    name: 'PVC, rigid (Sch. 40 pipe)',
    category: 'polymer',
    E: 2.9 * GPa,
    nu: 0.38,
    density: 1400,
    yieldStrength: 45 * MPa,
    ultimateStrength: 52 * MPa,
    bearingStrength: 80 * MPa,
    notes: 'Strength drops quickly with temperature.',
  },
  {
    id: 'pla',
    name: 'PLA, 3D printed (high infill)',
    category: 'polymer',
    E: 3.0 * GPa,
    nu: 0.35,
    density: 1240,
    yieldStrength: 35 * MPa,
    ultimateStrength: 45 * MPa,
    bearingStrength: 50 * MPa,
    anisotropic: true,
    notes: 'Print orientation and infill dominate. Approximate values.',
  },
  {
    id: 'g10',
    name: 'G10 / FR4 sheet',
    category: 'composite',
    E: 18.6 * GPa,
    nu: 0.12,
    G: 3.0 * GPa,
    density: 1850,
    yieldStrength: 240 * MPa,
    ultimateStrength: 310 * MPa,
    bearingStrength: 340 * MPa,
    notes: 'Typical fin material. Shear modulus (3 GPa) is a conservative laminate value: use supplier data for flutter.',
  },
  {
    id: 'birch-ply',
    name: 'Birch aircraft plywood',
    category: 'wood',
    E: 9 * GPa,
    nu: 0.3,
    G: 0.6 * GPa,
    density: 680,
    yieldStrength: 30 * MPa,
    ultimateStrength: 40 * MPa,
    bearingStrength: 40 * MPa,
    anisotropic: true,
    notes: 'Fins and bulkheads.',
  },
  {
    id: 'balsa',
    name: 'Balsa',
    category: 'wood',
    E: 3 * GPa,
    nu: 0.3,
    G: 0.15 * GPa,
    density: 160,
    yieldStrength: 8 * MPa,
    ultimateStrength: 12 * MPa,
    bearingStrength: 8 * MPa,
    anisotropic: true,
    notes: 'Fins.',
  },
];

const BY_ID = new Map(MATERIALS.map((m) => [m.id, m]));

/** In-plane shear modulus for fin flutter, Pa. */
export function shearModulus(m: Material): number {
  return m.G ?? m.E / (2 * (1 + m.nu));
}

export function getMaterial(id: string, custom: Material[] = []): Material {
  const c = custom.find((m) => m.id === id);
  if (c) return c;
  return BY_ID.get(id) ?? MATERIALS[0];
}

export function allMaterials(custom: Material[] = []): Material[] {
  return [...MATERIALS, ...custom];
}

/** Nakka's recommended minimum factor of safety: 2 for metals, 3 for non-metals (RD_body). */
export function nakkaFactorOfSafety(m: Material): number {
  return m.category === 'metal' ? 2.0 : 3.0;
}
