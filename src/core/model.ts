/**
 * Rocket data model. All lengths in metres, masses in kg, strengths in Pa.
 *
 * Stack components (nose cone, body tubes) are ordered nose to tail in
 * `rocket.components`. Attached components (couplers, fin sets, mass
 * components) reference a stack component through `parentId` and are placed
 * with an `AxialPosition`, mirroring OpenRocket's axial-offset methods so a
 * future .ork importer can map positions one-to-one.
 */

import type { Material } from './materials';

export type NoseShape = 'conical' | 'ogive' | 'elliptical' | 'parabolic' | 'powerseries' | 'haack';

export type PositionRef = 'top' | 'middle' | 'bottom';

export interface AxialPosition {
  /** Which point of the parent the offset is measured from (and the matching point of this component). */
  ref: PositionRef;
  /** Offset in metres, positive aft. */
  offset: number;
}

interface ComponentBase {
  id: string;
  name: string;
}

export interface NoseCone extends ComponentBase {
  type: 'nosecone';
  /** The joint at this part's aft end is bonded: this part and the next are one piece. */
  bondedAft?: boolean;
  shape: NoseShape;
  /** Shape parameter: parabolic K' (0–1), power-series n (0–1), Haack C (0 = Von Kármán, 1/3 = LV-Haack). */
  shapeParam: number;
  length: number;
  /** null = match the first body tube's outer diameter. */
  baseDiameter: number | null;
  wallThickness: number;
  materialId: string;
  shoulderLength: number;
  shoulderThickness: number;
  massOverride: number | null;
}

export interface BodyTube extends ComponentBase {
  type: 'bodytube';
  /** The joint at this part's aft end is bonded: this part and the next are one piece. */
  bondedAft?: boolean;
  length: number;
  outerDiameter: number;
  wallThickness: number;
  materialId: string;
  massOverride: number | null;
}

/**
 * Diameter change between stack parts (shoulder or boattail). The profile
 * follows OpenRocket: r(x) = r_small + shape(x) · (r_large − r_small), with the
 * shape's pointed end at the smaller diameter.
 */
export interface Transition extends ComponentBase {
  type: 'transition';
  /** The joint at this part's aft end is bonded: this part and the next are one piece. */
  bondedAft?: boolean;
  shape: NoseShape;
  shapeParam: number;
  length: number;
  /** null = match the stack part ahead. */
  foreDiameter: number | null;
  /** null = match the stack part behind. */
  aftDiameter: number | null;
  wallThickness: number;
  /** Shoulders slide into the neighbouring tubes; OD = that tube's ID. 0 = none. */
  foreShoulderLength: number;
  aftShoulderLength: number;
  shoulderThickness: number;
  materialId: string;
  massOverride: number | null;
}

export interface Coupler extends ComponentBase {
  type: 'coupler';
  parentId: string;
  position: AxialPosition;
  length: number;
  /** null = match the parent tube's inner diameter. */
  outerDiameter: number | null;
  wallThickness: number;
  materialId: string;
  massOverride: number | null;
}

export interface FinSet extends ComponentBase {
  type: 'finset';
  parentId: string;
  position: AxialPosition;
  count: number;
  rootChord: number;
  tipChord: number;
  /** Fin semi-span (height from body surface to tip). */
  span: number;
  /** Axial distance from root leading edge to tip leading edge. */
  sweep: number;
  thickness: number;
  materialId: string;
  massOverride: number | null;
}

export type MassKind = 'generic' | 'motor' | 'avionics' | 'recovery' | 'payload' | 'ballast';

export interface MassComponent extends ComponentBase {
  type: 'mass';
  parentId: string;
  position: AxialPosition;
  /** Axial length over which the mass is spread (0 = point mass). */
  length: number;
  /** Drawing diameter; null = 80 % of the parent's inner diameter. */
  diameter: number | null;
  /** Mass, kg. For motors this is the loaded (total) mass. */
  mass: number;
  kind: MassKind;
  /** Motors only: propellant mass, kg. Burnout mass = mass − propellantMass. */
  propellantMass: number;
}

export type StackComponent = NoseCone | BodyTube | Transition;
export type AttachedComponent = Coupler | FinSet | MassComponent;
export type RocketComponent = StackComponent | AttachedComponent;
export type ComponentType = RocketComponent['type'];

export interface Rocket {
  name: string;
  components: RocketComponent[];
  customMaterials: Material[];
}

export function isStack(c: RocketComponent): c is StackComponent {
  return c.type === 'nosecone' || c.type === 'bodytube' || c.type === 'transition';
}

export function isAttached(c: RocketComponent): c is AttachedComponent {
  return !isStack(c);
}

export function stackOf(rocket: Rocket): StackComponent[] {
  return rocket.components.filter(isStack);
}

export function childrenOf(rocket: Rocket, parentId: string): AttachedComponent[] {
  return rocket.components.filter((c): c is AttachedComponent => isAttached(c) && c.parentId === parentId);
}

export function findComponent(rocket: Rocket, id: string | null | undefined): RocketComponent | undefined {
  if (!id) return undefined;
  return rocket.components.find((c) => c.id === id);
}

export function newId(): string {
  return Math.random().toString(36).slice(2, 10);
}

export const COMPONENT_LABEL: Record<ComponentType, string> = {
  nosecone: 'Nose cone',
  bodytube: 'Body tube',
  transition: 'Transition',
  coupler: 'Coupler',
  finset: 'Fin set',
  mass: 'Mass component',
};

export const MASS_KIND_LABEL: Record<MassKind, string> = {
  generic: 'Generic mass',
  motor: 'Motor',
  avionics: 'Avionics',
  recovery: 'Recovery (parachute, shock cord)',
  payload: 'Payload',
  ballast: 'Ballast',
};

export const NOSE_SHAPE_LABEL: Record<NoseShape, string> = {
  conical: 'Conical',
  ogive: 'Tangent ogive',
  elliptical: 'Elliptical',
  parabolic: 'Parabolic series',
  powerseries: 'Power series',
  haack: 'Haack series',
};

/** Default shape parameter for each nose shape. */
export const NOSE_SHAPE_PARAM: Record<NoseShape, { default: number; min: number; max: number; label: string } | null> = {
  conical: null,
  ogive: null,
  elliptical: null,
  parabolic: { default: 1, min: 0, max: 1, label: "Shape parameter K′" },
  powerseries: { default: 0.5, min: 0.1, max: 1, label: 'Exponent n' },
  haack: { default: 0, min: 0, max: 0.3333, label: 'Haack C (0 = Von Kármán)' },
};

// ---------------------------------------------------------------------------
// Factories
// ---------------------------------------------------------------------------

function lastTube(rocket: Rocket): BodyTube | undefined {
  const tubes = rocket.components.filter((c): c is BodyTube => c.type === 'bodytube');
  return tubes[tubes.length - 1];
}

function typicalDiameter(rocket: Rocket): number {
  return lastTube(rocket)?.outerDiameter ?? 0.1016;
}

function typicalMaterial(rocket: Rocket): string {
  return lastTube(rocket)?.materialId ?? 'fiberglass-fw';
}

export function createNoseCone(rocket: Rocket): NoseCone {
  const d = typicalDiameter(rocket);
  return {
    id: newId(),
    type: 'nosecone',
    name: 'Nose cone',
    shape: 'ogive',
    shapeParam: 0,
    length: Math.round(d * 4 * 1000) / 1000,
    baseDiameter: null,
    wallThickness: 0.002,
    materialId: typicalMaterial(rocket),
    shoulderLength: Math.round(d * 1000) / 1000,
    shoulderThickness: 0.002,
    massOverride: null,
  };
}

export function createBodyTube(rocket: Rocket): BodyTube {
  const prev = lastTube(rocket);
  const n = rocket.components.filter((c) => c.type === 'bodytube').length + 1;
  return {
    id: newId(),
    type: 'bodytube',
    name: `Body tube ${n}`,
    length: 0.6,
    outerDiameter: prev?.outerDiameter ?? 0.1016,
    wallThickness: prev?.wallThickness ?? 0.0016,
    materialId: prev?.materialId ?? 'fiberglass-fw',
    massOverride: null,
  };
}

export function createTransition(rocket: Rocket): Transition {
  const prev = lastTube(rocket);
  const d = prev?.outerDiameter ?? 0.1016;
  return {
    id: newId(),
    type: 'transition',
    name: 'Transition',
    shape: 'conical',
    shapeParam: 0,
    length: Math.round(d * 1000) / 1000,
    foreDiameter: null,
    aftDiameter: Math.round(d * 0.8 * 1000) / 1000,
    wallThickness: prev?.wallThickness ?? 0.0016,
    foreShoulderLength: Math.round(d * 0.5 * 1000) / 1000,
    aftShoulderLength: Math.round(d * 0.4 * 1000) / 1000,
    shoulderThickness: prev?.wallThickness ?? 0.0016,
    materialId: prev?.materialId ?? 'fiberglass-fw',
    massOverride: null,
  };
}

export function createCoupler(rocket: Rocket, parentId: string): Coupler {
  const parent = findComponent(rocket, parentId);
  const d = parent && parent.type === 'bodytube' ? parent.outerDiameter : typicalDiameter(rocket);
  const len = Math.round(d * 2 * 1000) / 1000;
  return {
    id: newId(),
    type: 'coupler',
    name: 'Coupler',
    parentId,
    position: { ref: 'bottom', offset: len / 2 },
    length: len,
    outerDiameter: null,
    wallThickness: parent && parent.type === 'bodytube' ? parent.wallThickness : 0.0016,
    materialId: parent && parent.type === 'bodytube' ? parent.materialId : typicalMaterial(rocket),
    massOverride: null,
  };
}

export function createFinSet(rocket: Rocket, parentId: string): FinSet {
  const d = typicalDiameter(rocket);
  const r = (v: number) => Math.round(v * 1000) / 1000;
  return {
    id: newId(),
    type: 'finset',
    name: 'Fin set',
    parentId,
    position: { ref: 'bottom', offset: 0 },
    count: 3,
    rootChord: r(d * 2),
    tipChord: r(d * 0.8),
    span: r(d * 1.1),
    sweep: r(d * 1.0),
    thickness: 0.0032,
    materialId: 'g10',
    massOverride: null,
  };
}

export function createMassComponent(_rocket: Rocket, parentId: string, kind: MassKind = 'generic'): MassComponent {
  const base: MassComponent = {
    id: newId(),
    type: 'mass',
    name: MASS_KIND_LABEL[kind].split(' (')[0],
    parentId,
    position: { ref: 'middle', offset: 0 },
    length: 0.1,
    diameter: null,
    mass: 0.25,
    kind,
    propellantMass: 0,
  };
  if (kind === 'motor') {
    return { ...base, name: 'Motor', position: { ref: 'bottom', offset: 0 }, length: 0.4, mass: 1.5, propellantMass: 0.8, diameter: 0.054 };
  }
  return base;
}

export function createComponent(rocket: Rocket, type: ComponentType, parentId?: string): RocketComponent {
  switch (type) {
    case 'nosecone':
      return createNoseCone(rocket);
    case 'bodytube':
      return createBodyTube(rocket);
    case 'transition':
      return createTransition(rocket);
    case 'coupler':
      return createCoupler(rocket, parentId ?? '');
    case 'finset':
      return createFinSet(rocket, parentId ?? '');
    case 'mass':
      return createMassComponent(rocket, parentId ?? '');
  }
}

export function emptyRocket(): Rocket {
  const rocket: Rocket = { name: 'New rocket', components: [], customMaterials: [] };
  const tube = createBodyTube(rocket);
  tube.name = 'Body tube';
  tube.length = 1.0;
  rocket.components.push(tube);
  const nose = createNoseCone(rocket);
  rocket.components.unshift(nose);
  rocket.components.push(createFinSet(rocket, tube.id));
  return rocket;
}
