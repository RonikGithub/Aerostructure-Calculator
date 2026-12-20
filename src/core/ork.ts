/**
 * OpenRocket (.ork) import.
 *
 * An .ork file is a zip archive holding one XML document (older files are
 * gzipped or plain XML). The rocket is a tree: rocket > stage > nose cone /
 * body tube / transition, each with nested subcomponents. This app's model is
 * flatter: a nose-to-tail stack plus components attached to one stack part.
 *
 * Mapping (see docs/roadmap.md):
 *   nosecone, bodytube           -> NoseCone, BodyTube
 *   transition                   -> Transition (shape, both diameters, shoulders);
 *                                   a tail cone (flipped nose) becomes a Transition
 *   tubecoupler on a body tube   -> Coupler
 *   trapezoid fins               -> FinSet; elliptical and freeform fins become an
 *                                   equal-area trapezoid (approximation)
 *   parachute, streamer, shock cord, mass component, bulkhead, centering ring,
 *   inner tube, engine block, launch lug, rail button -> MassComponent
 *   motor in a motor mount       -> MassComponent kind 'motor'
 *
 * Motor masses are not stored in .ork files. They are read from saved
 * simulation data ("Motor mass" or "Propellant mass") when present, otherwise
 * estimated from the motor's size and flagged.
 *
 * Pure: bytes or text in, model out. SI units throughout (OpenRocket also
 * stores SI).
 */

import { gunzipSync, strFromU8, unzipSync } from 'fflate';
import type { FlightData } from './flight';
import { layoutRocket, noseBaseDiameter, noseRadius, transitionRadius } from './geometry';
import { componentSegments, massProperties } from './mass';
import type { Material } from './materials';
import { MATERIALS } from './materials';
import type { AxialPosition, BodyTube, Coupler, FinSet, MassComponent, MassKind, NoseCone, NoseShape, Rocket, RocketComponent, Transition } from './model';
import { newId } from './model';
import type { XmlElement } from './xml';
import { child, childText, childrenNamed, findDeep, parseXml } from './xml';

export type OrkNoteLevel = 'info' | 'approx' | 'skip';

export interface OrkNote {
  level: OrkNoteLevel;
  text: string;
}

export interface OrkSimulation {
  name: string;
  data: FlightData;
  maxAltitude: number;
  maxVelocity: number;
}

export interface OrkImport {
  rocket: Rocket;
  notes: OrkNote[];
  /** Saved simulation for the default motor configuration, if the file has flight data. */
  simulation: OrkSimulation | null;
  counts: { imported: number; approximated: number; skipped: number };
}

// ---------------------------------------------------------------------------
// File container
// ---------------------------------------------------------------------------

/** Return the XML text inside an .ork file (zip, gzip or plain XML). */
export function orkXmlFromBytes(bytes: Uint8Array): string {
  if (bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04) {
    const files = unzipSync(bytes);
    const names = Object.keys(files);
    const name = names.find((n) => /\.ork$/i.test(n)) ?? names.find((n) => /\.(xml|rkt)$/i.test(n)) ?? names.find((n) => !n.endsWith('/'));
    if (!name) throw new Error('The zip archive is empty.');
    return strFromU8(files[name]);
  }
  if (bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b) return strFromU8(gunzipSync(bytes));
  return strFromU8(bytes);
}

export function importOrkBytes(bytes: Uint8Array, fileName = 'rocket.ork'): OrkImport {
  return importOrk(orkXmlFromBytes(bytes), fileName);
}

// ---------------------------------------------------------------------------
// Small readers
// ---------------------------------------------------------------------------

function num(el: XmlElement | undefined, name: string, fallback = 0): number {
  const t = childText(el, name);
  if (t === undefined || t === '') return fallback;
  const v = Number(t);
  return Number.isFinite(v) ? v : fallback;
}

function bool(el: XmlElement | undefined, name: string): boolean {
  return childText(el, name) === 'true';
}

/** OpenRocket radius fields: "0.0125", "auto", or "auto 0.0125" (resolved value). */
function radius(el: XmlElement | undefined, name: string): { auto: boolean; value: number | null } {
  const t = childText(el, name);
  if (t === undefined) return { auto: true, value: null };
  if (t.startsWith('auto')) {
    const v = Number(t.slice(4).trim());
    return { auto: true, value: t.length > 4 && Number.isFinite(v) && v > 0 ? v : null };
  }
  const v = Number(t);
  return { auto: false, value: Number.isFinite(v) ? v : null };
}

interface OrkMaterial {
  name: string;
  density: number;
}

function material(el: XmlElement | undefined, name = 'material'): OrkMaterial | null {
  const m = child(el, name);
  if (!m) return null;
  const density = Number(m.attrs.density);
  return { name: m.text.trim(), density: Number.isFinite(density) ? density : 0 };
}

type PosMethod = 'top' | 'middle' | 'bottom' | 'absolute' | 'after';

function position(el: XmlElement): { method: PosMethod; offset: number } {
  const ao = child(el, 'axialoffset') ?? child(el, 'position');
  if (!ao) return { method: 'top', offset: 0 };
  const raw = (ao.attrs.method ?? ao.attrs.type ?? 'top').toLowerCase();
  const method: PosMethod = raw === 'middle' || raw === 'bottom' || raw === 'absolute' || raw === 'after' ? raw : 'top';
  const v = Number(ao.text.trim());
  return { method, offset: Number.isFinite(v) ? v : 0 };
}

function overrideMass(el: XmlElement): { mass: number | null; includesChildren: boolean } {
  const t = childText(el, 'overridemass');
  const v = t !== undefined ? Number(t) : NaN;
  return {
    mass: Number.isFinite(v) ? v : null,
    includesChildren: bool(el, 'overridesubcomponentsmass') || bool(el, 'overridesubcomponents'),
  };
}

const round = (v: number, d = 6) => Math.round(v * 10 ** d) / 10 ** d;

// ---------------------------------------------------------------------------
// Materials
// ---------------------------------------------------------------------------

/** Library material whose strengths stand in for an OpenRocket material, by name. */
function libraryMatch(name: string): string | null {
  const n = name.toLowerCase();
  // Order matters: "glassine" is paper, "polycarbonate" is a plastic.
  if (/cardboard|kraft|paper|glassine|quantum|lok/.test(n)) return /phenolic/.test(n) ? 'phenolic' : 'kraft';
  if (/phenolic/.test(n)) return 'phenolic';
  if (/pvc|polycarbonate|lexan|acrylic/.test(n)) return 'pvc';
  if (/\bpla\b|abs|petg|polystyrene|polypropylene|nylon|plastic|polyethylene|delrin|resin|styrene/.test(n)) return 'pla';
  if (/7075/.test(n)) return 'al-7075-t6';
  if (/2024/.test(n)) return 'al-2024-t3';
  if (/alumin/.test(n)) return 'al-6061-t6';
  if (/steel|4130|titanium|brass|copper/.test(n)) return 'steel-4130';
  if (/carbon/.test(n)) return 'carbon-fw';
  if (/g10|g-10|fr4|fr-4/.test(n)) return 'g10';
  if (/fiberglass|fibreglass|glass fib|g12|g-12|e-glass|s-glass/.test(n)) return 'fiberglass-fw';
  if (/blue ?tube|vulcan/.test(n)) return 'blue-tube';
  if (/balsa/.test(n)) return 'balsa';
  if (/ply|birch|bass|spruce|pine|maple|wood|cork|depron/.test(n)) return 'birch-ply';
  return null;
}

class MaterialMapper {
  custom: Material[] = [];
  private cache = new Map<string, string>();
  constructor(private notes: OrkNote[]) {}

  /** Library or custom material id for a structural OpenRocket material. */
  map(m: OrkMaterial | null, fallback = 'fiberglass-fw'): string {
    if (!m) return fallback;
    const key = `${m.name}|${m.density}`;
    const hit = this.cache.get(key);
    if (hit) return hit;
    let libId = libraryMatch(m.name);
    let byDensity = false;
    if (!libId) {
      byDensity = true;
      libId = MATERIALS.reduce((best, x) => (Math.abs(x.density - m.density) < Math.abs(best.density - m.density) ? x : best), MATERIALS[0]).id;
    }
    const lib = MATERIALS.find((x) => x.id === libId)!;
    let id = lib.id;
    // Keep OpenRocket's density so masses match; borrow strengths from the library.
    if (m.density > 0 && Math.abs(lib.density - m.density) / lib.density > 0.1) {
      id = `ork-${m.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Math.round(m.density)}`;
      this.custom.push({
        ...lib,
        id,
        name: `${m.name} (ORK, ${Math.round(m.density)} kg/m³)`,
        density: m.density,
        custom: true,
        notes: `Imported from OpenRocket. Density from the file; strength and stiffness assumed from ${lib.name}.`,
      });
      this.notes.push({ level: 'approx', text: `Material "${m.name}": density ${Math.round(m.density)} kg/m³ kept, strengths taken from ${lib.name}.` });
    } else if (byDensity) {
      this.notes.push({ level: 'approx', text: `Material "${m.name}" mapped to ${lib.name} by density.` });
    } else if (lib.name.toLowerCase() !== m.name.toLowerCase()) {
      this.notes.push({ level: 'info', text: `Material "${m.name}" mapped to ${lib.name}.` });
    }
    this.cache.set(key, id);
    return id;
  }
}

// ---------------------------------------------------------------------------
// Fins
// ---------------------------------------------------------------------------

interface FinShape {
  rootChord: number;
  tipChord: number;
  span: number;
  sweep: number;
}

function freeformToTrapezoid(points: Array<[number, number]>): FinShape | null {
  if (points.length < 3) return null;
  const span = Math.max(...points.map((p) => p[1]));
  if (!(span > 0)) return null;
  let area = 0;
  for (let i = 0; i < points.length; i++) {
    const [x1, y1] = points[i];
    const [x2, y2] = points[(i + 1) % points.length];
    area += x1 * y2 - x2 * y1;
  }
  area = Math.abs(area) / 2;
  const root = points.filter((p) => Math.abs(p[1]) < 1e-9).map((p) => p[0]);
  const rootChord = root.length >= 2 ? Math.max(...root) - Math.min(...root) : Math.max(...points.map((p) => p[0])) - Math.min(...points.map((p) => p[0]));
  const tipChord = Math.max(0, (2 * area) / span - rootChord);
  const tipLe = Math.min(...points.filter((p) => Math.abs(p[1] - span) < 1e-6 * Math.max(1, span) + 1e-9).map((p) => p[0]));
  return { rootChord, tipChord, span, sweep: Math.max(0, tipLe - (root.length ? Math.min(...root) : 0)) };
}

// ---------------------------------------------------------------------------
// Importer
// ---------------------------------------------------------------------------

interface StackEntry {
  comp: NoseCone | BodyTube | Transition;
  stage: number;
  el: XmlElement;
  top: number;
  length: number;
  /** Raw radii, null = auto and not yet resolved. */
  foreR: number | null;
  aftR: number | null;
  autoFore: boolean;
  autoAft: boolean;
  /** Solid ("filled") nose cone or transition: material density for its mass. */
  solidDensity?: number;
}

interface Frame {
  stack: StackEntry;
  /** Absolute top and length of the enclosing OpenRocket component. */
  top: number;
  length: number;
  /** Inner radius of the enclosing component, for "auto" outer radii. */
  innerR: number;
  /** An ancestor's mass override already includes this subtree. */
  massIncluded: boolean;
  direct: boolean;
  /** Inside an inner tube: auto radii of a centering ring span from the inner tube to the airframe. */
  ring?: { inner: number; outer: number };
}

interface MotorSlot {
  comp: MassComponent;
  estimated: boolean;
}

const SUPPORTED_STACK = new Set(['nosecone', 'bodytube', 'transition']);

/** OpenRocket shape name and parameter -> this app's nose shape. */
function mapShape(el: XmlElement, name: string, approx: (t: string) => void): { shape: NoseShape; shapeParam: number } {
  const shapeRaw = (childText(el, 'shape') ?? 'ogive').toLowerCase();
  const p = num(el, 'shapeparameter', 1);
  const shape: NoseShape =
    shapeRaw === 'conical' ? 'conical' : shapeRaw === 'ellipsoid' ? 'elliptical' : shapeRaw === 'power' ? 'powerseries' : shapeRaw === 'parabolic' ? 'parabolic' : shapeRaw === 'haack' ? 'haack' : 'ogive';
  if (shape === 'ogive' && Math.abs(p - 1) > 1e-6) approx(`${name}: secant ogive (parameter ${p}) imported as a tangent ogive.`);
  return { shape, shapeParam: shape === 'parabolic' || shape === 'powerseries' || shape === 'haack' ? p : 0 };
}

export function importOrk(xml: string, fileName = 'rocket.ork'): OrkImport {
  const doc = parseXml(xml);
  const or = findDeep(doc, 'openrocket') ?? doc;
  const rocketEl = child(or, 'rocket');
  if (!rocketEl) throw new Error('This does not look like an OpenRocket file (no <rocket> element).');

  const notes: OrkNote[] = [];
  const mats = new MaterialMapper(notes);
  const out: RocketComponent[] = [];
  const attached: RocketComponent[] = [];
  const motors: MotorSlot[] = [];
  let imported = 0;
  let approximated = 0;
  let skipped = 0;
  const approx = (text: string) => {
    approximated++;
    notes.push({ level: 'approx', text });
  };
  const skip = (text: string) => {
    skipped++;
    notes.push({ level: 'skip', text });
  };

  const defaultConfig = childrenNamed(rocketEl, 'motorconfiguration').find((m) => m.attrs.default === 'true')?.attrs.configid ?? childrenNamed(rocketEl, 'motorconfiguration')[0]?.attrs.configid;

  // ---- stack -------------------------------------------------------------
  const stages = childrenNamed(child(rocketEl, 'subcomponents'), 'stage');
  if (stages.length === 0) throw new Error('The rocket has no stages.');
  if (stages.length > 1) notes.push({ level: 'approx', text: `${stages.length} stages imported as one airframe (the full stack at lift-off).` });

  const stack: StackEntry[] = [];
  let x = 0;
  for (const [stageIndex, stage] of stages.entries()) {
    for (const el of child(stage, 'subcomponents')?.children ?? []) {
      const name = childText(el, 'name') ?? el.name;
      if (!SUPPORTED_STACK.has(el.name)) {
        skip(`${name} (${el.name}) is not supported and was left out.`);
        continue;
      }
      const length = num(el, 'length');
      const ov = overrideMass(el);
      if (el.name === 'nosecone') {
        if (bool(el, 'isflipped') || stack.length > 0) {
          // A flipped nose cone is a tail cone; one mid-stack points forward. Both are transitions to a point.
          const r = radius(el, child(el, 'aftradius') ? 'aftradius' : 'baseradius');
          const flipped = bool(el, 'isflipped');
          const t = makeTransition(name, length, el, ov.mass, mapShape(el, name, approx));
          t.materialId = mats.map(material(el));
          t.foreShoulderLength = flipped ? num(el, 'aftshoulderlength') : 0;
          t.aftShoulderLength = flipped ? 0 : num(el, 'aftshoulderlength');
          t.shoulderThickness = num(el, 'aftshoulderthickness') || t.wallThickness;
          stack.push({ comp: t, stage: stageIndex, el, top: x, length, foreR: flipped ? r.value : 0, aftR: flipped ? 0 : r.value, autoFore: flipped && r.auto, autoAft: !flipped && r.auto, solidDensity: childText(el, 'thickness') === 'filled' ? material(el)?.density ?? 0 : undefined });
          notes.push({ level: 'info', text: `${name}: ${flipped ? 'tail cone' : 'nose cone behind the first part'} imported as a transition to a point.` });
        } else {
          const { shape, shapeParam } = mapShape(el, name, approx);
          const r = radius(el, child(el, 'aftradius') ? 'aftradius' : 'baseradius');
          const nose: NoseCone = {
            id: newId(),
            type: 'nosecone',
            name,
            shape,
            shapeParam,
            length,
            baseDiameter: r.auto ? null : r.value !== null ? 2 * r.value : null,
            wallThickness: num(el, 'thickness', 0.002),
            materialId: mats.map(material(el)),
            shoulderLength: num(el, 'aftshoulderlength'),
            shoulderThickness: num(el, 'aftshoulderthickness') || num(el, 'thickness', 0.002),
            massOverride: ov.mass,
          };
          stack.push({ comp: nose, stage: stageIndex, el, top: x, length, foreR: 0, aftR: r.value, autoFore: false, autoAft: r.auto, solidDensity: childText(el, 'thickness') === 'filled' ? material(el)?.density ?? 0 : undefined });
        }
      } else if (el.name === 'bodytube') {
        const r = radius(el, child(el, 'radius') ? 'radius' : 'outerradius');
        const tube = makeTube(name, length, r.value, el, ov.mass);
        tube.materialId = mats.map(material(el));
        stack.push({ comp: tube, stage: stageIndex, el, top: x, length, foreR: r.value, aftR: r.value, autoFore: r.auto, autoAft: r.auto });
      } else {
        const fr = radius(el, 'foreradius');
        const ar = radius(el, 'aftradius');
        const t = makeTransition(name, length, el, ov.mass, mapShape(el, name, approx));
        t.materialId = mats.map(material(el));
        t.foreShoulderLength = num(el, 'foreshoulderlength');
        t.aftShoulderLength = num(el, 'aftshoulderlength');
        t.shoulderThickness = num(el, 'foreshoulderthickness') || num(el, 'aftshoulderthickness') || t.wallThickness;
        stack.push({ comp: t, stage: stageIndex, el, top: x, length, foreR: fr.value, aftR: ar.value, autoFore: fr.auto, autoAft: ar.auto, solidDensity: childText(el, 'thickness') === 'filled' ? material(el)?.density ?? 0 : undefined });
      }
      if (ov.mass !== null && ov.includesChildren) notes.push({ level: 'info', text: `${name}: mass override includes its subcomponents; their masses are not added again.` });
      if (child(el, 'overridecg')) notes.push({ level: 'info', text: `${name}: CG override ignored; masses are placed by position.` });
      imported++;
      x += length;
    }
  }
  if (stack.length === 0) throw new Error('No nose cone or body tubes were found.');

  // Resolve "auto" radii: inherit from the neighbour, forward first.
  for (let pass = 0; pass < 3; pass++) {
    for (let i = 0; i < stack.length; i++) {
      const s = stack[i];
      if (s.foreR === null) s.foreR = i > 0 ? stack[i - 1].aftR : null;
      if (s.aftR === null) s.aftR = i + 1 < stack.length ? stack[i + 1].foreR : null;
      if (s.foreR === null && s.aftR !== null && s.comp.type === 'bodytube' && s.autoFore === s.autoAft) s.foreR = s.aftR;
      if (s.aftR === null && s.foreR !== null && s.comp.type === 'bodytube' && s.autoFore === s.autoAft) s.aftR = s.foreR;
    }
  }
  for (const s of stack) {
    if (s.comp.type === 'bodytube') {
      const rf = s.foreR ?? s.aftR ?? 0.025;
      const ra = s.aftR ?? s.foreR ?? 0.025;
      s.comp.outerDiameter = round(rf + ra);
      s.foreR = rf;
      s.aftR = ra;
      if (s.comp.wallThickness >= s.comp.outerDiameter / 2) s.comp.wallThickness = s.comp.outerDiameter / 4;
    } else if (s.comp.type === 'transition') {
      const t = s.comp;
      const rf = s.foreR ?? s.aftR ?? 0.025;
      const ra = s.aftR ?? s.foreR ?? 0.025;
      // Explicit diameters: the file's resolved values, so nothing shifts if a neighbour is edited later.
      t.foreDiameter = round(2 * rf);
      t.aftDiameter = round(2 * ra);
      s.foreR = rf;
      s.aftR = ra;
      if (s.solidDensity !== undefined) {
        let vol = 0;
        const n = 200;
        for (let i = 0; i < n; i++) vol += Math.PI * transitionRadius(t, 2 * rf, 2 * ra, ((i + 0.5) / n) * t.length) ** 2 * (t.length / n);
        if (t.massOverride === null) t.massOverride = round(vol * s.solidDensity, 5);
        t.wallThickness = round(Math.max(Math.min(rf, ra) * 0.5, 0.001));
        notes.push({ level: 'approx', text: `${t.name}: solid transition; mass ${(vol * s.solidDensity).toFixed(3)} kg from its volume. The stress check treats it as a shell of ${(t.wallThickness * 1000).toFixed(1)} mm.` });
        approximated++;
      }
    } else if (s.comp.type === 'nosecone' && s.solidDensity !== undefined && s.aftR !== null) {
      // Solid nose: mass from the solid volume, and a thick wall for the stress check.
      const nose = s.comp;
      const R = s.aftR;
      let vol = 0;
      const n = 200;
      for (let i = 0; i < n; i++) vol += Math.PI * noseRadius(nose.shape, nose.shapeParam, nose.length, R, ((i + 0.5) / n) * nose.length) ** 2 * (nose.length / n);
      // The shoulder stays a (capped) shell, as in OpenRocket.
      const rsh = num(s.el, 'aftshoulderradius') || Math.max(0, R - nose.wallThickness);
      const tsh = Math.min(nose.shoulderThickness, rsh);
      vol += Math.PI * (rsh * rsh - (rsh - tsh) ** 2) * nose.shoulderLength;
      if (bool(s.el, 'aftshouldercapped')) vol += Math.PI * (rsh - tsh) ** 2 * tsh;
      if (nose.massOverride === null) nose.massOverride = round(vol * s.solidDensity, 5);
      // Wall chosen so the shoulder diameter (base minus two walls) matches the file.
      nose.wallThickness = round(Math.max(R - rsh, 0.001));
      notes.push({ level: 'approx', text: `${nose.name}: solid nose cone; mass ${(vol * s.solidDensity).toFixed(3)} kg from its volume. The stress check treats it as a shell of ${(nose.wallThickness * 1000).toFixed(1)} mm.` });
      approximated++;
    }
    out.push(s.comp);
  }
  // Auto nose base: keep null (the app matches the next part) unless that gives a different diameter.
  for (const s of stack) {
    if (s.comp.type !== 'nosecone' || s.comp.baseDiameter !== null || s.aftR === null) continue;
    const draft: Rocket = { name: '', components: out, customMaterials: [] };
    if (Math.abs(noseBaseDiameter(draft, s.comp) - 2 * s.aftR) > 1e-6) s.comp.baseDiameter = round(2 * s.aftR);
  }

  // ---- attached components ----------------------------------------------
  const innerRadius = (s: StackEntry) => {
    const ro = s.aftR ?? s.foreR ?? 0.025;
    const t = s.comp.wallThickness;
    return Math.max(0, ro - t);
  };

  const place = (f: Frame, el: XmlElement, len: number): { top: number; pos: AxialPosition } => {
    const p = position(el);
    let top: number;
    if (p.method === 'top') top = f.top + p.offset;
    else if (p.method === 'middle') top = f.top + (f.length - len) / 2 + p.offset;
    else if (p.method === 'bottom') top = f.top + f.length - len + p.offset;
    else if (p.method === 'absolute') top = p.offset;
    else top = f.top + f.length + p.offset;
    let pos: AxialPosition;
    if (f.direct && (p.method === 'top' || p.method === 'middle' || p.method === 'bottom')) pos = { ref: p.method, offset: round(p.offset) };
    else pos = { ref: 'top', offset: round(top - f.stack.top) };
    return { top, pos };
  };

  const addMass = (f: Frame, el: XmlElement, name: string, kind: MassKind, mass: number, len: number, diameter: number | null) => {
    const { pos } = place(f, el, len);
    const m: MassComponent = {
      id: newId(),
      type: 'mass',
      name,
      parentId: f.stack.comp.id,
      position: pos,
      length: round(len),
      diameter: diameter !== null && diameter > 0 ? round(diameter) : null,
      mass: round(mass, 5),
      kind,
      propellantMass: 0,
    };
    attached.push(m);
    imported++;
    return m;
  };

  // ---- couplers: anything tube-shaped that crosses a joint plane ----------
  // OpenRocket users model joints in many ways: a tube coupler on either tube
  // sticking out past its end, a coupler inside a transition or nose cone, or an
  // inner tube that fits the airframe. Whatever crosses a joint carries bending.
  const JOINT_EPS = 1e-4;
  const spannedJoint = (top: number, bottom: number): number | null => {
    for (let i = 0; i + 1 < stack.length; i++) {
      const x = stack[i].top + stack[i].length;
      if (top < x - JOINT_EPS && bottom > x + JOINT_EPS) return i;
    }
    return null;
  };
  /** Body tube next to joint i that can host a coupler, preferring the part it was modelled in. */
  const couplerHost = (i: number, preferred: StackEntry): StackEntry | null => {
    const sides = [stack[i], stack[i + 1]];
    if (sides.includes(preferred) && preferred.comp.type === 'bodytube') return preferred;
    return sides.find((e) => e.comp.type === 'bodytube') ?? null;
  };
  const addCoupler = (host: StackEntry, name: string, top: number, length: number, od: number | null, t: number, mat: OrkMaterial | null, massOverride: number | null) => {
    const c: Coupler = {
      id: newId(),
      type: 'coupler',
      name,
      parentId: host.comp.id,
      position: { ref: 'top', offset: round(top - host.top) },
      length: round(length),
      outerDiameter: od,
      wallThickness: t,
      materialId: mats.map(mat),
      massOverride,
    };
    attached.push(c);
    imported++;
    return c;
  };

  const walk = (f: Frame, parentEl: XmlElement) => {
    for (const el of child(parentEl, 'subcomponents')?.children ?? []) {
      const name = childText(el, 'name') ?? el.name;
      const ov = overrideMass(el);
      const instances = Math.max(1, Math.round(num(el, 'instancecount', 1)));
      const mat = material(el);
      const rho = mat?.density ?? 0;
      const massOf = (computed: number) => (f.massIncluded ? 0 : ov.mass ?? computed * instances);
      const length = num(el, 'length');
      let childFrame: Frame | null = null;

      switch (el.name) {
        case 'tubecoupler': {
          const r = radius(el, 'outerradius');
          const ro = r.value ?? f.innerR;
          const t = num(el, 'thickness', 0.0015);
          const { top, pos } = place(f, el, length);
          const span = spannedJoint(top, top + length);
          const host = span !== null ? couplerHost(span, f.stack) : null;
          if (!(t > 0)) {
            skip(`${name}: coupler with no wall thickness left out (it carries no load).`);
          } else if (host && !(f.direct && f.stack.comp.type === 'bodytube' && host === f.stack)) {
            // Modelled inside another part (or on the far tube) but crossing a joint: a structural coupler on the tube at that joint.
            addCoupler(host, name, top, length, r.auto || Math.abs(ro - innerRadius(host)) < 2e-4 ? null : round(2 * ro), t, mat, f.massIncluded ? 0 : ov.mass);
            notes.push({ level: 'info', text: `${name}: crosses the joint ${stack[span!].comp.name} / ${stack[span! + 1].comp.name}; checked as its coupler.` });
          } else if (f.direct && f.stack.comp.type === 'bodytube') {
            const c: Coupler = {
              id: newId(),
              type: 'coupler',
              name,
              parentId: f.stack.comp.id,
              position: pos,
              length,
              outerDiameter: r.auto ? null : round(2 * ro),
              wallThickness: t,
              materialId: mats.map(mat),
              massOverride: f.massIncluded ? 0 : ov.mass,
            };
            attached.push(c);
            imported++;
          } else {
            addMass(f, el, name, 'generic', massOf(Math.PI * (ro * ro - (ro - t) ** 2) * length * rho), length, 2 * ro);
            approx(`${name}: coupler inside another part imported as a mass.`);
          }
          childFrame = { ...f, top, length, innerR: Math.max(0, ro - t), direct: false, massIncluded: f.massIncluded || (ov.mass !== null && ov.includesChildren) };
          break;
        }
        case 'trapezoidfinset':
        case 'ellipticalfinset':
        case 'freeformfinset': {
          if (f.stack.comp.type !== 'bodytube') {
            skip(`${name}: fins on a nose cone are not supported.`);
            break;
          }
          let shape: FinShape | null;
          if (el.name === 'trapezoidfinset') {
            shape = { rootChord: num(el, 'rootchord'), tipChord: num(el, 'tipchord'), span: num(el, 'height'), sweep: num(el, 'sweeplength') };
          } else if (el.name === 'ellipticalfinset') {
            const c = num(el, 'rootchord');
            const tip = (Math.PI / 2 - 1) * c;
            shape = { rootChord: c, tipChord: tip, span: num(el, 'height'), sweep: (c - tip) / 2 };
            approx(`${name}: elliptical fins imported as a trapezoid of equal area and span.`);
          } else {
            const pts = childrenNamed(child(el, 'finpoints'), 'point').map((p) => [Number(p.attrs.x), Number(p.attrs.y)] as [number, number]);
            shape = freeformToTrapezoid(pts.filter((p) => p.every(Number.isFinite)));
            if (shape) approx(`${name}: freeform fins imported as a trapezoid of equal area and span.`);
          }
          if (!shape || !(shape.rootChord > 0) || !(shape.span > 0)) {
            skip(`${name}: fin shape could not be read.`);
            break;
          }
          const count = Math.round(num(el, 'fincount', 0)) || instances || 3;
          const { pos } = place(f, el, shape.rootChord);
          const fin: FinSet = {
            id: newId(),
            type: 'finset',
            name,
            parentId: f.stack.comp.id,
            position: pos,
            count,
            rootChord: round(shape.rootChord),
            tipChord: round(shape.tipChord),
            span: round(shape.span),
            sweep: round(shape.sweep),
            thickness: num(el, 'thickness', 0.003),
            materialId: mats.map(mat, 'g10'),
            massOverride: f.massIncluded ? 0 : ov.mass,
          };
          attached.push(fin);
          imported++;
          const tabH = num(el, 'tabheight');
          const tabL = num(el, 'tablength');
          if (tabH > 0 && tabL > 0 && !f.massIncluded && ov.mass === null) {
            // Tabs sit inside the tube: carried as a mass at the fin root, not as structure.
            const tab = addMass(f, el, `${name} tabs`, 'generic', count * tabH * tabL * fin.thickness * rho, shape.rootChord, null);
            tab.length = round(Math.min(tabL, shape.rootChord));
            notes.push({ level: 'info', text: `${name}: fin tabs added as a mass.` });
          }
          break;
        }
        case 'innertube': {
          const ro = radius(el, 'outerradius').value ?? f.innerR * 0.6;
          const t = num(el, 'thickness', 0.001);
          const cluster = Math.max(1, childText(el, 'clusterconfiguration') && childText(el, 'clusterconfiguration') !== 'single' ? clusterCount(childText(el, 'clusterconfiguration')!) : 1);
          const { top } = place(f, el, length);
          const motorHere = motorFrom(el, defaultConfig);
          // An inner tube that fills the airframe and crosses a joint is a coupler, not a motor mount.
          const span = spannedJoint(top, top + length);
          const host = span !== null && cluster === 1 && !motorHere && t > 0 && ro >= 0.9 * f.innerR ? couplerHost(span, f.stack) : null;
          if (host) {
            addCoupler(host, name, top, length, Math.abs(ro - innerRadius(host)) < 2e-4 ? null : round(2 * ro), t, mat, f.massIncluded ? 0 : ov.mass);
            notes.push({ level: 'info', text: `${name}: inner tube that fits the airframe and crosses the joint ${stack[span!].comp.name} / ${stack[span! + 1].comp.name}; checked as its coupler.` });
          } else addMass(f, el, name, 'generic', massOf(Math.PI * (ro * ro - (ro - t) ** 2) * length * rho * cluster), length, 2 * ro);
          childFrame = { ...f, top, length, innerR: Math.max(0, ro - t), direct: false, massIncluded: f.massIncluded || (ov.mass !== null && ov.includesChildren), ring: { inner: ro, outer: f.innerR } };
          const motor = motorFrom(el, defaultConfig);
          if (motor) addMotor(f, top, length, motor, name, cluster);
          break;
        }
        case 'parachute': {
          const d = num(el, 'diameter');
          const surface = rho * Math.PI * (d / 2) ** 2;
          const lineMat = material(el, 'linematerial');
          const lines = num(el, 'linecount') * num(el, 'linelength') * (lineMat?.density ?? 0);
          const len = num(el, 'packedlength', 0.1);
          addMass(f, el, name, 'recovery', massOf(surface + lines), len, 2 * (radius(el, 'packedradius').value ?? 0));
          break;
        }
        case 'streamer': {
          const len = num(el, 'packedlength', 0.05);
          addMass(f, el, name, 'recovery', massOf(num(el, 'striplength') * num(el, 'stripwidth') * rho), len, 2 * (radius(el, 'packedradius').value ?? 0));
          break;
        }
        case 'shockcord': {
          const len = num(el, 'packedlength', 0.05);
          addMass(f, el, name, 'recovery', massOf(num(el, 'cordlength') * rho), len, 2 * (radius(el, 'packedradius').value ?? 0));
          break;
        }
        case 'masscomponent': {
          const len = num(el, 'packedlength', 0.05);
          const type = (childText(el, 'masscomponenttype') ?? '').toLowerCase();
          const kind: MassKind = /altimeter|flightcomputer|tracker|battery/.test(type) ? 'avionics' : /payload/.test(type) ? 'payload' : /recovery|deployment/.test(type) ? 'recovery' : 'generic';
          addMass(f, el, name, kind, massOf(num(el, 'mass')), len, 2 * (radius(el, 'packedradius').value ?? 0));
          break;
        }
        case 'bulkhead':
        case 'centeringring': {
          const isRing = el.name === 'centeringring';
          const ro = radius(el, 'outerradius').value ?? (isRing && f.ring ? f.ring.outer : f.innerR);
          let ri = isRing ? radius(el, 'innerradius').value ?? NaN : 0;
          if (!Number.isFinite(ri)) {
            const sib = childrenNamed(child(parentEl, 'subcomponents'), 'innertube')[0];
            ri = f.ring ? f.ring.inner : sib ? radius(sib, 'outerradius').value ?? 0 : 0;
          }
          addMass(f, el, name, 'generic', massOf(Math.PI * Math.max(0, ro * ro - ri * ri) * length * rho), length, 2 * ro);
          break;
        }
        case 'engineblock':
        case 'launchlug': {
          const ro = (el.name === 'launchlug' ? radius(el, 'radius').value : radius(el, 'outerradius').value) ?? f.innerR;
          const t = num(el, 'thickness', 0.001);
          addMass(f, el, name, 'generic', massOf(Math.PI * Math.max(0, ro * ro - (ro - t) ** 2) * length * rho), length, el.name === 'launchlug' ? null : 2 * ro);
          break;
        }
        case 'railbutton': {
          const od = num(el, 'outerdiameter', 0.01);
          const h = num(el, 'height', 0.01);
          addMass(f, el, name, 'generic', massOf(0.5 * Math.PI * (od / 2) ** 2 * h * (rho || 1100)), od, null);
          break;
        }
        default:
          skip(`${name} (${el.name}) is not supported and was left out.`);
      }
      if (childFrame) walk(childFrame, el);
    }
    // A motor mount on the body tube itself.
    if (f.direct) {
      const motor = motorFrom(parentEl, defaultConfig);
      if (motor) addMotor(f, f.top, f.length, motor, f.stack.comp.name, 1);
    }
  };

  const addMotor = (f: Frame, mountTop: number, mountLen: number, motor: OrkMotor, mountName: string, cluster: number) => {
    const len = motor.length > 0 ? motor.length : mountLen;
    const bottom = mountTop + mountLen + motor.overhang;
    const stackBottom = f.stack.top + f.stack.length;
    const r = motor.diameter > 0 ? motor.diameter / 2 : 0.019;
    // Typical loaded density of a commercial reload is about 1600 kg/m³ of motor envelope, half of it propellant.
    const loaded = 1600 * Math.PI * r * r * len * cluster;
    const comp: MassComponent = {
      id: newId(),
      type: 'mass',
      name: motor.name + (cluster > 1 ? ` ×${cluster}` : ''),
      parentId: f.stack.comp.id,
      position: { ref: 'bottom', offset: round(bottom - stackBottom) },
      length: round(len),
      diameter: motor.diameter > 0 ? round(motor.diameter) : null,
      mass: round(loaded, 4),
      kind: 'motor',
      propellantMass: round(loaded * 0.5, 4),
    };
    attached.push(comp);
    motors.push({ comp, estimated: true });
    imported++;
    notes.push({ level: 'info', text: `Motor ${motor.name} placed in ${mountName}.` });
  };

  for (const s of stack) {
    walk({ stack: s, top: s.top, length: s.length, innerR: innerRadius(s), massIncluded: overrideMass(s.el).mass !== null && overrideMass(s.el).includesChildren, direct: true }, s.el);
  }

  // ---- simulation data and motor masses ----------------------------------
  const simulation = readSimulation(or, defaultConfig, fileName, motors, notes);
  for (const m of motors) {
    if (m.estimated) approx(`${m.comp.name}: motor mass not in the file; estimated ${m.comp.mass.toFixed(2)} kg loaded, ${m.comp.propellantMass.toFixed(2)} kg propellant. Enter the real values.`);
  }
  if (motors.length === 0) notes.push({ level: 'approx', text: 'No motor found for the default configuration. Add a motor mass component.' });

  const rocket: Rocket = {
    name: childText(rocketEl, 'name') || fileName.replace(/\.ork$/i, ''),
    components: [...out, ...orderAttached(out, attached)],
    customMaterials: mats.custom,
  };

  // Stage and rocket mass overrides have no counterpart in this model: add the
  // difference as a point mass at the overridden CG (or the parts' own CG).
  const groups: Array<{ el: XmlElement; label: string; stages: number[] }> = [
    ...stages.map((el, i) => ({ el, label: `Stage "${childText(el, 'name') ?? i + 1}"`, stages: [i] })),
    { el: rocketEl, label: 'Rocket', stages: stages.map((_, i) => i) },
  ];
  for (const g of groups) {
    const ov = overrideMass(g.el);
    if (ov.mass === null) continue;
    const entries = stack.filter((e) => g.stages.includes(e.stage));
    if (entries.length === 0) continue;
    if (!ov.includesChildren) {
      skip(`${g.label}: mass override that excludes its parts (${ov.mass.toFixed(3)} kg) was not applied.`);
      continue;
    }
    const ids = new Set(entries.map((e) => e.comp.id));
    const layout = layoutRocket(rocket);
    const segs = rocket.components
      .filter((c) => (ids.has(c.id) || ('parentId' in c && ids.has(c.parentId))) && !(c.type === 'mass' && c.kind === 'motor'))
      .flatMap((c) => componentSegments(rocket, layout, c));
    const mp = massProperties(segs);
    const delta = ov.mass - mp.mass;
    if (Math.abs(delta) < 1e-4) continue;
    if (delta < 0) {
      skip(`${g.label}: mass override ${ov.mass.toFixed(3)} kg is below the parts' own ${mp.mass.toFixed(3)} kg, so it was not applied.`);
      continue;
    }
    const top = entries[0].top;
    const cgOv = Number(childText(g.el, 'overridecg'));
    // With a CG override, place the correction so the group's CG lands there.
    const xTarget = Number.isFinite(cgOv) ? top + cgOv : mp.cg;
    const xc = Number.isFinite(cgOv) ? (ov.mass * xTarget - mp.mass * mp.cg) / delta : mp.cg;
    const host = stack.find((e) => xc >= e.top && xc <= e.top + e.length) ?? (xc < stack[0].top ? stack[0] : stack[stack.length - 1]);
    // Spread over a short length centred on xc (a point mass draws as a spike).
    const span = entries[entries.length - 1].top + entries[entries.length - 1].length - top;
    const len = Math.min(host.length, 0.15 * span);
    const off = Math.min(Math.max(xc - len / 2 - host.top, 0), host.length - len);
    rocket.components.push({
      id: newId(),
      type: 'mass',
      name: `${g.label} mass override`,
      parentId: host.comp.id,
      position: { ref: 'top', offset: round(off) },
      length: round(len),
      diameter: null,
      mass: round(delta, 5),
      kind: 'ballast',
      propellantMass: 0,
    });
    approx(`${g.label}: mass override ${ov.mass.toFixed(3)} kg; the parts add up to ${mp.mass.toFixed(3)} kg, so ${delta.toFixed(3)} kg was added as a point mass.`);
  }
  return { rocket, notes, simulation, counts: { imported, approximated, skipped } };
}

function makeTransition(name: string, length: number, el: XmlElement, override: number | null, shape: { shape: NoseShape; shapeParam: number }): Transition {
  const t = num(el, 'thickness', 0.002);
  return {
    id: newId(),
    type: 'transition',
    name,
    shape: shape.shape,
    shapeParam: shape.shapeParam,
    length,
    foreDiameter: null,
    aftDiameter: null,
    wallThickness: t > 0 ? t : 0.002,
    foreShoulderLength: 0,
    aftShoulderLength: 0,
    shoulderThickness: t > 0 ? t : 0.002,
    materialId: 'fiberglass-fw',
    massOverride: override,
  };
}

function makeTube(name: string, length: number, r: number | null, el: XmlElement, override: number | null): BodyTube {
  return {
    id: newId(),
    type: 'bodytube',
    name,
    length,
    outerDiameter: r !== null ? 2 * r : 0,
    wallThickness: num(el, 'thickness', 0.0015),
    materialId: 'fiberglass-fw',
    massOverride: override,
  };
}

/** Attached components grouped after their parents, keeping file order. */
function orderAttached(stack: RocketComponent[], attached: RocketComponent[]): RocketComponent[] {
  const res: RocketComponent[] = [];
  for (const s of stack) for (const a of attached) if ('parentId' in a && a.parentId === s.id) res.push(a);
  return res;
}

function clusterCount(cfg: string): number {
  const m = /(\d+)/.exec(cfg);
  if (m) return Number(m[1]);
  const named: Record<string, number> = { single: 1, double: 2, 'triple-line': 3, 'triple-parallel': 3, 'triple-triangle': 3, quad: 4, 'quad-square': 4, 'quad-line': 4 };
  return named[cfg] ?? 1;
}

interface OrkMotor {
  name: string;
  diameter: number;
  length: number;
  overhang: number;
}

function motorFrom(el: XmlElement, configId: string | undefined): OrkMotor | null {
  const mount = child(el, 'motormount');
  if (!mount) return null;
  const list = childrenNamed(mount, 'motor');
  if (list.length === 0) return null;
  const m = list.find((x) => x.attrs.configid === configId) ?? list[0];
  const name = [childText(m, 'manufacturer'), childText(m, 'designation')].filter(Boolean).join(' ') || 'Motor';
  return { name, diameter: num(m, 'diameter'), length: num(m, 'length'), overhang: num(mount, 'overhang') };
}

function readSimulation(or: XmlElement, configId: string | undefined, fileName: string, motors: MotorSlot[], notes: OrkNote[]): OrkSimulation | null {
  const sims = childrenNamed(child(or, 'simulations'), 'simulation');
  const withData = sims.filter((s) => findDeep(s, 'databranch'));
  if (withData.length === 0) {
    if (sims.length > 0) notes.push({ level: 'info', text: 'The file has simulations but no saved flight data. Run them in OpenRocket and save to import a flight.' });
    return null;
  }
  const sim = withData.find((s) => childText(child(s, 'conditions'), 'configid') === configId) ?? withData[0];
  const branch = findDeep(sim, 'databranch')!;
  const types = (branch.attrs.types ?? '').split(',').map((t) => t.trim().toLowerCase());
  const col = (...names: string[]) => {
    for (const n of names) {
      const i = types.indexOf(n);
      if (i >= 0) return i;
    }
    return -1;
  };
  const it = col('time');
  const ih = col('altitude');
  const iv = col('total velocity', 'vertical velocity');
  if (it < 0 || ih < 0) return null;
  const rows = childrenNamed(branch, 'datapoint').map((d) => d.text.split(',').map(Number));
  const data: FlightData = { fileName: `${fileName}: ${childText(sim, 'name') ?? 'simulation'}`, t: [], h: [], v: iv >= 0 ? [] : null };
  let last = -Infinity;
  for (const r of rows) {
    const t = r[it];
    const h = r[ih];
    if (!(t > last) || !Number.isFinite(h)) continue;
    last = t;
    data.t.push(t);
    data.h.push(h);
    if (data.v) data.v.push(Number.isFinite(r[iv]) ? r[iv] : 0);
  }
  if (data.t.length < 5) return null;

  // Motor masses from the simulation, shared between motors by estimated size.
  const im = col('motor mass');
  const ip = col('propellant mass');
  const series = (i: number) => rows.map((r) => r[i]).filter(Number.isFinite);
  const total = motors.reduce((s, m) => s + m.comp.mass, 0);
  if (motors.length > 0 && total > 0 && (im >= 0 || ip >= 0)) {
    let loaded: number;
    let prop: number;
    if (im >= 0) {
      // Burnout = lowest non-zero motor mass (it drops to zero when a stage separates).
      const s = series(im);
      const pos = s.filter((v) => v > 1e-6);
      loaded = s[0];
      prop = pos.length ? s[0] - Math.min(...pos) : 0;
    } else {
      const s = series(ip);
      prop = s[0];
      loaded = prop * 2;
    }
    if (loaded > 0) {
      for (const m of motors) {
        const share = m.comp.mass / total;
        m.comp.mass = round(loaded * share, 4);
        m.comp.propellantMass = round(Math.min(prop * share, m.comp.mass), 4);
        m.estimated = im < 0;
      }
      notes.push({
        level: im >= 0 ? 'info' : 'approx',
        text: im >= 0 ? `Motor mass ${loaded.toFixed(3)} kg loaded, ${prop.toFixed(3)} kg propellant, from the simulation.` : `Propellant mass ${prop.toFixed(3)} kg from the simulation; casing mass estimated.`,
      });
    }
  }
  return { name: childText(sim, 'name') ?? 'Simulation', data, maxAltitude: Math.max(...data.h), maxVelocity: data.v ? Math.max(...data.v) : 0 };
}
