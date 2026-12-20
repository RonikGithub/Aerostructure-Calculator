import { useState } from 'react';
import { Link } from 'react-router';
import { LoadsStack } from '../components/LoadsStack';
import { Plot } from '../components/Plot';
import { Check, Sheet, UStat, useElementWidth, useUnits, Warnings } from '../components/ui';
import { airframeDeflection } from '../core/deflection';
import { G0 } from '../core/units';
import { useAnalysis, useStore } from '../state/store';

function TimeSeries({ index, onPick }: { index: number; onPick: (i: number) => void }) {
  const res = useAnalysis();
  const U = useUnits();
  const [ref, width] = useElementWidth<HTMLDivElement>(800);
  const cs = res.caseSeries;
  if (!cs) return null;
  const w = width >= 760 ? (width - 16) / 2 : width;
  const t = cs.t;
  const selT = t[index];
  const margin = { l: 64, r: 16, t: 10, b: 28 };
  const pickNearest = (x: number) => {
    let best = 0;
    for (let i = 0; i < t.length; i++) if (Math.abs(t[i] - x) < Math.abs(t[best] - x)) best = i;
    onPick(best);
  };
  const mk = (title: string, y: number[], unit: string) => (
    <div>
      <h3 style={{ fontSize: 'var(--fs-sm)', paddingLeft: margin.l }}>{title}</h3>
      <Plot
        width={w}
        height={160}
        margin={margin}
        series={[{ id: title, label: title, x: t, y, color: 'var(--series-1)' }]}
        yLabel={unit}
        xLabel="Time (s)"
        hoverTitle={(x) => `t = ${x.toFixed(2)} s, click to select`}
        valueFormat={(v) => `${v.toLocaleString('en-US', { maximumFractionDigits: Math.abs(v) < 10 ? 2 : 0 })} ${unit}`}
        markers={[{ x: selT, label: 'Selected', dashed: false }]}
        onPickX={pickNearest}
        ariaLabel={title}
      />
      <input
        type="range"
        min={0}
        max={t.length - 1}
        value={index}
        onChange={(e) => onPick(Number(e.target.value))}
        style={{ width: w - margin.l - margin.r, marginLeft: margin.l, accentColor: 'var(--ink)' }}
        aria-label={`Select instant for ${title}`}
      />
    </div>
  );
  return (
    <div ref={ref} className="grid" style={{ gridTemplateColumns: width >= 760 ? '1fr 1fr' : '1fr', gap: 16 }}>
      {mk('Peak bending moment along the airframe', cs.peakMoment.map((v) => U.d('moment', v)), U.u('moment'))}
      {mk('Peak axial compression', cs.peakCompression.map((v) => U.d('force', v)), U.u('force'))}
    </div>
  );
}

export function LoadsPage() {
  const res = useAnalysis();
  const rocket = useStore((s) => s.rocket);
  const flight = useStore((s) => s.flight);
  const U = useUnits();
  const [showNakka, setShowNakka] = useState(true);
  const [showDeformed, setShowDeformed] = useState(false);
  const [picked, setPicked] = useState<number | null>(null);

  if (!res.ok) {
    return (
      <div className="page">
        <div className="page-head">
          <div>
            <h1>Loads</h1>
          </div>
        </div>
        <Warnings items={res.warnings} />
        <p style={{ marginTop: 'var(--s4)' }}>
          <Link to="/airframe">Edit the airframe</Link> or <Link to="/flight">set the flight conditions</Link>.
        </p>
      </div>
    );
  }

  const isCsv = flight.source === 'csv';
  const index = isCsv ? Math.min(picked ?? res.designIndex, res.cases.length - 1) : 0;
  const c = res.cases[index];
  const nakka = index === res.designIndex ? res.nakka : null;
  const deflection = showDeformed ? airframeDeflection(rocket, res.layout, c) : null;
  const h = res.history;
  const jumpTo = (time: number) => {
    let best = 0;
    for (let i = 0; i < res.cases.length; i++) if (Math.abs((res.cases[i].state.time ?? 0) - time) < Math.abs((res.cases[best].state.time ?? 0) - time)) best = i;
    setPicked(best);
  };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Loads</h1>
        </div>
      </div>

      <section className="sheet">
        <div className="stats">
          <UStat label="Max bending moment" text={U.f('moment', Math.abs(c.peaks.moment))} sub={`at ${U.f('position', c.peaks.momentAt)}`} />
          <UStat label="Max shear" text={U.f('force', Math.abs(c.peaks.shear))} sub={`at ${U.f('position', c.peaks.shearAt)}`} />
          <UStat label="Max axial compression" text={U.f('force', c.peaks.compression)} sub={`at ${U.f('position', c.peaks.compressionAt)}`} />
          <UStat label="Total normal force" text={U.f('force', c.normal.total)} sub={`acting at ${U.f('position', c.normal.xcp)}`} />
          <UStat label="Dynamic pressure" text={U.f('pressure', c.state.q)} sub={`Mach ${c.state.mach.toFixed(2)}, α ${U.f('angle', c.state.alpha)}`} />
          <UStat label="Axial acceleration" text={`${(c.aSensed / G0).toFixed(1)} g`} sub={`mass ${U.f('mass', c.mass.mass)}`} />
        </div>
      </section>

      {isCsv && h && (
        <Sheet
          title={`Instant: ${c.state.label}`}
          sub={index === res.designIndex ? 'Governing instant (largest bending moment)' : 'Drag the sliders to scrub through the ascent'}
          actions={
            <>
              <button className="btn btn--sm" type="button" onClick={() => setPicked(res.designIndex)}>
                Largest bending
              </button>
              <button className="btn btn--sm" type="button" onClick={() => jumpTo(h.t[h.maxQIndex])}>
                Max q
              </button>
              <button className="btn btn--sm" type="button" onClick={() => jumpTo(h.t[h.maxAccelIndex])}>
                Max acceleration
              </button>
            </>
          }
        >
          <TimeSeries index={index} onPick={setPicked} />
        </Sheet>
      )}

      <Sheet
        title="Free body, shear and bending"
        actions={
          <>
            <Check checked={showDeformed} onChange={setShowDeformed}>
              Deformed shape
            </Check>
            <Check checked={showNakka} onChange={setShowNakka}>
              Overlay Nakka two-force method
            </Check>
          </>
        }
      >
        <LoadsStack rocket={rocket} layout={res.layout} loads={c} nakka={nakka} showNakka={showNakka && !!nakka} envelope={isCsv ? res.envelope : null} deflection={deflection} />
        {showNakka && isCsv && index !== res.designIndex && <p className="footnote">The Nakka overlay is shown for the governing instant.</p>}
      </Sheet>

      <div className="grid grid--2">
        <Sheet title="Normal forces" sub="Barrowman" flush>
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Source</th>
                  <th>CNα (/rad)</th>
                  <th>Force</th>
                  <th>At</th>
                </tr>
              </thead>
              <tbody>
                {c.normal.breakdown.map((b, i) => {
                  const contrib = res.aero.contributions.find((x) => x.id === b.componentId && x.kind === b.kind);
                  return (
                    <tr key={i}>
                      <td>{b.label}</td>
                      <td>{contrib ? contrib.cna.toFixed(3) : '—'}</td>
                      <td>{U.f('force', b.F)}</td>
                      <td>{U.f('position', b.x)}</td>
                    </tr>
                  );
                })}
                <tr>
                  <td>
                    <strong>Total</strong>
                  </td>
                  <td>{res.aero.cna.toFixed(3)}</td>
                  <td>
                    <strong>{U.f('force', c.normal.total)}</strong>
                  </td>
                  <td>{U.f('position', c.normal.xcp)}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <table className="kv kv--pad">
            <tbody>
              <tr>
                <td>Reference area</td>
                <td>{U.f('area', res.layout.refArea)}</td>
              </tr>
              <tr>
                <td>Mass, CG</td>
                <td>
                  {U.f('mass', c.mass.mass)} at {U.f('position', c.mass.cg)}
                </td>
              </tr>
              <tr>
                <td>Pitch inertia about CG</td>
                <td>{U.f('massInertia', c.mass.Icg)}</td>
              </tr>
              <tr>
                <td>Lateral acceleration ΣN/m</td>
                <td>{U.f('acceleration', c.lateralAccel)}</td>
              </tr>
              <tr>
                <td>Pitch acceleration M/I</td>
                <td className="num">{c.pitchAccel.toFixed(1)} rad/s²</td>
              </tr>
            </tbody>
          </table>
        </Sheet>

        <Sheet title="Nakka two-force method" sub="RD_body Eq. 4–8" flush>
          {nakka ? (
            <table className="kv kv--pad">
              <tbody>
                <tr>
                  <td>Nose force N_N</td>
                  <td>{U.f('force', nakka.Nn)}</td>
                </tr>
                <tr>
                  <td>Fin force N_F</td>
                  <td>{U.f('force', nakka.Nf)}</td>
                </tr>
                <tr>
                  <td>x₁, nose CP to CG</td>
                  <td>{U.f('length', nakka.x1)}</td>
                </tr>
                <tr>
                  <td>x₂, CG to fin CP</td>
                  <td>{U.f('length', nakka.x2)}</td>
                </tr>
                <tr>
                  <td>w₁</td>
                  <td>{U.f('lineLoad', nakka.result.w1)}</td>
                </tr>
                <tr>
                  <td>w₂</td>
                  <td>{U.f('lineLoad', nakka.result.w2)}</td>
                </tr>
                <tr>
                  <td>Max moment, Nakka</td>
                  <td>
                    <strong>{U.f('moment', Math.abs(nakka.result.Mmax))}</strong> at {U.f('position', nakka.xNoseCp + nakka.result.xMmax)}
                  </td>
                </tr>
                <tr>
                  <td>Max moment, detailed</td>
                  <td>
                    <strong>{U.f('moment', Math.abs(c.peaks.moment))}</strong> at {U.f('position', c.peaks.momentAt)}
                  </td>
                </tr>
                <tr>
                  <td>Nakka / detailed</td>
                  <td className="num">{(Math.abs(nakka.result.Mmax) / Math.max(1e-9, Math.abs(c.peaks.moment))).toFixed(2)}</td>
                </tr>
              </tbody>
            </table>
          ) : (
            <p className="muted small" style={{ padding: 'var(--s3) var(--s4)', margin: 0 }}>
              {index === res.designIndex ? 'Needs a nose cone, a fin set and the CG between the nose CP and fin CP.' : 'Shown for the governing instant only.'}
            </p>
          )}
        </Sheet>
      </div>
      <div style={{ marginTop: 'var(--s4)' }}>
        <Warnings items={res.warnings} />
      </div>
    </div>
  );
}
