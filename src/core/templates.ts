/**
 * Example rockets. Each template returns a fresh rocket with new ids.
 */

import type { BodyTube, Coupler, FinSet, MassComponent, NoseCone, Rocket } from './model';
import { newId } from './model';

export interface Template {
  id: string;
  name: string;
  description: string;
  build: () => Rocket;
}

function fibreglass4in(): Rocket {
  const OD = 0.1021;
  const t = 0.0016;
  const nose: NoseCone = {
    id: newId(), type: 'nosecone', name: 'Nose cone', shape: 'haack', shapeParam: 0, length: 0.41, baseDiameter: null,
    wallThickness: 0.002, materialId: 'fiberglass-fw', shoulderLength: 0.1, shoulderThickness: 0.002, massOverride: null,
  };
  const upper: BodyTube = { id: newId(), type: 'bodytube', name: 'Payload tube', length: 0.6, outerDiameter: OD, wallThickness: t, materialId: 'fiberglass-fw', massOverride: null };
  const lower: BodyTube = { id: newId(), type: 'bodytube', name: 'Booster tube', length: 1.0, outerDiameter: OD, wallThickness: t, materialId: 'fiberglass-fw', massOverride: null };
  const coupler: Coupler = {
    id: newId(), type: 'coupler', name: 'Avionics bay coupler', parentId: upper.id, position: { ref: 'bottom', offset: 0.15 }, length: 0.3,
    outerDiameter: null, wallThickness: 0.0019, materialId: 'fiberglass-fw', massOverride: null,
  };
  const fins: FinSet = {
    id: newId(), type: 'finset', name: 'Fins', parentId: lower.id, position: { ref: 'bottom', offset: 0 }, count: 3, rootChord: 0.2, tipChord: 0.08,
    span: 0.11, sweep: 0.1, thickness: 0.0032, materialId: 'g10', massOverride: null,
  };
  const m = (parentId: string, name: string, kind: MassComponent['kind'], mass: number, length: number, ref: 'top' | 'middle' | 'bottom', offset: number, extra: Partial<MassComponent> = {}): MassComponent => ({
    id: newId(), type: 'mass', name, parentId, position: { ref, offset }, length, diameter: null, mass, kind, propellantMass: 0, ...extra,
  });
  return {
    name: '4 in fibreglass dual-deploy',
    customMaterials: [],
    components: [
      nose,
      upper,
      lower,
      coupler,
      fins,
      m(upper.id, 'Main parachute', 'recovery', 0.6, 0.2, 'top', 0.05),
      m(upper.id, 'Avionics', 'avionics', 0.45, 0.2, 'bottom', 0.1),
      m(lower.id, 'Drogue and shock cord', 'recovery', 0.25, 0.12, 'top', 0.05),
      m(lower.id, 'Motor mount', 'generic', 0.35, 0.55, 'bottom', 0),
      m(lower.id, 'Motor (75 mm K)', 'motor', 3.2, 0.49, 'bottom', 0.02, { propellantMass: 1.9, diameter: 0.075 }),
    ],
  };
}

function aluminium3in(): Rocket {
  const OD = 0.0762;
  const t = 0.0009;
  const nose: NoseCone = {
    id: newId(), type: 'nosecone', name: 'Nose cone', shape: 'ogive', shapeParam: 0, length: 0.32, baseDiameter: null,
    wallThickness: 0.0015, materialId: 'al-6061-t6', shoulderLength: 0.08, shoulderThickness: 0.0015, massOverride: null,
  };
  const body: BodyTube = { id: newId(), type: 'bodytube', name: 'Body tube', length: 0.9, outerDiameter: OD, wallThickness: t, materialId: 'al-6061-t6', massOverride: null };
  const motorCase: BodyTube = { id: newId(), type: 'bodytube', name: 'Motor section', length: 0.75, outerDiameter: OD, wallThickness: 0.0016, materialId: 'al-6061-t6', massOverride: null };
  const coupler: Coupler = {
    id: newId(), type: 'coupler', name: 'Coupler', parentId: body.id, position: { ref: 'bottom', offset: 0.08 }, length: 0.16,
    outerDiameter: null, wallThickness: 0.003, materialId: 'al-6061-t6', massOverride: null,
  };
  const fins: FinSet = {
    id: newId(), type: 'finset', name: 'Fins', parentId: motorCase.id, position: { ref: 'bottom', offset: 0 }, count: 4, rootChord: 0.16, tipChord: 0.06,
    span: 0.075, sweep: 0.09, thickness: 0.0025, materialId: 'al-6061-t6', massOverride: null,
  };
  return {
    name: '3 in aluminium (Nakka-style)',
    customMaterials: [],
    components: [
      nose,
      body,
      motorCase,
      coupler,
      fins,
      { id: newId(), type: 'mass', name: 'Recovery system', parentId: body.id, position: { ref: 'top', offset: 0.05 }, length: 0.25, diameter: null, mass: 0.5, kind: 'recovery', propellantMass: 0 },
      { id: newId(), type: 'mass', name: 'Electronics', parentId: body.id, position: { ref: 'bottom', offset: -0.1 }, length: 0.15, diameter: null, mass: 0.3, kind: 'avionics', propellantMass: 0 },
      { id: newId(), type: 'mass', name: 'Motor (KNSU)', parentId: motorCase.id, position: { ref: 'bottom', offset: 0 }, length: 0.6, diameter: 0.07, mass: 2.4, kind: 'motor', propellantMass: 1.4 },
    ],
  };
}

function simple54(): Rocket {
  const OD = 0.057;
  const nose: NoseCone = {
    id: newId(), type: 'nosecone', name: 'Nose cone', shape: 'ogive', shapeParam: 0, length: 0.25, baseDiameter: null,
    wallThickness: 0.0015, materialId: 'pla', shoulderLength: 0.05, shoulderThickness: 0.0015, massOverride: null,
  };
  const body: BodyTube = { id: newId(), type: 'bodytube', name: 'Body tube', length: 0.8, outerDiameter: OD, wallThickness: 0.0013, materialId: 'blue-tube', massOverride: null };
  return {
    name: '54 mm sport rocket',
    customMaterials: [],
    components: [
      nose,
      body,
      { id: newId(), type: 'finset', name: 'Fins', parentId: body.id, position: { ref: 'bottom', offset: 0 }, count: 3, rootChord: 0.12, tipChord: 0.05, span: 0.065, sweep: 0.06, thickness: 0.003, materialId: 'birch-ply', massOverride: null },
      { id: newId(), type: 'mass', name: 'Parachute', parentId: body.id, position: { ref: 'top', offset: 0.03 }, length: 0.12, diameter: null, mass: 0.12, kind: 'recovery', propellantMass: 0 },
      { id: newId(), type: 'mass', name: 'Motor (38 mm H)', parentId: body.id, position: { ref: 'bottom', offset: 0.01 }, length: 0.25, diameter: 0.038, mass: 0.42, kind: 'motor', propellantMass: 0.22 },
    ],
  };
}

export const TEMPLATES: Template[] = [
  { id: 'fg4', name: '4 in fibreglass dual-deploy', description: 'Two-section high-power rocket with an avionics-bay coupler and a 75 mm motor.', build: fibreglass4in },
  { id: 'al3', name: '3 in aluminium (Nakka-style)', description: 'Thin-walled 6061-T6 airframe with a screwed ring coupler, like Nakka\u2019s Xi rocket.', build: aluminium3in },
  { id: 'sport54', name: '54 mm sport rocket', description: 'Single-tube rocket with vulcanised-fibre body and plywood fins.', build: simple54 },
];

export function defaultRocket(): Rocket {
  return fibreglass4in();
}
