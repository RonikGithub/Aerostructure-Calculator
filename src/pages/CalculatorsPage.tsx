import type { ReactNode } from 'react';
import { useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router';
import { Plot } from '../components/Plot';
import { Field, NumberInput, QtyField, Segmented, Sheet, StatusBadge, Tex, useElementWidth, useUnits } from '../components/ui';
import { finsetCna } from '../core/aero';
import { atmosphere } from '../core/atmosphere';
import { finCpFromRootLE } from '../core/geometry';
import type { Material } from '../core/materials';
import { allMaterials, MATERIALS } from '../core/materials';
import type { FinSet } from '../core/model';
import {
  couplerThicknessForEqualZ,
  dynamicPressure,
  fusestruMaxLoad,
  fusestruWallStress,
  NAKKA_COLUMN_LD,
  NAKKA_LOCAL_BUCKLING_DT,
  normalForce,
  twoForceBeam,
} from '../core/nakka';
import type { Status } from '../core/structures';
import { eulerLoad, shellBuckling, tubeSection } from '../core/structures';
import { UNIT_CONSTANTS } from '../core/units';
import { useAnalysis, useStore } from '../state/store';

const { IN, LBF, PSI } = UNIT_CONSTANTS;
const DEG = Math.PI / 180;

// ---------------------------------------------------------------------------
// Shared pieces
// ---------------------------------------------------------------------------

function Result({ label, children, strong }: { label: ReactNode; children: ReactNode; strong?: boolean }) {
  return (
    <div className="result-line">
      <span>{label}</span>
      {strong ? <strong>{children}</strong> : <span>{children}</span>}
    </div>
  );
}

function sfStatus(sf: number, required: number): Status {
  if (!Number.isFinite(sf) || sf >= required) return 'pass';
  return sf >= 1 ? 'caution' : 'fail';
}

function SfResult({ label, sf, required }: { label: ReactNode; sf: number; required: number }) {
  return (
    <div className="result-line">
      <span>{label}</span>
      <span className="row" style={{ gap: 'var(--s3)' }}>
        <strong>{Number.isFinite(sf) ? sf.toFixed(sf >= 100 ? 0 : 2) : '∞'}</strong>
        <StatusBadge status={sfStatus(sf, required)} label={sf >= required ? `≥ ${required}` : `< ${required}`} />
      </span>
    </div>
  );
}

/** Material select that fills E, ν and strengths into the calculator's own fields. */
function MaterialPicker({ onPick }: { onPick: (m: Material) => void }) {
  const custom = useStore((s) => s.rocket.customMaterials);
  const mats = allMaterials(custom);
  return (
    <Field label="Fill properties from a material">
      <select
        className="select"
        value=""
        onChange={(e) => {
          const m = mats.find((x) => x.id === e.target.value);
          if (m) onPick(m);
        }}
      >
        <option value="">Choose a material…</option>
        {mats.map((m) => (
          <option key={m.id} value={m.id}>
            {m.name}
          </option>
        ))}
      </select>
    </Field>
  );
}

function Calc({ inputs, results, equations, chart, notes }: { inputs: ReactNode; results: ReactNode; equations?: ReactNode; chart?: ReactNode; notes?: ReactNode }) {
  return (
    <>
      <div className="grid grid--2">
        <Sheet title="Inputs">
          <div className="fields">{inputs}</div>
        </Sheet>
        <Sheet title="Results">{results}</Sheet>
      </div>
      {chart}
      {(equations || notes) && (
        <Sheet title="Method">
          {equations}
          {notes && <div className="small" style={{ maxWidth: '76ch' }}>{notes}</div>}
        </Sheet>
      )}
    </>
  );
}

function ChartSheet({ title, render }: { title: string; render: (width: number) => ReactNode }) {
  const [ref, width] = useElementWidth<HTMLDivElement>(700);
  return (
    <Sheet title={title}>
      <div ref={ref}>{render(width)}</div>
    </Sheet>
  );
}

function RequiredSF({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  return (
    <Field label="Required factor of safety" hint="Nakka: 2 for metals, 3 for non-metals">
      <NumberInput value={value} min={1} max={10} onChange={onChange} />
    </Field>
  );
}

// ---------------------------------------------------------------------------
// 1. Tube under axial load (Nakka fusestru)
// ---------------------------------------------------------------------------

function AxialCalc() {
  const U = useUnits();
  // Nakka's worked example: D = 2.234 in mean, t = 0.016 in, F_cc = 16,000 psi, F_cy = 15,000 psi.
  const [OD, setOD] = useState(2.25 * IN);
  const [t, setT] = useState(0.016 * IN);
  const [L, setL] = useState(24 * IN);
  const [P, setP] = useState(250 * LBF);
  const [E, setE] = useState(1e6 * PSI);
  const [nu, setNu] = useState(0.3);
  const [Fcy, setFcy] = useState(15000 * PSI);
  const [fccMode, setFccMode] = useState<'enter' | 'sp8007'>('enter');
  const [Fcc, setFcc] = useState(16000 * PSI);
  const [sfReq, setSfReq] = useState(3);

  const Dm = OD - t;
  const sec = tubeSection(OD, t);
  const buck = shellBuckling(E, nu, Dm / 2, t);
  const FccUsed = fccMode === 'enter' ? Fcc : buck.sigmaCrAxial;
  const f = fusestruWallStress(P, Dm, t);
  const Pmax = fusestruMaxLoad(FccUsed, Fcy, Dm, t);
  const Pe = eulerLoad(E, sec.I, L);
  const Pallow = Math.min(Pmax, Pe);
  const Dt = OD / t;
  const LD = L / OD;

  return (
    <Calc
      inputs={
        <>
          <QtyField label="Outer diameter" kind="length" value={OD} onChange={setOD} />
          <QtyField label="Wall thickness" kind="thickness" value={t} onChange={setT} />
          <QtyField label="Unsupported length" kind="position" value={L} onChange={setL} />
          <QtyField label="Applied axial load P" kind="force" value={P} onChange={setP} />
          <MaterialPicker
            onPick={(m) => {
              setE(m.E);
              setNu(m.nu);
              setFcy(m.yieldStrength);
            }}
          />
          <QtyField label="Elastic modulus E" kind="modulus" value={E} onChange={setE} />
          <Field label="Poisson's ratio ν">
            <NumberInput value={nu} min={0} max={0.5} onChange={setNu} />
          </Field>
          <QtyField label="Compressive yield F_cy" kind="stress" value={Fcy} onChange={setFcy} />
          <div className="field">
            <span className="field__label">Crippling stress F_cc</span>
            <Segmented
              label="Crippling stress source"
              value={fccMode}
              options={[
                { value: 'enter', label: 'Enter a value' },
                { value: 'sp8007', label: 'NASA SP-8007' },
              ]}
              onChange={setFccMode}
            />
          </div>
          {fccMode === 'enter' ? <QtyField label="F_cc (from test or Nakka's chart)" kind="stress" value={Fcc} onChange={setFcc} /> : null}
          <RequiredSF value={sfReq} onChange={setSfReq} />
        </>
      }
      results={
        <>
          <Result label="Mean diameter D">{U.f('length', Dm)}</Result>
          <Result label="D/t, L/D">
            {Dt.toFixed(0)}, {LD.toFixed(1)}
          </Result>
          <Result label="Wall stress f = P/(πDt)" strong>
            {U.f('stress', f)}
          </Result>
          <Result label="Crippling stress F_cc">
            {U.f('stress', FccUsed)}
            {fccMode === 'sp8007' && <span className="muted"> (γ = {buck.gammaAxial.toFixed(3)})</span>}
          </Result>
          <Result label="Collapse stress min(F_cc, F_cy)">{U.f('stress', Math.min(FccUsed, Fcy))}</Result>
          <Result label="Short-tube collapse load P_max" strong>
            {U.f('force', Pmax)}
          </Result>
          <Result label="Euler column load π²EI/L²">{U.f('force', Pe)}</Result>
          <Result label="Allowable load (lower of the two)" strong>
            {U.f('force', Pallow)}
          </Result>
          <SfResult label="Factor of safety P_allow / P" sf={P > 0 ? Pallow / P : Infinity} required={sfReq} />
        </>
      }
      equations={
        <>
          <Tex block>{String.raw`f = \frac{P}{\pi D t} \qquad P_{max} = F_{collapse}\,\pi D t, \quad F_{collapse} = \min(F_{cc}, F_{cy})`}</Tex>
          <Tex block>{String.raw`P_{cr} = \frac{\pi^2 E I}{L^2}`}</Tex>
        </>
      }
      notes={
        <>
          <p>
            Nakka's{' '}
            <a href="https://www.nakka-rocketry.net/fusestru.html" target="_blank" rel="noreferrer">
              body tube structural strength
            </a>{' '}
            page treats the tube as a thin ring of area πDt. A short tube fails when the wall stress reaches the lower of the crippling (local buckling) stress and the compressive yield stress. Its worked example, a 2.234 in mean diameter tube with a 0.016 in wall, F_cc = 16,000 psi and F_cy = 15,000 psi, gives about 1,680 lb. Those are the default inputs here.
          </p>
          <ul style={{ paddingLeft: 18 }}>
            {Dt > NAKKA_LOCAL_BUCKLING_DT && <li>D/t is above {NAKKA_LOCAL_BUCKLING_DT}: local shell buckling, not yield, is likely to set the collapse stress.</li>}
            {LD > NAKKA_COLUMN_LD && <li>L/D is above {NAKKA_COLUMN_LD}: the tube may fail as a long column, so the Euler load matters.</li>}
            <li>Bending adds to the wall stress. For a combined case use the shell buckling or proof-test calculators.</li>
          </ul>
        </>
      }
    />
  );
}

// ---------------------------------------------------------------------------
// 2. Shell buckling (NASA SP-8007)
// ---------------------------------------------------------------------------

function BucklingCalc() {
  const U = useUnits();
  const [OD, setOD] = useState(0.1021);
  const [t, setT] = useState(0.0016);
  const [E, setE] = useState(MATERIALS[0].E);
  const [nu, setNu] = useState(MATERIALS[0].nu);
  const [N, setN] = useState(1000);
  const [M, setM] = useState(100);
  const [sfReq, setSfReq] = useState(2);

  const sec = tubeSection(OD, t);
  const b = shellBuckling(E, nu, sec.Rm, t);
  const fc = N / sec.A;
  const fb = (M * sec.c) / sec.I;
  const Rc = Math.max(fc, 0) / b.sigmaCrAxial;
  const Rb = fb / b.sigmaCrBending;
  const sf = Rc + Rb > 0 ? 1 / (Rc + Rb) : Infinity;

  // γ against R/t on a log axis.
  const lx: number[] = [];
  const ga: number[] = [];
  const gb: number[] = [];
  for (let i = 0; i <= 120; i++) {
    const l = 0.7 + (i / 120) * (3.5 - 0.7);
    const s = shellBuckling(1, 0.3, 10 ** l, 1);
    lx.push(l);
    ga.push(s.gammaAxial);
    gb.push(s.gammaBending);
  }
  const lCur = Math.log10(b.Rt);

  return (
    <Calc
      inputs={
        <>
          <QtyField label="Outer diameter" kind="length" value={OD} onChange={setOD} />
          <QtyField label="Wall thickness" kind="thickness" value={t} onChange={setT} />
          <MaterialPicker
            onPick={(m) => {
              setE(m.E);
              setNu(m.nu);
            }}
          />
          <QtyField label="Elastic modulus E" kind="modulus" value={E} onChange={setE} />
          <Field label="Poisson's ratio ν">
            <NumberInput value={nu} min={0} max={0.5} onChange={setNu} />
          </Field>
          <QtyField label="Axial compression N" kind="force" value={N} onChange={setN} />
          <QtyField label="Bending moment M" kind="moment" value={M} onChange={setM} />
          <RequiredSF value={sfReq} onChange={setSfReq} />
        </>
      }
      results={
        <>
          <Result label="R/t (mean radius)">{b.Rt.toFixed(1)}</Result>
          <Result label="φ">{b.phi.toFixed(3)}</Result>
          <Result label="Knockdown γ axial / bending">
            {b.gammaAxial.toFixed(3)} / {b.gammaBending.toFixed(3)}
          </Result>
          <Result label="Classical stress σ_cl">{U.f('stress', b.sigmaClassical)}</Result>
          <Result label="Critical stress axial σ_cr,c" strong>
            {U.f('stress', b.sigmaCrAxial)}
          </Result>
          <Result label="Critical stress bending σ_cr,b" strong>
            {U.f('stress', b.sigmaCrBending)}
          </Result>
          <Result label="Applied f_c = N/A, f_b = M/Z">
            {U.f('stress', fc)}, {U.f('stress', fb)}
          </Result>
          <Result label="Interaction R_c + R_b">{(Rc + Rb).toFixed(4)}</Result>
          <SfResult label="Factor of safety 1/(R_c + R_b)" sf={sf} required={sfReq} />
        </>
      }
      equations={
        <>
          <Tex block>{String.raw`\sigma_{cl} = \frac{E}{\sqrt{3(1-\nu^2)}}\,\frac{t}{R} \qquad \phi = \frac{1}{16}\sqrt{\frac{R}{t}}`}</Tex>
          <Tex block>{String.raw`\gamma_c = 1 - 0.901\,(1 - e^{-\phi}) \qquad \gamma_b = 1 - 0.731\,(1 - e^{-\phi})`}</Tex>
          <Tex block>{String.raw`\frac{f_c}{\gamma_c \sigma_{cl}} + \frac{f_b}{\gamma_b \sigma_{cl}} \le 1`}</Tex>
        </>
      }
      chart={
        <ChartSheet
          title="Knockdown factor against R/t"
          render={(w) => (
            <Plot
              width={w}
              height={240}
              series={[
                { id: 'ga', label: 'Axial compression', x: lx, y: ga, color: 'var(--series-1)' },
                { id: 'gb', label: 'Bending', x: lx, y: gb, color: 'var(--series-2)' },
              ]}
              yDomain={[0, 1]}
              xFormat={(v) => Math.round(10 ** v).toLocaleString('en-US')}
              xTickValues={[10, 30, 100, 300, 1000].map(Math.log10)}
              hoverTitle={(v) => `R/t = ${Math.round(10 ** v).toLocaleString('en-US')}`}
              valueFormat={(v) => `γ = ${v.toFixed(3)}`}
              xLabel="R/t (log scale)"
              yLabel="Knockdown factor γ"
              markers={Number.isFinite(lCur) ? [{ x: lCur, label: 'This tube' }] : []}
              legend
              ariaLabel="SP-8007 knockdown factor against R/t"
            />
          )}
        />
      }
      notes={
        <p>
          Thin cylinders buckle at a fraction of the classical stress because of small imperfections. NASA SP-8007 gives lower-bound knockdown factors γ that fall as the wall gets thinner. Nakka reads the allowable from Bruhn's chart C8.13 when D/t is above 70; SP-8007 is the analytical equivalent used throughout this app. The curves are for isotropic walls. Treat results for fibreglass, carbon and paper tubes as estimates and confirm by test.
        </p>
      }
    />
  );
}

// ---------------------------------------------------------------------------
// 3. Nakka two-force bending
// ---------------------------------------------------------------------------

function BendingCalc() {
  const U = useUnits();
  const res = useAnalysis();
  const [Nn, setNn] = useState(100);
  const [Nf, setNf] = useState(150);
  const [x1, setX1] = useState(0.8);
  const [x2, setX2] = useState(0.6);
  const r = twoForceBeam({ Nn, Nf, x1, x2 });
  const n = 200;
  const xs: number[] = [];
  const V: number[] = [];
  const Mo: number[] = [];
  for (let i = 0; i <= n; i++) {
    const x = (r.L * i) / n;
    xs.push(U.d('position', x));
    V.push(U.d('force', r.shear(x)));
    Mo.push(U.d('moment', r.moment(x)));
  }
  const pos = (v: number) => `x = ${U.f('position', U.s('position', v))}`;
  const fromDesign = () => {
    if (!res.ok || !res.nakka) return;
    setNn(res.nakka.Nn);
    setNf(res.nakka.Nf);
    setX1(res.nakka.x1);
    setX2(res.nakka.x2);
  };

  return (
    <Calc
      inputs={
        <>
          <QtyField label="Nose normal force N_N" kind="force" value={Nn} onChange={setNn} allowNegative />
          <QtyField label="Fin normal force N_F" kind="force" value={Nf} onChange={setNf} allowNegative />
          <QtyField label="Nose CP to CG, x₁" kind="position" value={x1} onChange={setX1} />
          <QtyField label="CG to fin CP, x₂" kind="position" value={x2} onChange={setX2} />
          <div className="field">
            <button type="button" className="btn btn--sm" onClick={fromDesign} disabled={!res.ok || !res.nakka}>
              Use values from the current design
            </button>
          </div>
        </>
      }
      results={
        <>
          <Result label="Beam length L = x₁ + x₂">{U.f('position', r.L)}</Result>
          <Result label="Inertia load forward of CG, w₁">{U.f('lineLoad', r.w1)}</Result>
          <Result label="Inertia load aft of CG, w₂">{U.f('lineLoad', r.w2)}</Result>
          <Result label="Shear at the CG">{U.f('force', r.V1)}</Result>
          <Result label="Maximum bending moment" strong>
            {U.f('moment', Math.abs(r.Mmax))}
          </Result>
          <Result label="Location from nose CP">{U.f('position', r.xMmax)}</Result>
        </>
      }
      equations={
        <>
          <Tex block>{String.raw`w_1 = \frac{2x_1 N_N + x_2 (N_N - N_F)}{x_1 L} \qquad w_2 = \frac{2x_2 N_F + x_1 (N_F - N_N)}{x_2 L}`}</Tex>
          <Tex block>{String.raw`M(x) = N_N x - \frac{w_1 x^2}{2} \quad (0 \le x \le x_1)`}</Tex>
        </>
      }
      chart={
        <ChartSheet
          title="Shear and bending moment"
          render={(w) => (
            <>
              <Plot width={w} height={150} series={[{ id: 'V', label: 'Shear', x: xs, y: V, color: 'var(--series-1)', kind: 'area' }]} yLabel={`Shear (${U.u('force')})`} hideXAxis hoverTitle={pos} valueFormat={(v) => `${v.toFixed(1)} ${U.u('force')}`} markers={[{ x: U.d('position', x1), label: 'CG' }]} ariaLabel="Two-force shear diagram" />
              <div style={{ height: 8 }} />
              <Plot width={w} height={190} series={[{ id: 'M', label: 'Moment', x: xs, y: Mo, color: 'var(--series-1)', kind: 'area' }]} yLabel={`Moment (${U.u('moment')})`} xLabel={`Distance from nose CP (${U.u('position')})`} hoverTitle={pos} valueFormat={(v) => `${v.toFixed(2)} ${U.u('moment')}`} markers={[{ x: U.d('position', x1), label: 'CG' }]} ariaLabel="Two-force bending moment diagram" />
            </>
          )}
        />
      }
      notes={
        <p>
          Nakka's hand model (
          <a href="https://www.nakka-rocketry.net/RD_body.html" target="_blank" rel="noreferrer">
            Rocket Body Design, Eq. 4–8
          </a>
          ) treats the rocket as a beam between the nose CP and the fin CP. The two normal forces are balanced by uniform inertia loads forward and aft of the CG, found from force and moment equilibrium. Because it spreads the mass evenly, it usually over-predicts the moment compared with the detailed method on the Loads page, which uses the actual mass distribution.
        </p>
      }
    />
  );
}

// ---------------------------------------------------------------------------
// 4. Normal force (Barrowman, Nakka Appendix B)
// ---------------------------------------------------------------------------

function NormalCalc() {
  const U = useUnits();
  // Nakka Appendix B example: ρ = 1.10 kg/m³, V = 300 m/s, d = 75 mm, α = 10°.
  const [rho, setRho] = useState(1.1);
  const [V, setV] = useState(300);
  const [d, setD] = useState(0.075);
  const [alpha, setAlpha] = useState(10 * DEG);
  const [count, setCount] = useState(3);
  const [cr, setCr] = useState(0.15);
  const [ct, setCt] = useState(0.06);
  const [span, setSpan] = useState(0.08);
  const [sweep, setSweep] = useState(0.075);
  const q = dynamicPressure(rho, V);
  const A = (Math.PI / 4) * d * d;
  const fin: FinSet = { id: 'calc', type: 'finset', name: 'Fins', parentId: '', position: { ref: 'bottom', offset: 0 }, count, rootChord: cr, tipChord: ct, span, sweep, thickness: 0.003, materialId: 'g10', massOverride: null };
  const cnaFin = finsetCna(fin, d / 2, d);
  const Nn = normalForce(q, A, 2, alpha);
  const Nf = normalForce(q, A, cnaFin, alpha);

  return (
    <Calc
      inputs={
        <>
          <Field label="Air density ρ" hint="kg/m³">
            <NumberInput value={rho} min={0} max={2} onChange={setRho} suffix="kg/m³" />
          </Field>
          <QtyField label="Velocity V" kind="velocity" value={V} onChange={setV} />
          <QtyField label="Reference (body) diameter d" kind="length" value={d} onChange={setD} />
          <QtyField label="Angle of attack α" kind="angle" value={alpha} onChange={setAlpha} />
          <Field label="Number of fins">
            <NumberInput value={count} min={1} max={8} integer onChange={setCount} />
          </Field>
          <QtyField label="Root chord" kind="length" value={cr} onChange={setCr} />
          <QtyField label="Tip chord" kind="length" value={ct} onChange={setCt} />
          <QtyField label="Semi-span" kind="length" value={span} onChange={setSpan} />
          <QtyField label="Leading-edge sweep length" kind="length" value={sweep} onChange={setSweep} />
        </>
      }
      results={
        <>
          <Result label="Dynamic pressure q = ½ρV²">{U.f('pressure', q)}</Result>
          <Result label="Reference area A">{U.f('area', A)}</Result>
          <Result label="Nose CNα">2.000 per rad</Result>
          <Result label="Nose normal force" strong>
            {U.f('force', Nn)}
          </Result>
          <Result label="Fin set CNα (with body interference)">{cnaFin.toFixed(3)} per rad</Result>
          <Result label="Fin CP aft of root leading edge">{U.f('length', finCpFromRootLE(fin))}</Result>
          <Result label="Fin normal force" strong>
            {U.f('force', Nf)}
          </Result>
          <Result label="Total normal force">{U.f('force', Nn + Nf)}</Result>
        </>
      }
      equations={
        <>
          <Tex block>{String.raw`N = q\,A\,C_{N\alpha}\,\alpha \qquad q = \tfrac{1}{2}\rho V^2`}</Tex>
          <Tex block>{String.raw`(C_{N\alpha})_F = \left[1 + \frac{R}{s + R}\right] \frac{4n\left(\frac{s}{d}\right)^2}{1 + \sqrt{1 + \left(\frac{2l}{C_r + C_t}\right)^2}}`}</Tex>
        </>
      }
      notes={
        <p>
          Barrowman's method as presented in{' '}
          <a href="https://www.nakka-rocketry.net/RD_Appendix_B.html" target="_blank" rel="noreferrer">
            Nakka's Appendix B
          </a>
          . The nose has CNα = 2 per radian whatever its shape. The default inputs are Nakka's example: q = 0.0495 N/mm², d = 75 mm and α = 10° give a nose normal force of about 76 N. l is the fin mid-chord line length; the interference factor is halved for six or more fins. Valid for small α (below about 10°) and subsonic flow.
        </p>
      }
    />
  );
}

// ---------------------------------------------------------------------------
// 5. Coupler wall for equal section modulus
// ---------------------------------------------------------------------------

function CouplerCalc() {
  const U = useUnits();
  // Nakka's example: 75 mm OD × 1.65 mm tube.
  const [OD, setOD] = useState(0.075);
  const [t, setT] = useState(0.00165);
  const [tc, setTc] = useState(0.002);
  const ID = OD - 2 * t;
  const Zb = tubeSection(OD, t).Z;
  const tReq = couplerThicknessForEqualZ(OD, ID);
  const Zc = tubeSection(ID, Math.min(tc, ID / 2)).Z;
  const ratio = Zb > 0 ? Zc / Zb : 0;
  return (
    <Calc
      inputs={
        <>
          <QtyField label="Body tube outer diameter" kind="length" value={OD} onChange={setOD} />
          <QtyField label="Body tube wall" kind="thickness" value={t} onChange={setT} />
          <QtyField label="Coupler wall (to check)" kind="thickness" value={tc} onChange={setTc} />
        </>
      }
      results={
        <>
          <Result label="Coupler outer diameter = tube inner diameter">{U.f('length', ID)}</Result>
          <Result label="Tube section modulus Z">{U.f('sectionModulus', Zb)}</Result>
          <Result label="Coupler wall for equal Z" strong>
            {U.f('thickness', tReq)}
          </Result>
          <Result label="Your coupler: Z">{U.f('sectionModulus', Zc)}</Result>
          <div className="result-line">
            <span>Z coupler / Z tube</span>
            <span className="row" style={{ gap: 'var(--s3)' }}>
              <strong>{(ratio * 100).toFixed(0)} %</strong>
              <StatusBadge status={ratio >= 1 ? 'pass' : ratio >= 0.9 ? 'caution' : 'fail'} label={ratio >= 1 ? 'At least equal' : 'Weaker than tube'} />
            </span>
          </div>
          <Result label="Recommended length (Nakka, about 2 calibres)">{U.f('length', 2 * OD)}</Result>
        </>
      }
      equations={<Tex block>{String.raw`Z = \frac{\pi (D^4 - d^4)}{32 D} \qquad Z_{coupler} \ge Z_{tube}`}</Tex>}
      notes={
        <p>
          A slip coupler sits inside the tube, so at the same material its wall must be a little thicker than the tube's to carry the same bending moment. Nakka sizes it for equal section modulus. This calculator solves that condition exactly; Nakka's thin-wall closed form gives a slightly larger value (1.92 mm against 1.83 mm for his 75 mm example).
        </p>
      }
    />
  );
}

// ---------------------------------------------------------------------------
// 7. Atmosphere and dynamic pressure
// ---------------------------------------------------------------------------

function AtmosphereCalc() {
  const U = useUnits();
  const [h, setH] = useState(1000);
  const [V, setV] = useState(250);
  const atm = atmosphere(h);
  const M = V / atm.a;
  const q = dynamicPressure(atm.rho, V);
  const ms: number[] = [];
  const qs: number[] = [];
  for (let i = 0; i <= 100; i++) {
    const m = (i / 100) * Math.max(2, M * 1.2);
    ms.push(m);
    qs.push(U.d('pressure', dynamicPressure(atm.rho, m * atm.a)));
  }
  return (
    <Calc
      inputs={
        <>
          <QtyField label="Altitude above sea level" kind="altitude" value={h} onChange={setH} max={86000} />
          <QtyField label="Velocity" kind="velocity" value={V} onChange={setV} />
        </>
      }
      results={
        <>
          <Result label="Temperature">{(atm.T - 273.15).toFixed(1)} °C</Result>
          <Result label="Pressure">{U.f('pressure', atm.p)}</Result>
          <Result label="Density">{atm.rho.toFixed(4)} kg/m³</Result>
          <Result label="Speed of sound">{U.f('velocity', atm.a)}</Result>
          <Result label="Mach number" strong>
            {M.toFixed(3)}
          </Result>
          <Result label="Dynamic pressure q" strong>
            {U.f('pressure', q)}
          </Result>
        </>
      }
      equations={<Tex block>{String.raw`q = \tfrac{1}{2}\rho V^2 = \tfrac{1}{2}\,k\,p\,M^2 \qquad a = \sqrt{k R T}`}</Tex>}
      chart={
        <ChartSheet
          title="Dynamic pressure against Mach number at this altitude"
          render={(w) => (
            <Plot
              width={w}
              height={220}
              series={[{ id: 'q', label: 'q', x: ms, y: qs, color: 'var(--series-1)' }]}
              xLabel="Mach number"
              yLabel={`Dynamic pressure (${U.u('pressure')})`}
              hoverTitle={(m) => `Mach ${m.toFixed(2)}`}
              valueFormat={(v) => `${v.toFixed(1)} ${U.u('pressure')}`}
              markers={[{ x: M, label: 'This point' }]}
              ariaLabel="Dynamic pressure against Mach number"
            />
          )}
        />
      }
      notes={<p>US Standard Atmosphere 1976, valid to 86 km. Nakka's fusestru page uses the form ½kpM², which equals ½ρV² for the same flight condition.</p>}
    />
  );
}

// ---------------------------------------------------------------------------
// 8. Proof-test loads
// ---------------------------------------------------------------------------

function ProofCalc() {
  const U = useUnits();
  const [OD, setOD] = useState(0.1021);
  const [t, setT] = useState(0.0016);
  const [N, setN] = useState(800);
  const [M, setM] = useState(40);
  const [factor, setFactor] = useState(1.25);
  const [span, setSpan] = useState(1.0);
  const sec = tubeSection(OD, t);
  const peq = N + (M * sec.c * sec.A) / sec.I;
  const peqThin = N + (2 * M) / sec.Rm;
  const proof = peq * factor;
  const mProof = M * factor;
  return (
    <Calc
      inputs={
        <>
          <QtyField label="Outer diameter" kind="length" value={OD} onChange={setOD} />
          <QtyField label="Wall thickness" kind="thickness" value={t} onChange={setT} />
          <QtyField label="Limit axial compression N" kind="force" value={N} onChange={setN} />
          <QtyField label="Limit bending moment M" kind="moment" value={M} onChange={setM} />
          <Field label="Proof factor" hint="× limit load, typically 1.1 to 1.5">
            <NumberInput value={factor} min={1} max={3} onChange={setFactor} />
          </Field>
          <QtyField label="Bend-test support span L" kind="position" value={span} onChange={setSpan} />
        </>
      }
      results={
        <>
          <Result label="Equivalent axial load P_eq (exact)">{U.f('force', peq)}</Result>
          <Result label="Thin-wall form N + 2M/R">{U.f('force', peqThin)}</Result>
          <Result label="Axial proof load" strong>
            {U.f('force', proof)}
          </Result>
          <Result label="Proof bending moment">{U.f('moment', mProof)}</Result>
          <Result label="3-point bend, centre load 4M/L" strong>
            {U.f('force', (4 * mProof) / span)}
          </Result>
          <Result label="4-point bend (quarter points), total load 8M/L" strong>
            {U.f('force', (8 * mProof) / span)}
          </Result>
          <Result label="Peak wall stress at proof">{U.f('stress', proof / sec.A)}</Result>
        </>
      }
      equations={<Tex block>{String.raw`P_{eq} = N + M\frac{c\,A}{I} \approx N + \frac{2M}{R} \qquad F_{3pt} = \frac{4M}{L} \qquad F_{4pt} = \frac{8M}{L}`}</Tex>}
      notes={
        <p>
          The equivalent axial load is the pure compression that gives the same peak wall stress as the flight combination of compression and bending. One axial compression test to P_eq × proof factor therefore covers the bending case for the wall (not for joints). A bend test loads the tube and its joints in the way flight does: put the joint at the centre of a three-point test, or between the inner loads of a four-point test for a constant moment.
        </p>
      }
    />
  );
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

interface CalcDef {
  id: string;
  title: string;
  source: string;
  C: () => ReactNode;
}

const CALCS: CalcDef[] = [
  { id: 'axial', title: 'Tube under axial load', source: 'Nakka, body tube structural strength', C: AxialCalc },
  { id: 'buckling', title: 'Shell buckling', source: 'NASA SP-8007', C: BucklingCalc },
  { id: 'bending', title: 'Two-force bending', source: 'Nakka, rocket body design Eq. 4–8', C: BendingCalc },
  { id: 'normal', title: 'Normal force', source: 'Barrowman, Nakka Appendix B', C: NormalCalc },
  { id: 'coupler', title: 'Coupler wall', source: 'Nakka, rocket body design Eq. 15–16', C: CouplerCalc },
  { id: 'atmosphere', title: 'Atmosphere and q', source: 'US Standard Atmosphere 1976', C: AtmosphereCalc },
  { id: 'proof', title: 'Proof-test loads', source: 'Equivalent axial load', C: ProofCalc },
];

export function CalculatorsPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  if (!id) return <Navigate to={`/calculators/${CALCS[0].id}`} replace />;
  const calc = CALCS.find((c) => c.id === id);
  if (!calc) return <Navigate to={`/calculators/${CALCS[0].id}`} replace />;
  const C = calc.C;
  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Calculators</h1>
          <p>Stand-alone hand calculations, preloaded with Nakka's worked examples.</p>
        </div>
      </div>
      <select className="select calc-picker" aria-label="Calculator" value={calc.id} onChange={(e) => navigate(`/calculators/${e.target.value}`)}>
        {CALCS.map((c) => (
          <option key={c.id} value={c.id}>
            {c.title}
          </option>
        ))}
      </select>
      <div className="grid grid--sidebar grid--calc">
        <nav className="sheet calc-nav" aria-label="Calculators">
          <ul className="calc-list">
            {CALCS.map((c) => (
              <li key={c.id}>
                <Link to={`/calculators/${c.id}`} className={c.id === calc.id ? 'active' : undefined} aria-current={c.id === calc.id ? 'page' : undefined}>
                  {c.title}
                  <div className="muted" style={{ fontSize: 'var(--fs-xs)', fontWeight: 400 }}>
                    {c.source}
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <div key={calc.id}>
          <h2 className="calc-title" style={{ marginBottom: 'var(--s3)' }}>
            {calc.title}
          </h2>
          <C />
        </div>
      </div>
    </div>
  );
}

