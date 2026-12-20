/**
 * Example rockets. Each template returns a fresh rocket with new ids.
 */

import type { FlightInput } from './flight';
import type { BodyTube, Coupler, FinSet, MassComponent, NoseCone, Rocket, Transition } from './model';
import { newId } from './model';

export interface Template {
  id: string;
  name: string;
  description: string;
  build: () => Rocket;
  /** Design condition that suits the example; applied with it. */
  flight: Pick<FlightInput, 'velocity' | 'altitude' | 'accelG' | 'motorState'> & { alphaDeg?: number; gust?: number };
}

/** Default design angle of attack for the examples, deg (matches DEFAULT_FLIGHT). */
export const TEMPLATE_ALPHA_DEG = 15;

const DEG = Math.PI / 180;

/** Template design condition -> flight input patch (velocity source). */
export function templateFlight(t: Template, current: FlightInput): FlightInput {
  const f = t.flight;
  return {
    ...current,
    source: 'velocity',
    velocity: f.velocity,
    altitude: f.altitude,
    accelG: f.accelG,
    motorState: f.motorState,
    aoa:
      f.gust !== undefined
        ? { ...current.aoa, mode: 'gust', gust: f.gust, maxAlpha: 15 * DEG }
        : { ...current.aoa, mode: 'fixed', alpha: (f.alphaDeg ?? TEMPLATE_ALPHA_DEG) * DEG },
  };
}

type Ref = 'top' | 'middle' | 'bottom';
const mass = (parentId: string, name: string, kind: MassComponent['kind'], m: number, length: number, ref: Ref, offset: number, extra: Partial<MassComponent> = {}): MassComponent => ({
  id: newId(), type: 'mass', name, parentId, position: { ref, offset }, length, diameter: null, mass: m, kind, propellantMass: 0, ...extra,
});
const tube = (name: string, length: number, od: number, t: number, materialId: string): BodyTube => ({
  id: newId(), type: 'bodytube', name, length, outerDiameter: od, wallThickness: t, materialId, massOverride: null,
});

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

/** Large three-section 6 in fibreglass rocket on a 98 mm M motor. */
function fibreglass6in(): Rocket {
  const OD = 0.1572;
  const t = 0.0021;
  const nose: NoseCone = {
    id: newId(), type: 'nosecone', name: 'Nose cone', shape: 'ogive', shapeParam: 0, length: 0.79, baseDiameter: null,
    wallThickness: 0.0025, materialId: 'fiberglass-fw', shoulderLength: 0.16, shoulderThickness: 0.0025, massOverride: null,
  };
  const payload = tube('Payload and main bay', 1.2, OD, t, 'fiberglass-fw');
  const drogue = tube('Drogue bay', 0.75, OD, t, 'fiberglass-fw');
  const booster = tube('Booster', 1.4, OD, t, 'fiberglass-fw');
  const avbay: Coupler = {
    id: newId(), type: 'coupler', name: 'Avionics bay coupler', parentId: payload.id, position: { ref: 'bottom', offset: 0.17 }, length: 0.34,
    outerDiameter: null, wallThickness: 0.0025, materialId: 'fiberglass-fw', massOverride: null,
  };
  const boosterCoupler: Coupler = {
    id: newId(), type: 'coupler', name: 'Booster coupler', parentId: drogue.id, position: { ref: 'bottom', offset: 0.16 }, length: 0.32,
    outerDiameter: null, wallThickness: 0.0025, materialId: 'fiberglass-fw', massOverride: null,
  };
  const fins: FinSet = {
    id: newId(), type: 'finset', name: 'Fins', parentId: booster.id, position: { ref: 'bottom', offset: -0.02 }, count: 3, rootChord: 0.33, tipChord: 0.1,
    span: 0.16, sweep: 0.2, thickness: 0.0048, materialId: 'g10', massOverride: null,
  };
  return {
    name: '6 in fibreglass L3',
    customMaterials: [],
    components: [
      nose,
      payload,
      drogue,
      booster,
      avbay,
      boosterCoupler,
      fins,
      mass(nose.id, 'GPS tracker', 'avionics', 0.25, 0.12, 'bottom', -0.05),
      mass(payload.id, 'Payload', 'payload', 2.0, 0.3, 'top', 0.05),
      mass(payload.id, 'Main parachute and harness', 'recovery', 1.6, 0.35, 'middle', 0.1),
      mass(payload.id, 'Flight computers and batteries', 'avionics', 1.3, 0.3, 'bottom', 0.15),
      mass(drogue.id, 'Drogue and shock cord', 'recovery', 0.6, 0.25, 'middle', 0),
      mass(booster.id, 'Motor mount and centring rings', 'generic', 1.4, 1.1, 'bottom', 0),
      mass(booster.id, 'Motor (98 mm M)', 'motor', 9.6, 1.05, 'bottom', 0.03, { propellantMass: 5.6, diameter: 0.098 }),
    ],
  };
}

/** Large 8 in liquid bipropellant rocket: aluminium tank section, fibreglass recovery bays. */
function liquid8in(): Rocket {
  const OD = 0.2032;
  const nose: NoseCone = {
    id: newId(), type: 'nosecone', name: 'Nose cone', shape: 'haack', shapeParam: 0, length: 1.0, baseDiameter: null,
    wallThickness: 0.003, materialId: 'fiberglass-fw', shoulderLength: 0.2, shoulderThickness: 0.003, massOverride: null,
  };
  const recovery = tube('Recovery bay', 1.3, OD, 0.0025, 'fiberglass-fw');
  const tanks = tube('Tank section', 2.4, OD, 0.0032, 'al-6061-t6');
  const engineBay = tube('Engine bay', 0.8, OD, 0.0032, 'al-6061-t6');
  const boattail: Transition = {
    id: newId(), type: 'transition', name: 'Boattail', shape: 'conical', shapeParam: 0, length: 0.2, foreDiameter: null, aftDiameter: 0.17,
    wallThickness: 0.0032, foreShoulderLength: 0.2, aftShoulderLength: 0, shoulderThickness: 0.005, materialId: 'al-6061-t6', massOverride: null,
  };
  const c1: Coupler = {
    id: newId(), type: 'coupler', name: 'Avionics bay coupler', parentId: recovery.id, position: { ref: 'bottom', offset: 0.2 }, length: 0.4,
    outerDiameter: null, wallThickness: 0.004, materialId: 'al-6061-t6', massOverride: null,
  };
  const c2: Coupler = {
    id: newId(), type: 'coupler', name: 'Tank-to-engine coupler', parentId: tanks.id, position: { ref: 'bottom', offset: 0.2 }, length: 0.4,
    outerDiameter: null, wallThickness: 0.004, materialId: 'al-6061-t6', massOverride: null,
  };
  const fins: FinSet = {
    id: newId(), type: 'finset', name: 'Fins', parentId: engineBay.id, position: { ref: 'bottom', offset: 0 }, count: 4, rootChord: 0.45, tipChord: 0.15,
    span: 0.2, sweep: 0.3, thickness: 0.0064, materialId: 'al-6061-t6', massOverride: null,
  };
  return {
    name: '8 in liquid bipropellant',
    customMaterials: [],
    components: [
      nose,
      recovery,
      tanks,
      engineBay,
      boattail,
      c1,
      c2,
      fins,
      mass(recovery.id, 'Main parachute', 'recovery', 3.5, 0.45, 'top', 0.1),
      mass(recovery.id, 'Drogue and shock cords', 'recovery', 1.2, 0.3, 'bottom', -0.25),
      mass(recovery.id, 'Avionics bay', 'avionics', 3.0, 0.35, 'bottom', 0.15),
      mass(tanks.id, 'Pressurant tank (COPV)', 'generic', 6.0, 0.6, 'top', 0.25),
      mass(tanks.id, 'Tank walls, bulkheads, plumbing', 'generic', 14.0, 1.7, 'bottom', 0),
      mass(engineBay.id, 'Valves and feed system', 'generic', 5.0, 0.3, 'top', 0.05),
      // Propellant (LOX / ethanol) is carried by the motor entry so it burns off; thrust acts at the engine.
      mass(tanks.id, 'Engine and propellant (LOX / ethanol)', 'motor', 42.0, 2.0, 'bottom', 0.75, { propellantMass: 34.0, diameter: 0.19 }),
    ],
  };
}

/** Mass-optimised 54 mm minimum-diameter carbon rocket for a supersonic K flight. */
function minDiameter54(): Rocket {
  const OD = 0.0572;
  const nose: NoseCone = {
    id: newId(), type: 'nosecone', name: 'Nose cone', shape: 'conical', shapeParam: 0, length: 0.29, baseDiameter: null,
    wallThickness: 0.001, materialId: 'carbon-fw', shoulderLength: 0.06, shoulderThickness: 0.001, massOverride: null,
  };
  const avbay = tube('Avionics and recovery', 0.36, OD, 0.0008, 'carbon-fw');
  const motorTube = tube('Motor section', 0.56, OD, 0.0008, 'carbon-fw');
  const coupler: Coupler = {
    id: newId(), type: 'coupler', name: 'Coupler', parentId: avbay.id, position: { ref: 'bottom', offset: 0.06 }, length: 0.12,
    outerDiameter: null, wallThickness: 0.0012, materialId: 'carbon-fw', massOverride: null,
  };
  const fins: FinSet = {
    id: newId(), type: 'finset', name: 'Swept fins', parentId: motorTube.id, position: { ref: 'bottom', offset: 0 }, count: 3, rootChord: 0.17, tipChord: 0.035,
    span: 0.068, sweep: 0.13, thickness: 0.0024, materialId: 'carbon-fw', massOverride: null,
  };
  return {
    name: '54 mm min-diameter carbon (Mach 2)',
    customMaterials: [],
    components: [
      nose,
      avbay,
      motorTube,
      coupler,
      fins,
      mass(nose.id, 'Tracker', 'avionics', 0.04, 0.06, 'bottom', -0.02),
      mass(avbay.id, 'Parachute and Kevlar cord', 'recovery', 0.12, 0.14, 'top', 0.02),
      mass(avbay.id, 'Flight computer sled', 'avionics', 0.1, 0.12, 'bottom', 0.04),
      mass(motorTube.id, 'Motor (54 mm K, case is the airframe)', 'motor', 1.55, 0.5, 'bottom', 0.01, { propellantMass: 0.95, diameter: 0.054 }),
    ],
  };
}

/** Mass-optimised 98 mm minimum-diameter carbon rocket for a high-altitude N flight. */
function minDiameter98(): Rocket {
  const OD = 0.1024;
  const nose: NoseCone = {
    id: newId(), type: 'nosecone', name: 'Nose cone', shape: 'conical', shapeParam: 0, length: 0.51, baseDiameter: null,
    wallThickness: 0.0015, materialId: 'carbon-fw', shoulderLength: 0.1, shoulderThickness: 0.0025, massOverride: null,
  };
  const forward = tube('Recovery and avionics', 0.7, OD, 0.0018, 'carbon-fw');
  const motorTube = tube('Motor section', 1.3, OD, 0.0018, 'carbon-fw');
  const coupler: Coupler = {
    id: newId(), type: 'coupler', name: 'Coupler', parentId: forward.id, position: { ref: 'bottom', offset: 0.1 }, length: 0.2,
    outerDiameter: null, wallThickness: 0.003, materialId: 'carbon-fw', massOverride: null,
  };
  const fins: FinSet = {
    id: newId(), type: 'finset', name: 'Swept fins', parentId: motorTube.id, position: { ref: 'bottom', offset: 0 }, count: 4, rootChord: 0.28, tipChord: 0.05,
    span: 0.085, sweep: 0.23, thickness: 0.0032, materialId: 'carbon-fw', massOverride: null,
  };
  return {
    name: '98 mm min-diameter carbon (Mach 2.5)',
    customMaterials: [],
    components: [
      nose,
      forward,
      motorTube,
      coupler,
      fins,
      mass(nose.id, 'Tip insert and tracker', 'avionics', 0.35, 0.1, 'bottom', -0.25),
      mass(forward.id, 'Main and drogue, Kevlar harness', 'recovery', 0.9, 0.3, 'top', 0.05),
      mass(forward.id, 'Avionics sled and batteries', 'avionics', 0.6, 0.2, 'bottom', 0.08),
      mass(motorTube.id, 'Motor (98 mm N, case is the airframe)', 'motor', 16.5, 1.25, 'bottom', 0.02, { propellantMass: 10.4, diameter: 0.098 }),
    ],
  };
}

// Mach 3+ fin planform, m. The tip trailing edge overhangs the root trailing edge by FIN_OVERHANG.
const FIN_ROOT = 0.22;
const FIN_TIP = 0.05;
const FIN_SPAN = 0.095;
const FIN_OVERHANG = 0.04;

/** Mach 3+ 75 mm minimum-diameter carbon rocket: fins swept back with the tip overhanging the tail. */
function minDiameter75Mach3(): Rocket {
  const OD = 0.0795;
  const nose: NoseCone = {
    id: newId(), type: 'nosecone', name: 'Nose cone', shape: 'conical', shapeParam: 0, length: 0.48, baseDiameter: null,
    wallThickness: 0.0015, materialId: 'carbon-fw', shoulderLength: 0.08, shoulderThickness: 0.0038, massOverride: null,
  };
  const forward = tube('Recovery and avionics', 0.5, OD, 0.003, 'carbon-fw');
  const motorTube = tube('Motor section', 1.06, OD, 0.003, 'carbon-fw');
  const coupler: Coupler = {
    id: newId(), type: 'coupler', name: 'Coupler', parentId: forward.id, position: { ref: 'bottom', offset: 0.08 }, length: 0.16,
    outerDiameter: null, wallThickness: 0.004, materialId: 'carbon-fw', massOverride: null,
  };
  // Tip trailing edge sits (sweep + tip) − root = FIN_OVERHANG aft of the root trailing edge, past the tail.
  const fins: FinSet = {
    id: newId(), type: 'finset', name: 'Swept fins', parentId: motorTube.id, position: { ref: 'bottom', offset: 0 }, count: 3, rootChord: FIN_ROOT, tipChord: FIN_TIP,
    span: FIN_SPAN, sweep: FIN_ROOT - FIN_TIP + FIN_OVERHANG, thickness: 0.0032, materialId: 'carbon-fw', massOverride: null,
  };
  return {
    name: '75 mm min-diameter carbon (Mach 3+)',
    customMaterials: [],
    components: [
      nose,
      forward,
      motorTube,
      coupler,
      fins,
      mass(nose.id, 'Tip insert and tracker', 'avionics', 0.25, 0.08, 'bottom', -0.22),
      mass(forward.id, 'Parachute and Kevlar harness', 'recovery', 0.45, 0.2, 'top', 0.04),
      mass(forward.id, 'Avionics sled and batteries', 'avionics', 0.35, 0.15, 'bottom', 0.06),
      mass(motorTube.id, 'Motor (75 mm M, case is the airframe)', 'motor', 9.2, 1.02, 'bottom', 0.02, { propellantMass: 6.0, diameter: 0.075 }),
    ],
  };
}

export const TEMPLATES: Template[] = [
  {
    id: 'fg4', name: '4 in fibreglass dual-deploy', description: 'Two-section high-power rocket with an avionics-bay coupler and a 75 mm motor.', build: fibreglass4in,
    flight: { velocity: 260, altitude: 600, accelG: 12, motorState: 'burnout' },
  },
  {
    id: 'al3', name: '3 in aluminium (Nakka-style)', description: 'Thin-walled 6061-T6 airframe with a screwed ring coupler, like Nakka\u2019s Xi rocket.', build: aluminium3in,
    flight: { velocity: 250, altitude: 500, accelG: 15, motorState: 'burnout' },
  },
  {
    id: 'sport54', name: '54 mm sport rocket', description: 'Single-tube rocket with vulcanised-fibre body and plywood fins.', build: simple54,
    flight: { velocity: 150, altitude: 300, accelG: 10, motorState: 'burnout' },
  },
  {
    id: 'fg6', name: '6 in fibreglass L3', description: 'Large three-section rocket with two couplers and a 98 mm M motor.', build: fibreglass6in,
    flight: { velocity: 300, altitude: 900, accelG: 10, motorState: 'burnout' },
  },
  {
    id: 'liq8', name: '8 in liquid bipropellant', description: 'Large liquid rocket: aluminium tank section and engine bay, fibreglass recovery bay, boattail.', build: liquid8in,
    flight: { velocity: 290, altitude: 1500, accelG: 5, motorState: 'burnout' },
  },
  {
    id: 'md54', name: '54 mm min-diameter carbon (Mach 2)', description: 'Mass-optimised: carbon tube, conical nose, swept clipped-delta fins, motor case as airframe.', build: minDiameter54,
    flight: { velocity: 680, altitude: 1200, accelG: 30, motorState: 'burnout' },
  },
  {
    id: 'md98', name: '98 mm min-diameter carbon (Mach 2.5)', description: 'Mass-optimised high-altitude rocket: carbon airframe, conical nose, four swept fins.', build: minDiameter98,
    flight: { velocity: 820, altitude: 2500, accelG: 22, motorState: 'burnout' },
  },
  {
    id: 'md75m3', name: '75 mm min-diameter carbon (Mach 3+)', description: 'Mach 3+ minimum-diameter carbon rocket: conical nose, swept fins with the tip overhanging the tail.', build: minDiameter75Mach3,
    flight: { velocity: 1050, altitude: 4000, accelG: 25, motorState: 'burnout' },
  },
];

export function defaultRocket(): Rocket {
  return fibreglass4in();
}
