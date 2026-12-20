/**
 * Structural checks of the airframe.
 *
 * Per station: f_c = N/A (compression positive), f_b = |M|·c/I,
 * f_total = f_c + f_b (Nakka RD_body Eq. 13), SF = S_allow / f (Eq. 14).
 * Shell buckling: NASA SP-8007 design curves for axial compression and
 * bending with the linear interaction R_c + R_b ≤ 1. Nakka reads the
 * equivalent quantity (S_bcr) from Bruhn Fig. C8.13.
 * Column buckling: Euler, pinned ends, unsupported length = tube length.
 * Joints: coupler (or nose shoulder) carries the full moment at the joint
 * plane; Nakka's section-modulus criterion and coupler length.
 */

import type { Layout, Placed } from './geometry';
import { couplerOuterDiameter, noseShoulderDiameter, stackEndDiameters, stackRadiusAt, transitionShoulderDiameters, tubeInnerDiameter } from './geometry';
import { valueAt } from './loads';
import type { StationLoads } from './loads';
import type { Material } from './materials';
import { getMaterial, nakkaFactorOfSafety } from './materials';
import type { BodyTube, Coupler, NoseCone, Rocket, Transition } from './model';
import type { FlutterCheck } from './flutter';
import { checkFlutter, DEFAULT_FLUTTER_FACTOR } from './flutter';
import { couplerThicknessForEqualZ, NAKKA_COLUMN_LD, NAKKA_LOCAL_BUCKLING_DT, tubeSectionModulus } from './nakka';

export interface StructureSettings {
  /** 'nakka': 2 for metals, 3 for non-metals. 'custom': sfCustom for everything. */
  sfMode: 'nakka' | 'custom';
  sfCustom: number;
  allowable: 'yield' | 'ultimate';
  proofFactor: number;
  /** Required ratio of fin flutter speed to flight speed */
  flutterFactor: number;
}

export const DEFAULT_STRUCTURE_SETTINGS: StructureSettings = {
  sfMode: 'nakka',
  sfCustom: 2,
  allowable: 'yield',
  proofFactor: 1.25,
  flutterFactor: DEFAULT_FLUTTER_FACTOR,
};

export type Status = 'pass' | 'caution' | 'fail';

// ---------------------------------------------------------------------------
// Section properties
// ---------------------------------------------------------------------------

export interface TubeSection {
  Do: number;
  Di: number;
  t: number;
  /** Mean radius */
  Rm: number;
  A: number;
  I: number;
  Z: number;
  /** Outer fibre distance */
  c: number;
}

export function tubeSection(Do: number, t: number): TubeSection {
  const tt = Math.min(Math.max(t, 0), Do / 2);
  const Di = Do - 2 * tt;
  const A = (Math.PI * (Do * Do - Di * Di)) / 4;
  const I = (Math.PI * (Do ** 4 - Di ** 4)) / 64;
  return { Do, Di, t: tt, Rm: (Do - tt) / 2, A, I, Z: tubeSectionModulus(Do, Di), c: Do / 2 };
}

// ---------------------------------------------------------------------------
// Buckling
// ---------------------------------------------------------------------------

export interface ShellBuckling {
  /** R/t using the mean radius */
  Rt: number;
  phi: number;
  gammaAxial: number;
  gammaBending: number;
  /** Classical critical stress E t / (R √(3(1−ν²))) */
  sigmaClassical: number;
  sigmaCrAxial: number;
  sigmaCrBending: number;
}

/**
 * NASA SP-8007 (1968) design curves for unstiffened isotropic cylinders:
 *   φ = (1/16) √(R/t)
 *   γ_axial   = 1 − 0.901 (1 − e^−φ)
 *   γ_bending = 1 − 0.731 (1 − e^−φ)
 *   σ_cr = γ · E t / (R √(3(1 − ν²)))
 */
export function shellBuckling(E: number, nu: number, Rm: number, t: number): ShellBuckling {
  const Rt = t > 0 ? Rm / t : Infinity;
  const phi = Math.sqrt(Rt) / 16;
  const e = 1 - Math.exp(-phi);
  const gammaAxial = 1 - 0.901 * e;
  const gammaBending = 1 - 0.731 * e;
  const sigmaClassical = t > 0 ? (E * t) / (Rm * Math.sqrt(3 * (1 - nu * nu))) : 0;
  return {
    Rt,
    phi,
    gammaAxial,
    gammaBending,
    sigmaClassical,
    sigmaCrAxial: gammaAxial * sigmaClassical,
    sigmaCrBending: gammaBending * sigmaClassical,
  };
}

/** Euler critical load P = π² E I / (K L)². */
export function eulerLoad(E: number, I: number, L: number, K = 1): number {
  return L > 0 ? (Math.PI ** 2 * E * I) / (K * L) ** 2 : Infinity;
}

// ---------------------------------------------------------------------------
// Station stress
// ---------------------------------------------------------------------------

export interface StressPoint {
  /** N/A, positive in compression */
  sigmaAxial: number;
  /** |M| c / I */
  sigmaBending: number;
  sigmaCompMax: number;
  sigmaTensMax: number;
  /** Larger of the compressive and tensile extreme-fibre stresses */
  sigmaMax: number;
  Rc: number;
  Rb: number;
  sfStrength: number;
  sfBuckling: number;
  /** Equivalent axial load N + |M| c A / I */
  Peq: number;
}

export function allowableStress(m: Material, basis: StructureSettings['allowable']): number {
  return basis === 'yield' ? m.yieldStrength : m.ultimateStrength;
}

export function requiredSF(m: Material, s: StructureSettings): number {
  return s.sfMode === 'nakka' ? nakkaFactorOfSafety(m) : s.sfCustom;
}

export function stressAt(sec: TubeSection, buck: ShellBuckling | null, allow: number, N: number, M: number): StressPoint {
  const sigmaAxial = sec.A > 0 ? N / sec.A : 0;
  const sigmaBending = sec.I > 0 ? (Math.abs(M) * sec.c) / sec.I : 0;
  const sigmaCompMax = sigmaAxial + sigmaBending;
  const sigmaTensMax = sigmaBending - sigmaAxial;
  const sigmaMax = Math.max(sigmaCompMax, sigmaTensMax, 0);
  const Rc = buck && buck.sigmaCrAxial > 0 ? Math.max(sigmaAxial, 0) / buck.sigmaCrAxial : 0;
  const Rb = buck && buck.sigmaCrBending > 0 ? sigmaBending / buck.sigmaCrBending : 0;
  return {
    sigmaAxial,
    sigmaBending,
    sigmaCompMax,
    sigmaTensMax,
    sigmaMax,
    Rc,
    Rb,
    sfStrength: sigmaMax > 0 ? allow / sigmaMax : Infinity,
    sfBuckling: buck && Rc + Rb > 0 ? 1 / (Rc + Rb) : Infinity,
    Peq: N + (sec.I > 0 ? (Math.abs(M) * sec.c * sec.A) / sec.I : 0),
  };
}

// ---------------------------------------------------------------------------
// Member checks
// ---------------------------------------------------------------------------

export type FailureMode = 'strength' | 'buckling' | 'column';

export const FAILURE_MODE_LABEL: Record<FailureMode, string> = {
  strength: 'Material strength',
  buckling: 'Shell buckling',
  column: 'Column buckling',
};

export interface ProofTest {
  /** Max limit equivalent axial load */
  peq: number;
  proofLoad: number;
  mLimit: number;
  mProof: number;
  span: number;
  /** Centre load for a three-point bend test reaching mProof */
  f3pt: number;
  /** Total load for a four-point (quarter-point) bend test reaching mProof */
  f4pt: number;
}

export interface MemberCheck {
  id: string;
  name: string;
  kind: 'tube' | 'nose' | 'transition';
  material: Material;
  x0: number;
  x1: number;
  section: TubeSection;
  buckling: ShellBuckling | null;
  sfRequired: number;
  allowable: number;
  sfStrength: number;
  sfBuckling: number;
  sfColumn: number;
  eulerLoad: number;
  governing: {
    mode: FailureMode;
    sf: number;
    margin: number;
    caseIndex: number;
    caseLabel: string;
    x: number;
    N: number;
    M: number;
    stress: StressPoint;
  };
  maxMoment: number;
  maxCompression: number;
  maxPeq: number;
  Dt: number;
  LD: number;
  /** Minimum wall thickness for zero margin with current loads (tubes only). */
  tMin: number | null;
  proof: ProofTest | null;
  status: Status;
  notes: string[];
}

interface CaseSlice {
  caseIndex: number;
  label: string;
  x: number[];
  N: number[];
  M: number[];
}

function sliceCases(cases: StationLoads[], x0: number, x1: number): CaseSlice[] {
  const eps = 1e-9;
  return cases.map((c, caseIndex) => {
    const x: number[] = [];
    const N: number[] = [];
    const M: number[] = [];
    for (let i = 0; i < c.x.length; i++) {
      if (c.x[i] > x0 + eps && c.x[i] < x1 - eps) {
        x.push(c.x[i]);
        N.push(c.axial[i]);
        M.push(c.moment[i]);
      }
    }
    return { caseIndex, label: c.state.label, x, N, M };
  });
}

function tubeMinSF(Do: number, t: number, mat: Material, allow: number, L: number, slices: CaseSlice[]) {
  const sec = tubeSection(Do, t);
  const buck = shellBuckling(mat.E, mat.nu, sec.Rm, sec.t);
  const pcr = eulerLoad(mat.E, sec.I, L);
  let sfS = Infinity;
  let sfB = Infinity;
  let maxN = 0;
  for (const s of slices) {
    for (let i = 0; i < s.x.length; i++) {
      const sp = stressAt(sec, buck, allow, s.N[i], s.M[i]);
      if (sp.sfStrength < sfS) sfS = sp.sfStrength;
      if (sp.sfBuckling < sfB) sfB = sp.sfBuckling;
      if (s.N[i] > maxN) maxN = s.N[i];
    }
  }
  const sfC = maxN > 0 ? pcr / maxN : Infinity;
  return Math.min(sfS, sfB, sfC);
}

function checkTube(rocket: Rocket, placed: Placed<BodyTube>, cases: StationLoads[], settings: StructureSettings): MemberCheck {
  const tube = placed.c;
  const mat = getMaterial(tube.materialId, rocket.customMaterials);
  const allow = allowableStress(mat, settings.allowable);
  const sfReq = requiredSF(mat, settings);
  const sec = tubeSection(tube.outerDiameter, tube.wallThickness);
  const buck = shellBuckling(mat.E, mat.nu, sec.Rm, sec.t);
  const pcr = eulerLoad(mat.E, sec.I, tube.length);
  const slices = sliceCases(cases, placed.x0, placed.x1);

  let best = { sf: Infinity, mode: 'strength' as FailureMode, caseIndex: 0, label: cases[0]?.state.label ?? '', x: placed.x0, N: 0, M: 0, sp: stressAt(sec, buck, allow, 0, 0) };
  let sfS = Infinity;
  let sfB = Infinity;
  let maxM = 0;
  let maxN = 0;
  let maxPeq = 0;
  for (const s of slices) {
    for (let i = 0; i < s.x.length; i++) {
      const sp = stressAt(sec, buck, allow, s.N[i], s.M[i]);
      sfS = Math.min(sfS, sp.sfStrength);
      sfB = Math.min(sfB, sp.sfBuckling);
      maxM = Math.max(maxM, Math.abs(s.M[i]));
      maxN = Math.max(maxN, s.N[i]);
      maxPeq = Math.max(maxPeq, sp.Peq);
      const sf = Math.min(sp.sfStrength, sp.sfBuckling);
      if (sf < best.sf) {
        best = { sf, mode: sp.sfBuckling < sp.sfStrength ? 'buckling' : 'strength', caseIndex: s.caseIndex, label: s.label, x: s.x[i], N: s.N[i], M: s.M[i], sp };
      }
    }
  }
  const sfC = maxN > 0 ? pcr / maxN : Infinity;
  if (sfC < best.sf) best = { ...best, sf: sfC, mode: 'column' };

  // Minimum wall thickness for zero margin (loads held fixed).
  let tMin: number | null = null;
  const f = (t: number) => tubeMinSF(tube.outerDiameter, t, mat, allow, tube.length, slices) / sfReq - 1;
  const tHi = tube.outerDiameter * 0.45;
  if (f(tHi) >= 0) {
    let lo = 1e-6;
    let hi = tHi;
    if (f(lo) >= 0) tMin = lo;
    else {
      for (let k = 0; k < 40; k++) {
        const mid = Math.sqrt(lo * hi);
        if (f(mid) >= 0) hi = mid;
        else lo = mid;
      }
      tMin = hi;
    }
  }

  const notes: string[] = [];
  const Dt = tube.outerDiameter / tube.wallThickness;
  const LD = tube.length / tube.outerDiameter;
  if (Dt > NAKKA_LOCAL_BUCKLING_DT) notes.push(`D/t = ${Dt.toFixed(0)} is above 70, so local (shell) buckling must be considered (Nakka).`);
  if (LD > NAKKA_COLUMN_LD) notes.push(`L/D = ${LD.toFixed(1)} is above 15, so the tube may fail as a long column (Nakka, fusestru).`);
  if (buck.Rt > 1500) notes.push('R/t is above 1500, outside the range of the NASA SP-8007 curves.');
  if (Dt < 20) notes.push('D/t is below 20: thick-walled tube, thin-wall formulas are approximate.');
  if (mat.anisotropic) notes.push(`${mat.name} is not isotropic: shell-buckling values are approximate. Verify with a proof test.`);

  const margin = best.sf / sfReq - 1;
  return {
    id: tube.id,
    name: tube.name,
    kind: 'tube',
    material: mat,
    x0: placed.x0,
    x1: placed.x1,
    section: sec,
    buckling: buck,
    sfRequired: sfReq,
    allowable: allow,
    sfStrength: sfS,
    sfBuckling: sfB,
    sfColumn: sfC,
    eulerLoad: pcr,
    governing: { mode: best.mode, sf: best.sf, margin, caseIndex: best.caseIndex, caseLabel: best.label, x: best.x, N: best.N, M: best.M, stress: best.sp },
    maxMoment: maxM,
    maxCompression: maxN,
    maxPeq,
    Dt,
    LD,
    tMin,
    proof: {
      peq: maxPeq,
      proofLoad: maxPeq * settings.proofFactor,
      mLimit: maxM,
      mProof: maxM * settings.proofFactor,
      span: tube.length,
      f3pt: tube.length > 0 ? (4 * maxM * settings.proofFactor) / tube.length : 0,
      f4pt: tube.length > 0 ? (8 * maxM * settings.proofFactor) / tube.length : 0,
    },
    status: margin >= 0 ? 'pass' : 'fail',
    notes,
  };
}

/** Nose cones and transitions: wall stress at the local radius. */
function checkShell(rocket: Rocket, placed: Placed<NoseCone | Transition>, cases: StationLoads[], settings: StructureSettings): MemberCheck {
  const nose = placed.c;
  const mat = getMaterial(nose.materialId, rocket.customMaterials);
  const allow = allowableStress(mat, settings.allowable);
  const sfReq = requiredSF(mat, settings);
  const ends = stackEndDiameters(rocket, nose);
  const R = Math.max(ends.fore, ends.aft) / 2;
  const baseSec = tubeSection(2 * R, nose.wallThickness);
  const slices = sliceCases(cases, placed.x0, placed.x1);
  let best = { sf: Infinity, caseIndex: 0, label: cases[0]?.state.label ?? '', x: placed.x1, N: 0, M: 0, sp: stressAt(baseSec, null, allow, 0, 0) };
  let maxM = 0;
  let maxN = 0;
  let maxPeq = 0;
  for (const s of slices) {
    for (let i = 0; i < s.x.length; i++) {
      const r = stackRadiusAt(rocket, nose, s.x[i] - placed.x0);
      if (r < 3 * nose.wallThickness) continue;
      const sec = tubeSection(2 * r, nose.wallThickness);
      const sp = stressAt(sec, null, allow, s.N[i], s.M[i]);
      maxM = Math.max(maxM, Math.abs(s.M[i]));
      maxN = Math.max(maxN, s.N[i]);
      maxPeq = Math.max(maxPeq, sp.Peq);
      if (sp.sfStrength < best.sf) best = { sf: sp.sfStrength, caseIndex: s.caseIndex, label: s.label, x: s.x[i], N: s.N[i], M: s.M[i], sp };
    }
  }
  const margin = best.sf / sfReq - 1;
  const isNose = nose.type === 'nosecone';
  const notes = [`${isNose ? 'Nose cone' : 'Transition'}: wall stress only, evaluated with the local radius. Conical-shell buckling is not evaluated.`];
  if (mat.anisotropic) notes.push(`${mat.name} is not isotropic: values are approximate.`);
  return {
    id: nose.id,
    name: nose.name,
    kind: isNose ? 'nose' : 'transition',
    material: mat,
    x0: placed.x0,
    x1: placed.x1,
    section: baseSec,
    buckling: null,
    sfRequired: sfReq,
    allowable: allow,
    sfStrength: best.sf,
    sfBuckling: Infinity,
    sfColumn: Infinity,
    eulerLoad: Infinity,
    governing: { mode: 'strength', sf: best.sf, margin, caseIndex: best.caseIndex, caseLabel: best.label, x: best.x, N: best.N, M: best.M, stress: best.sp },
    maxMoment: maxM,
    maxCompression: maxN,
    maxPeq,
    Dt: (2 * R) / nose.wallThickness,
    LD: nose.length / (2 * R),
    tMin: null,
    proof: null,
    status: margin >= 0 ? 'pass' : 'fail',
    notes,
  };
}

// ---------------------------------------------------------------------------
// Joint checks
// ---------------------------------------------------------------------------

export interface JointCheck {
  x: number;
  fwdName: string;
  aftName: string;
  elementKind: 'coupler' | 'shoulder' | 'bonded' | 'none';
  elementName: string;
  elementId?: string;
  material?: Material;
  section?: TubeSection;
  N: number;
  M: number;
  caseLabel: string;
  stress?: StressPoint;
  sfStrength: number;
  sfRequired: number;
  margin: number;
  /** Z_coupler / Z_tube (Nakka: ≥ 1) */
  zRatio: number;
  /** Coupler wall thickness for equal section modulus */
  tRecommended: number;
  lengthCal: number;
  overlapFwdCal: number;
  overlapAftCal: number;
  status: Status;
  notes: string[];
}

export function checkJoints(rocket: Rocket, layout: Layout, cases: StationLoads[], settings: StructureSettings): JointCheck[] {
  const out: JointCheck[] = [];
  for (const j of layout.joints) {
    const tubes = [j.fwd.c, j.aft.c].filter((c): c is BodyTube => c.type === 'bodytube');
    // Loads at the joint plane, worst case selected below.
    const loads = cases.map((c) => ({ label: c.state.label, N: valueAt(c.x, c.axial, j.x), M: valueAt(c.x, c.moment, j.x) }));

    if (j.bonded) {
      const worst = loads.reduce((a, b) => (Math.abs(b.M) > Math.abs(a.M) ? b : a), loads[0] ?? { label: '', N: 0, M: 0 });
      out.push({
        x: j.x,
        fwdName: j.fwd.c.name,
        aftName: j.aft.c.name,
        elementKind: 'bonded',
        elementName: 'Bonded, one piece',
        N: worst.N,
        M: worst.M,
        caseLabel: worst.label,
        sfStrength: Infinity,
        sfRequired: 0,
        margin: Infinity,
        zRatio: Infinity,
        tRecommended: 0,
        lengthCal: 0,
        overlapFwdCal: 0,
        overlapAftCal: 0,
        status: 'pass',
        notes: ['The walls on both sides are checked under Sections. The bond itself is not checked.'],
      });
      continue;
    }

    // Find the element spanning the joint.
    let elementKind: JointCheck['elementKind'] = 'none';
    let elementName = 'None';
    let elementId: string | undefined;
    let sec: TubeSection | undefined;
    let mat: Material | undefined;
    let x0 = j.x;
    let x1 = j.x;
    const couplers: Array<{ c: Coupler; p: Placed }> = [];
    for (const c of rocket.components) {
      if (c.type !== 'coupler') continue;
      const p = layout.placed.get(c.id);
      if (p && p.x0 < j.x - 1e-6 && p.x1 > j.x + 1e-6) couplers.push({ c, p });
    }
    if (couplers.length > 0) {
      let bestZ = -1;
      for (const { c, p } of couplers) {
        const s = tubeSection(couplerOuterDiameter(rocket, c), c.wallThickness);
        if (s.Z > bestZ) {
          bestZ = s.Z;
          sec = s;
          elementKind = 'coupler';
          elementName = c.name;
          elementId = c.id;
          mat = getMaterial(c.materialId, rocket.customMaterials);
          x0 = p.x0;
          x1 = p.x1;
        }
      }
    } else if (j.fwd.c.type === 'nosecone' && j.fwd.c.shoulderLength > 0) {
      const nose = j.fwd.c;
      sec = tubeSection(noseShoulderDiameter(rocket, nose), nose.shoulderThickness);
      elementKind = 'shoulder';
      elementName = `${nose.name} shoulder`;
      elementId = nose.id;
      mat = getMaterial(nose.materialId, rocket.customMaterials);
      x0 = j.x - 0;
      x1 = j.x + nose.shoulderLength;
    } else if (j.fwd.c.type === 'transition' && j.fwd.c.aftShoulderLength > 0) {
      const t = j.fwd.c;
      sec = tubeSection(transitionShoulderDiameters(rocket, t).aft, t.shoulderThickness);
      elementKind = 'shoulder';
      elementName = `${t.name} aft shoulder`;
      elementId = t.id;
      mat = getMaterial(t.materialId, rocket.customMaterials);
      x0 = j.x;
      x1 = j.x + t.aftShoulderLength;
    } else if (j.aft.c.type === 'transition' && j.aft.c.foreShoulderLength > 0) {
      const t = j.aft.c;
      sec = tubeSection(transitionShoulderDiameters(rocket, t).fore, t.shoulderThickness);
      elementKind = 'shoulder';
      elementName = `${t.name} fore shoulder`;
      elementId = t.id;
      mat = getMaterial(t.materialId, rocket.customMaterials);
      x0 = j.x - t.foreShoulderLength;
      x1 = j.x;
    }

    const refTube = tubes.reduce<BodyTube | undefined>((a, t) => (!a || t.outerDiameter > a.outerDiameter ? t : a), undefined);
    const Dref = refTube?.outerDiameter ?? layout.refDiameter;
    const tubeZ = tubes.length ? Math.min(...tubes.map((t) => tubeSectionModulus(t.outerDiameter, tubeInnerDiameter(t)))) : 0;
    const tRecommended = refTube ? couplerThicknessForEqualZ(refTube.outerDiameter, tubeInnerDiameter(refTube)) : 0;
    const notes: string[] = [];

    if (!sec || !mat) {
      const worst = loads.reduce((a, b) => (Math.abs(b.M) > Math.abs(a.M) ? b : a), loads[0] ?? { label: '', N: 0, M: 0 });
      notes.push('No coupler or shoulder spans this joint, so nothing carries bending across it. Add a coupler, or mark the parts bonded if they are one piece.');
      out.push({
        x: j.x,
        fwdName: j.fwd.c.name,
        aftName: j.aft.c.name,
        elementKind: 'none',
        elementName,
        N: worst.N,
        M: worst.M,
        caseLabel: worst.label,
        sfStrength: 0,
        sfRequired: 0,
        margin: -1,
        zRatio: 0,
        tRecommended,
        lengthCal: 0,
        overlapFwdCal: 0,
        overlapAftCal: 0,
        status: 'fail',
        notes,
      });
      continue;
    }

    const allow = allowableStress(mat, settings.allowable);
    const sfReq = requiredSF(mat, settings);
    let worst = { sf: Infinity, label: loads[0]?.label ?? '', N: 0, M: 0, sp: stressAt(sec, null, allow, 0, 0) };
    for (const l of loads) {
      const sp = stressAt(sec, null, allow, l.N, l.M);
      if (sp.sfStrength < worst.sf) worst = { sf: sp.sfStrength, label: l.label, N: l.N, M: l.M, sp };
    }
    const margin = worst.sf / sfReq - 1;
    const zRatio = tubeZ > 0 ? sec.Z / tubeZ : Infinity;
    const lengthCal = (x1 - x0) / Dref;
    const overlapFwdCal = (j.x - x0) / Dref;
    const overlapAftCal = (x1 - j.x) / Dref;
    let status: Status = margin >= 0 ? 'pass' : 'fail';

    if (zRatio < 1) {
      notes.push(
        `The ${elementKind === 'shoulder' ? 'shoulder' : 'coupler'} section modulus is ${(zRatio * 100).toFixed(0)} % of the body tube's. Nakka sizes couplers for at least 100 %.`,
      );
      if (status === 'pass') status = 'caution';
    }
    if (elementKind === 'coupler') {
      if (lengthCal < 1.5) {
        notes.push(`Coupler length is ${lengthCal.toFixed(1)} calibres. About 2 calibres gives joint strength close to the body tube (Nakka).`);
        if (status === 'pass') status = 'caution';
      }
      if (Math.min(overlapFwdCal, overlapAftCal) < 0.5) {
        notes.push('One side of the coupler overlaps the tube by less than half a calibre.');
        if (status === 'pass') status = 'caution';
      }
    }


    out.push({
      x: j.x,
      fwdName: j.fwd.c.name,
      aftName: j.aft.c.name,
      elementKind,
      elementName,
      elementId,
      material: mat,
      section: sec,
      N: worst.N,
      M: worst.M,
      caseLabel: worst.label,
      stress: worst.sp,
      sfStrength: worst.sf,
      sfRequired: sfReq,
      margin,
      zRatio,
      tRecommended,
      lengthCal,
      overlapFwdCal,
      overlapAftCal,
      status,
      notes,
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Whole-airframe check
// ---------------------------------------------------------------------------

export interface StressProfile {
  x: number[];
  /** Worst extreme-fibre stress over all cases (NaN where no structure). */
  stress: number[];
  /** Allowable / required SF for the member at x. */
  allowable: number[];
  /** Minimum SF (strength or buckling) over all cases at x. */
  sf: number[];
  /** Required SF at x. */
  sfRequired: number[];
  /** Equivalent axial load envelope. */
  peq: number[];
  /** Fraction of the allowance used for material strength, SF_req / SF (1 = at the limit). */
  utilStrength: number[];
  /** Fraction of the allowance used for shell buckling, SF_req / SF (NaN for the nose). */
  utilBuckling: number[];
}

export interface StructureResult {
  members: MemberCheck[];
  joints: JointCheck[];
  /** Fin flutter (NACA TN 4197), worst flight state per fin set */
  flutter: FlutterCheck[];
  profile: StressProfile;
  minMargin: number;
  governing: { name: string; mode: string; margin: number } | null;
  status: Status;
}

export function checkStructure(rocket: Rocket, layout: Layout, cases: StationLoads[], settings: StructureSettings): StructureResult {
  const members: MemberCheck[] = [];
  for (const s of layout.stack) {
    if (s.c.type === 'bodytube') members.push(checkTube(rocket, s as Placed<BodyTube>, cases, settings));
    else members.push(checkShell(rocket, s as Placed<NoseCone | Transition>, cases, settings));
  }
  const joints = checkJoints(rocket, layout, cases, settings);

  // Station profile
  const xs = cases[0]?.x ?? [];
  const profile: StressProfile = {
    x: xs,
    stress: xs.map(() => NaN),
    allowable: xs.map(() => NaN),
    sf: xs.map(() => NaN),
    sfRequired: xs.map(() => NaN),
    peq: xs.map(() => NaN),
    utilStrength: xs.map(() => NaN),
    utilBuckling: xs.map(() => NaN),
  };
  for (let i = 0; i < xs.length; i++) {
    const x = xs[i];
    const s = layout.stack.find((p) => x > p.x0 + 1e-9 && x < p.x1 - 1e-9);
    if (!s) continue;
    const m = members.find((mm) => mm.id === s.c.id);
    if (!m) continue;
    let sec: TubeSection;
    if (s.c.type !== 'bodytube') {
      const r = stackRadiusAt(rocket, s.c, x - s.x0);
      if (r < 3 * s.c.wallThickness) continue;
      sec = tubeSection(2 * r, s.c.wallThickness);
    } else sec = m.section;
    let worstStress = 0;
    let worstSF = Infinity;
    let worstPeq = 0;
    let sfStr = Infinity;
    let sfBuck = Infinity;
    for (const c of cases) {
      const sp = stressAt(sec, m.buckling, m.allowable, c.axial[i], c.moment[i]);
      worstStress = Math.max(worstStress, sp.sigmaMax);
      worstSF = Math.min(worstSF, sp.sfStrength, sp.sfBuckling);
      worstPeq = Math.max(worstPeq, sp.Peq);
      sfStr = Math.min(sfStr, sp.sfStrength);
      sfBuck = Math.min(sfBuck, sp.sfBuckling);
    }
    profile.utilStrength[i] = m.sfRequired / sfStr;
    profile.utilBuckling[i] = m.buckling ? m.sfRequired / sfBuck : NaN;
    profile.stress[i] = worstStress;
    profile.allowable[i] = m.allowable / m.sfRequired;
    profile.sf[i] = worstSF;
    profile.sfRequired[i] = m.sfRequired;
    profile.peq[i] = worstPeq;
  }

  let minMargin = Infinity;
  let governing: StructureResult['governing'] = null;
  for (const m of members) {
    if (m.governing.margin < minMargin) {
      minMargin = m.governing.margin;
      governing = { name: m.name, mode: FAILURE_MODE_LABEL[m.governing.mode], margin: m.governing.margin };
    }
  }
  for (const j of joints) {
    if (j.margin < minMargin) {
      minMargin = j.margin;
      governing = { name: `Joint: ${j.elementKind === 'none' ? `${j.fwdName} / ${j.aftName}` : j.elementName}`, mode: j.elementKind === 'none' ? 'No load path' : 'Joint strength', margin: j.margin };
    }
  }
  const flutter = checkFlutter(rocket, cases.map((c) => c.state), settings.flutterFactor ?? DEFAULT_FLUTTER_FACTOR);
  for (const f of flutter) {
    if (f.margin < minMargin) {
      minMargin = f.margin;
      governing = { name: f.name, mode: 'Fin flutter', margin: f.margin };
    }
  }
  const anyFail = members.some((m) => m.status === 'fail') || joints.some((j) => j.status === 'fail') || flutter.some((f) => f.status === 'fail');
  const anyCaution = joints.some((j) => j.status === 'caution');
  return { members, joints, flutter, profile, minMargin, governing, status: anyFail ? 'fail' : anyCaution ? 'caution' : 'pass' };
}
