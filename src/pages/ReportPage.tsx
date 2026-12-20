import { CopyLinkButton } from '../components/AppChrome';
import { LoadsStack } from '../components/LoadsStack';
import { RocketProfileView } from '../components/RocketDrawing';
import { formatMargin, formatSF, StatusBadge, useElementWidth, useUnits } from '../components/ui';
import { FAILURE_MODE_LABEL } from '../core/structures';
import { G0 } from '../core/units';
import { downloadText, fileStem } from '../components/download';
import { latexReport } from '../core/latex';
import { useAnalysis, useStore, useSweep } from '../state/store';

export function ReportPage() {
  const res = useAnalysis();
  const rocket = useStore((s) => s.rocket);
  const flight = useStore((s) => s.flight);
  const settings = useStore((s) => s.settings);
  const U = useUnits();
  const [ref, width] = useElementWidth<HTMLDivElement>(900);
  const sweep = useSweep(res);
  const today = new Date().toLocaleDateString('en-CA'); // local date, YYYY-MM-DD

  if (!res.ok || !res.structure) {
    return (
      <div className="page">
        <h1>Report</h1>
        <p className="muted">Complete the airframe and flight inputs to generate a report.</p>
      </div>
    );
  }
  const S = res.structure;
  const c = res.cases[res.designIndex];
  const tubes = S.members.filter((m) => m.kind === 'tube');
  const h = res.history;
  const sfText = settings.structure.sfMode === 'nakka' ? '2.0 metals, 3.0 non-metals (Nakka)' : settings.structure.sfCustom.toFixed(2);
  const sourceText =
    flight.source === 'velocity'
      ? `Maximum velocity ${U.f('velocity', flight.velocity)} at ${U.f('altitude', flight.altitude)} above ground`
      : flight.source === 'q'
        ? `Dynamic pressure ${U.f('pressure', flight.q)} at Mach ${flight.mach.toFixed(2)}`
        : `Flight data: ${flight.csv?.fileName ?? 'none'} (${res.cases.length} instants of the ascent)`;

  return (
    <div className="page" ref={ref}>
      <div className="page-head no-print">
        <div>
          <h1>Report</h1>
        </div>
        <div className="row" style={{ gap: 'var(--s2)' }}>
          <CopyLinkButton />
          <button
            className="btn"
            type="button"
            onClick={() => downloadText(latexReport({ rocket, flight, settings, res, sweep, date: today }), `${fileStem(rocket.name)}-calculations.tex`, 'application/x-tex')}
          >
            Export LaTeX
          </button>
          <button className="btn btn--primary" type="button" onClick={() => window.print()}>
            Print or save as PDF
          </button>
        </div>
      </div>

      <div className="print-only report-print-title">
        <span>Airframe structural analysis</span>
        <span>Aerostructure Calculator, aerostructurecalculator.com</span>
      </div>
      <section className="sheet">
        <div className="table-wrap">
        <table className="data report-summary" style={{ fontSize: 'var(--fs-sm)' }}>
          <tbody>
            <tr>
              <td style={{ width: '50%' }}>
                <div className="muted small">Airframe</div>
                <div style={{ fontSize: 'var(--fs-lg)', fontWeight: 650, fontStretch: '82%' }}>{rocket.name}</div>
              </td>
              <td className="l">
                <div className="muted small">Date</div>
                {today}
              </td>
              <td className="l">
                <div className="muted small">Result</div>
                <StatusBadge status={S.status} /> <span className="num">min. margin {formatMargin(S.minMargin)}</span>
              </td>
            </tr>
            <tr>
              <td className="l wrap">
                <div className="muted small">Design condition</div>
                {sourceText}
              </td>
              <td className="l wrap">
                <div className="muted small">Factor of safety</div>
                {sfText}, on {settings.structure.allowable} strength
              </td>
              <td className="l wrap">
                <div className="muted small">Governing</div>
                {S.governing ? `${S.governing.name}, ${S.governing.mode.toLowerCase()}` : '—'}
              </td>
            </tr>
          </tbody>
        </table>
        </div>
      </section>

      <section className="sheet">
        <div className="sheet__head">
          <h2>1. Configuration</h2>
        </div>
        <div className="sheet__body">
          <RocketProfileView rocket={rocket} layout={res.layout} width={width - 80} cg={res.massLoaded.cg} cp={res.stabilityLoaded.cp} dimension formatLength={(m) => U.f('length', m)} maxHeight={200} />
          <div className="table-wrap">
          <table className="data" style={{ marginTop: 'var(--s3)' }}>
            <thead>
              <tr>
                <th>Length</th>
                <th>Diameter</th>
                <th>Mass loaded / burnout</th>
                <th>CG loaded / burnout</th>
                <th>CP (Barrowman)</th>
                <th>Static margin loaded / burnout</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>{U.f('length', res.layout.stackLength)}</td>
                <td>{U.f('length', res.layout.refDiameter)}</td>
                <td>
                  {U.f('mass', res.massLoaded.mass)} / {U.f('mass', res.massBurnout.mass)}
                </td>
                <td>
                  {U.f('position', res.massLoaded.cg)} / {U.f('position', res.massBurnout.cg)}
                </td>
                <td>{U.f('position', res.stabilityLoaded.cp)}</td>
                <td>
                  {res.stabilityLoaded.margin.toFixed(2)} / {res.stabilityBurnout.margin.toFixed(2)} cal
                </td>
              </tr>
            </tbody>
          </table>
          </div>
        </div>
      </section>

      <section className="sheet">
        <div className="sheet__head">
          <h2>2. Design condition and loads</h2>
          <span className="sub">{flight.source === 'csv' ? `Governing instant ${c.state.label}` : 'Single design point'}</span>
        </div>
        <div className="sheet__body">
          <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>Dynamic pressure</th>
                <th>Mach</th>
                <th>Angle of attack</th>
                <th>Axial acceleration</th>
                <th>Drag (Cd)</th>
                <th>Total normal force</th>
                <th>Max bending moment</th>
                <th>Max compression</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>{U.f('pressure', c.state.q)}</td>
                <td>{c.state.mach.toFixed(2)}</td>
                <td>{U.f('angle', c.state.alpha)}</td>
                <td>{(c.aSensed / G0).toFixed(1)} g</td>
                <td>
                  {U.f('force', c.drag)} ({c.cd.toFixed(2)})
                </td>
                <td>{U.f('force', c.normal.total)}</td>
                <td>
                  {U.f('moment', Math.abs(c.peaks.moment))} at {U.f('position', c.peaks.momentAt)}
                </td>
                <td>
                  {U.f('force', c.peaks.compression)} at {U.f('position', c.peaks.compressionAt)}
                </td>
              </tr>
            </tbody>
          </table>
          </div>
          {h && h.t.length > 0 && (
            <p className="small muted" style={{ marginTop: 'var(--s3)' }}>
              Flight: apogee {U.f('altitude', Math.max(...h.h))}, maximum velocity {U.f('velocity', h.v[h.maxVIndex])}, maximum q {U.f('pressure', h.q[h.maxQIndex])} at {h.t[h.maxQIndex].toFixed(2)} s, maximum acceleration {(h.aSensed[h.maxAccelIndex] / G0).toFixed(1)} g.
            </p>
          )}
          <div style={{ marginTop: 'var(--s3)' }}>
            <LoadsStack rocket={rocket} layout={res.layout} loads={c} nakka={res.nakka} showNakka={!!res.nakka} envelope={flight.source === 'csv' ? res.envelope : null} heights={{ shear: 120, moment: 160, axial: 120 }} />
          </div>
        </div>
      </section>

      <section className="sheet">
        <div className="sheet__head">
          <h2>3. Section checks</h2>
        </div>
        <div className="sheet__body sheet__body--flush table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>Section</th>
                <th className="l">Material</th>
                <th>OD × wall</th>
                <th>Max N</th>
                <th>Max M</th>
                <th>Peak stress</th>
                <th className="l">Governing</th>
                <th>SF</th>
                <th>Req.</th>
                <th>Margin</th>
                <th className="l">Status</th>
              </tr>
            </thead>
            <tbody>
              {S.members.map((m) => (
                <tr key={m.id}>
                  <td>{m.name}</td>
                  <td className="l">{m.material.name}</td>
                  <td>
                    {U.f('length', m.section.Do, { unit: false })} × {U.f('thickness', m.section.t)}
                  </td>
                  <td>{U.f('force', m.maxCompression)}</td>
                  <td>{U.f('moment', m.maxMoment)}</td>
                  <td>{U.f('stress', m.governing.stress.sigmaMax)}</td>
                  <td className="l">{FAILURE_MODE_LABEL[m.governing.mode]}</td>
                  <td>{formatSF(m.governing.sf)}</td>
                  <td>{m.sfRequired.toFixed(1)}</td>
                  <td>{formatMargin(m.governing.margin)}</td>
                  <td className="l">
                    <StatusBadge status={m.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="sheet">
        <div className="sheet__head">
          <h2>4. Joints</h2>
        </div>
        <div className="sheet__body sheet__body--flush table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>Joint</th>
                <th className="l">Carried by</th>
                <th>Moment</th>
                <th>SF</th>
                <th>Z / Z tube</th>
                <th className="l">Status</th>
              </tr>
            </thead>
            <tbody>
              {S.joints.map((j, i) => (
                <tr key={i}>
                  <td>
                    {j.fwdName} / {j.aftName}
                  </td>
                  <td className="l">{j.elementName}</td>
                  <td>{U.f('moment', Math.abs(j.M))}</td>
                  <td>{j.elementKind === 'none' || j.elementKind === 'bonded' ? '—' : formatSF(j.sfStrength)}</td>
                  <td>{j.elementKind === 'none' || !Number.isFinite(j.zRatio) ? '—' : `${(j.zRatio * 100).toFixed(0)} %`}</td>
                  <td className="l">
                    <StatusBadge status={j.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {S.flutter.length > 0 && (
        <section className="sheet">
          <div className="sheet__head">
            <h2>5. Fin flutter</h2>
            <span className="sub">NACA TN 4197, required flutter speed ≥ {(settings.structure.flutterFactor ?? 1.15).toFixed(2)} × flight speed</span>
          </div>
          <div className="sheet__body sheet__body--flush table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Fin set</th>
                  <th className="l">Material</th>
                  <th>G</th>
                  <th>t / c</th>
                  <th>AR</th>
                  <th>λ</th>
                  <th>Flight speed</th>
                  <th>Flutter speed</th>
                  <th>Ratio</th>
                  <th>Margin</th>
                  <th className="l">Status</th>
                </tr>
              </thead>
              <tbody>
                {S.flutter.map((f) => (
                  <tr key={f.id}>
                    <td>{f.name}</td>
                    <td className="l cell-wrap">{f.materialName}</td>
                    <td>{U.f('modulus', f.G)}</td>
                    <td>{f.ratios.tOverC.toFixed(4)}</td>
                    <td>{f.ratios.AR.toFixed(2)}</td>
                    <td>{f.ratios.lambda.toFixed(2)}</td>
                    <td>{f.velocity !== null ? U.f('velocity', f.velocity) : `Mach ${f.mach.toFixed(2)}`}</td>
                    <td>{f.flutterVelocity !== null ? U.f('velocity', f.flutterVelocity) : `Mach ${f.flutterMach.toFixed(2)}`}</td>
                    <td>{f.ratio.toFixed(2)}</td>
                    <td>{formatMargin(f.margin)}</td>
                    <td className="l">
                      <StatusBadge status={f.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <section className="sheet">
        <div className="sheet__head">
          <h2>{S.flutter.length > 0 ? 6 : 5}. Proof test and sizing</h2>
          <span className="sub">Proof factor {settings.structure.proofFactor.toFixed(2)} × limit</span>
        </div>
        <div className="sheet__body sheet__body--flush table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>Tube</th>
                <th>Equivalent axial, limit</th>
                <th>Axial proof load</th>
                <th>Moment, proof</th>
                <th>3-point bend load (span)</th>
                <th>4-point bend load</th>
                <th>Min. wall for SF</th>
              </tr>
            </thead>
            <tbody>
              {tubes.map((m) => (
                <tr key={m.id}>
                  <td>{m.name}</td>
                  <td>{U.f('force', m.proof?.peq)}</td>
                  <td>
                    <strong>{U.f('force', m.proof?.proofLoad)}</strong>
                  </td>
                  <td>{U.f('moment', m.proof?.mProof)}</td>
                  <td>
                    {U.f('force', m.proof?.f3pt)} ({U.f('length', m.proof?.span)})
                  </td>
                  <td>{U.f('force', m.proof?.f4pt)}</td>
                  <td>{m.tMin !== null ? U.f('thickness', m.tMin) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="sheet">
        <div className="sheet__head">
          <h2>{S.flutter.length > 0 ? 7 : 6}. Method and assumptions</h2>
        </div>
        <div className="sheet__body small">
          <ul style={{ paddingLeft: 18, margin: 0 }}>
            <li>Normal force by the Barrowman method (Nakka, Appendix B), nose distributed by slender-body theory{settings.aero.bodyLift ? ', with Galejs body lift' : ''}{settings.aero.compressibility ? '. Fin lift: subsonic compressibility to Mach 0.9, linearised supersonic (Ackeret) theory from Mach 1.5 with the CP at mid-MAC, blended between' : ''}.</li>
            <li>Inertia relief on the actual mass distribution: lateral and pitch acceleration of the free rocket (Nakka, RD_body Fig. 2–3). Nakka's two-force hand method is shown for comparison.</li>
            <li>Axial force from drag ({settings.dragDistribution === 'nose' ? 'all applied at the nose, conservative' : 'spread by wetted area'}) and inertia under the sensed acceleration; thrust at the motor's aft end.</li>
            <li>Stress f = N/A + M/Z against {settings.structure.allowable} strength. Shell buckling by NASA SP-8007 with R_c + R_b ≤ 1; Euler column buckling over each tube's length.</li>
            <li>Joints: the coupler or nose shoulder carries the full moment at the joint plane. Coupler section modulus should at least equal the tube's (Nakka).</li>
            <li>Fin flutter by NACA TN 4197 (Martin): flutter speed from panel aspect ratio, taper, thickness ratio, in-plane shear modulus and local pressure, worst flight state per fin set.</li>
            <li>Material properties are typical values; composite and paper tubes must be verified by coupon or proof test.</li>
          </ul>
          {res.warnings.length > 0 && (
            <>
              <h4 style={{ margin: 'var(--s3) 0 var(--s2)' }}>Warnings</h4>
              <ul style={{ paddingLeft: 18, margin: 0 }}>
                {res.warnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </>
          )}
          <p className="footnote">Generated by Aerostructure Calculator. Primary reference: R. Nakka, Experimental Rocketry Web Site, nakka-rocketry.net.</p>
        </div>
      </section>
    </div>
  );
}
