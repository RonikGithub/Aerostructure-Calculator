import type { FlutterCheck } from '../core/flutter';
import { DEFAULT_FLUTTER_FACTOR } from '../core/flutter';
import type { JointCheck, MemberCheck } from '../core/structures';
import { FAILURE_MODE_LABEL } from '../core/structures';
import { alignedMargin, Plot } from '../components/Plot';
import { useState } from 'react';
import { ProofTestDrawings } from '../components/ProofTestDrawing';
import { RocketStrip } from '../components/RocketDrawing';
import { formatMargin, formatSF, NumberInput, Segmented, Sheet, StatusBadge, StatusIcon, Tex, UStat, useElementWidth, useUnits, Warnings } from '../components/ui';
import { useAnalysis, useStore } from '../state/store';
import { JointFixButtons } from '../components/JointFixButtons';
import { layoutRocket } from '../core/geometry';

function SettingsBar() {
  const s = useStore((st) => st.settings.structure);
  const set = useStore((st) => st.setStructureSettings);
  return (
    <section className="sheet" style={{ padding: 'var(--s3) var(--s4)' }}>
      <div className="row" style={{ gap: 'var(--s5)', alignItems: 'flex-end' }}>
        <div className="field">
          <span className="field__label">Required factor of safety</span>
          <Segmented
            label="Factor of safety policy"
            value={s.sfMode}
            options={[
              { value: 'nakka', label: 'Nakka: 2 metals, 3 non-metals' },
              { value: 'custom', label: 'Custom' },
            ]}
            onChange={(v) => set({ sfMode: v })}
          />
        </div>
        {s.sfMode === 'custom' && (
          <div className="field" style={{ width: 90 }}>
            <span className="field__label">SF</span>
            <NumberInput value={s.sfCustom} min={1} max={10} onChange={(v) => set({ sfCustom: v })} />
          </div>
        )}
        <div className="field">
          <span className="field__label">Allowable stress</span>
          <Segmented
            label="Allowable stress basis"
            value={s.allowable}
            options={[
              { value: 'yield', label: 'Yield (conservative)' },
              { value: 'ultimate', label: 'Ultimate' },
            ]}
            onChange={(v) => set({ allowable: v })}
          />
        </div>
        <div className="field" style={{ width: 110 }}>
          <span className="field__label">Proof factor</span>
          <NumberInput value={s.proofFactor} min={1} max={3} onChange={(v) => set({ proofFactor: v })} />
        </div>
        <div className="field" style={{ width: 110 }}>
          <span className="field__label">Flutter factor</span>
          <NumberInput value={s.flutterFactor ?? DEFAULT_FLUTTER_FACTOR} min={1} max={3} onChange={(v) => set({ flutterFactor: v })} />
        </div>
      </div>
    </section>
  );
}

function MemberDetail({ m }: { m: MemberCheck }) {
  const U = useUnits();
  const g = m.governing;
  const sp = g.stress;
  const b = m.buckling;
  const st = (v: number) => U.f('stress', v);
  return (
    <div style={{ padding: 'var(--s3) var(--s4)', borderTop: '1px solid var(--rule)' }}>
      <h4 style={{ marginBottom: 'var(--s2)' }}>
        {m.name}: {FAILURE_MODE_LABEL[g.mode].toLowerCase()} governs, SF {formatSF(g.sf)}
      </h4>
      <div className="grid grid--2">
        <div>
          <table className="kv">
            <tbody>
              <tr>
                <td>Station, load case</td>
                <td>
                  {U.f('position', g.x)}, {g.caseLabel}
                </td>
              </tr>
              <tr>
                <td>Axial force N (compression +)</td>
                <td>{U.f('force', g.N)}</td>
              </tr>
              <tr>
                <td>Bending moment M</td>
                <td>{U.f('moment', Math.abs(g.M))}</td>
              </tr>
              <tr>
                <td>Area A, section modulus Z</td>
                <td>
                  {U.f('area', m.section.A)}, {U.f('sectionModulus', m.section.Z)}
                </td>
              </tr>
              <tr>
                <td>
                  <Tex>{String.raw`f_c = N/A`}</Tex>
                </td>
                <td>{st(sp.sigmaAxial)}</td>
              </tr>
              <tr>
                <td>
                  <Tex>{String.raw`f_b = M/Z`}</Tex>
                </td>
                <td>{st(sp.sigmaBending)}</td>
              </tr>
              <tr>
                <td>
                  <Tex>{String.raw`f_{total} = f_c + f_b`}</Tex>
                </td>
                <td>
                  <strong>{st(sp.sigmaMax)}</strong>
                </td>
              </tr>
              <tr>
                <td>Allowable S ({m.material.name})</td>
                <td>{st(m.allowable)}</td>
              </tr>
              <tr>
                <td>
                  Strength <Tex>{String.raw`SF = S / f_{total}`}</Tex>
                </td>
                <td>{formatSF(m.sfStrength)}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <div>
          {b ? (
            <>
              <table className="kv">
                <tbody>
                  <tr>
                    <td>R/t (mean radius)</td>
                    <td>{b.Rt.toFixed(1)}</td>
                  </tr>
                  <tr>
                    <td>
                      <Tex>{String.raw`\phi = \tfrac{1}{16}\sqrt{R/t}`}</Tex>
                    </td>
                    <td>{b.phi.toFixed(3)}</td>
                  </tr>
                  <tr>
                    <td>Knockdown γ, axial / bending</td>
                    <td>
                      {b.gammaAxial.toFixed(3)} / {b.gammaBending.toFixed(3)}
                    </td>
                  </tr>
                  <tr>
                    <td>
                      <Tex>{String.raw`\sigma_{cl} = \frac{E\,t}{R\sqrt{3(1-\nu^2)}}`}</Tex>
                    </td>
                    <td>{st(b.sigmaClassical)}</td>
                  </tr>
                  <tr>
                    <td>σ_cr axial / bending</td>
                    <td>
                      {st(b.sigmaCrAxial)} / {st(b.sigmaCrBending)}
                    </td>
                  </tr>
                  <tr>
                    <td>
                      <Tex>{String.raw`R_c + R_b = \frac{f_c}{\sigma_{cr,c}} + \frac{f_b}{\sigma_{cr,b}}`}</Tex>
                    </td>
                    <td>{(sp.Rc + sp.Rb).toFixed(4)}</td>
                  </tr>
                  <tr>
                    <td>
                      Shell <Tex>{String.raw`SF = 1/(R_c + R_b)`}</Tex>
                    </td>
                    <td>{formatSF(m.sfBuckling)}</td>
                  </tr>
                  <tr>
                    <td>
                      Euler <Tex>{String.raw`P_{cr} = \pi^2 E I / L^2`}</Tex>
                    </td>
                    <td>{U.f('force', m.eulerLoad)}</td>
                  </tr>
                  <tr>
                    <td>Column SF = P_cr / N_max</td>
                    <td>{formatSF(m.sfColumn)}</td>
                  </tr>
                </tbody>
              </table>
            </>
          ) : (
            <p className="muted small">No shell buckling check for the nose cone.</p>
          )}
        </div>
      </div>
      {m.notes.length > 0 && <div className="small muted" style={{ marginTop: 'var(--s2)' }}>{m.notes.join(' ')}</div>}
    </div>
  );
}

function ProofSetup({ tubes, proofFactor }: { tubes: MemberCheck[]; proofFactor: number }) {
  const [id, setId] = useState<string>(tubes[0]?.id ?? '');
  const m = tubes.find((t) => t.id === id) ?? tubes[0];
  if (!m) return null;
  return (
    <details className="details" style={{ borderTop: '1px solid var(--rule)' }}>
      <summary style={{ padding: '0 var(--s4)' }}>Test setup drawings</summary>
      <div style={{ padding: '0 var(--s4) var(--s4)' }}>
        {tubes.length > 1 && (
          <div style={{ marginBottom: 'var(--s3)' }}>
            <Segmented label="Tube" value={m.id} options={tubes.map((t) => ({ value: t.id, label: t.name }))} onChange={setId} />
          </div>
        )}
        <ProofTestDrawings m={m} proofFactor={proofFactor} />
        <p className="footnote">Schematic, not to scale. Span = tube length, supports at the tube ends. Load slowly to the proof value and hold.</p>
      </div>
    </details>
  );
}

function JointRow({ j }: { j: JointCheck }) {
  const U = useUnits();
  const rocket = useStore((s) => s.rocket);
  const setBonded = useStore((s) => s.setBonded);
  const layoutJoint = j.elementKind === 'bonded' ? layoutRocket(rocket).joints.find((k) => Math.abs(k.x - j.x) < 1e-9) : undefined;
  return (
    <tr>
      <td>
        {j.fwdName} / {j.aftName}
        <div className="muted small">at {U.f('position', j.x)}</div>
      </td>
      <td className="l">{j.elementName}</td>
      <td>{U.f('moment', Math.abs(j.M))}</td>
      <td>{j.elementKind === 'none' || j.elementKind === 'bonded' ? '—' : formatSF(j.sfStrength)}</td>
      <td>{j.elementKind === 'none' || !Number.isFinite(j.zRatio) ? '—' : `${(j.zRatio * 100).toFixed(0)} %`}</td>
      <td>{j.tRecommended > 0 && j.elementKind !== 'bonded' ? U.f('thickness', j.tRecommended) : '—'}</td>
      <td>{j.elementKind === 'coupler' ? `${j.lengthCal.toFixed(1)} cal` : '—'}</td>
      <td className="l" title={j.notes.join(' ')}>
        <StatusBadge status={j.status} />
        {j.notes.length > 0 && <div className="muted small">{j.notes.join(' ')}</div>}
        {j.elementKind === 'none' && (
          <div className="no-print" style={{ marginTop: 4 }}>
            <JointFixButtons rocket={rocket} fwdName={j.fwdName} x={j.x} />
          </div>
        )}
        {layoutJoint && (
          <div className="no-print" style={{ marginTop: 4 }}>
            <button type="button" className="btn btn--sm" onClick={() => setBonded(layoutJoint.fwd.c.id, false)}>
              Unbond
            </button>
          </div>
        )}
      </td>
    </tr>
  );
}

function FlutterRow({ f }: { f: FlutterCheck }) {
  const U = useUnits();
  return (
    <tr>
      <td>{f.name}</td>
      <td className="l cell-wrap">{f.materialName}</td>
      <td>{U.f('modulus', f.G)}</td>
      <td>{f.ratios.tOverC.toFixed(4)}</td>
      <td>{f.ratios.AR.toFixed(2)}</td>
      <td>{f.ratios.lambda.toFixed(2)}</td>
      <td>{f.velocity !== null ? U.f('velocity', f.velocity) : `Mach ${f.mach.toFixed(2)}`}</td>
      <td>{f.flutterVelocity !== null ? U.f('velocity', f.flutterVelocity) : `Mach ${f.flutterMach.toFixed(2)}`}</td>
      <td>{f.ratio.toFixed(2)}</td>
      <td>
        <strong>{formatMargin(f.margin)}</strong>
      </td>
      <td className="l">
        <StatusBadge status={f.status} />
      </td>
    </tr>
  );
}

export function StructurePage() {
  const res = useAnalysis();
  const rocket = useStore((s) => s.rocket);
  const proofFactor = useStore((s) => s.settings.structure.proofFactor);
  const flutterFactor = useStore((s) => s.settings.structure.flutterFactor);
  const U = useUnits();
  const [ref, width] = useElementWidth<HTMLDivElement>(900);

  if (!res.ok || !res.structure) {
    return (
      <div className="page">
        <div className="page-head">
          <h1>Structure</h1>
        </div>
        <Warnings items={res.warnings} />
      </div>
    );
  }
  const S = res.structure;
  const tubes = S.members.filter((m) => m.kind === 'tube');
  const xs = S.profile.x;
  const dx = (v: number) => U.d('position', v);
  const xDomainSI: [number, number] = [xs[0], xs[xs.length - 1]];
  const xDomain: [number, number] = [dx(xDomainSI[0]), dx(xDomainSI[1])];

  const peqMax = Math.max(0, ...tubes.map((m) => m.proof?.proofLoad ?? 0));
  const f3Max = Math.max(0, ...tubes.map((m) => m.proof?.f3pt ?? 0));
  const tMinMax = Math.max(0, ...tubes.map((m) => m.tMin ?? 0));
  const statusWord = S.status === 'pass' ? 'Pass' : S.status === 'caution' ? 'Pass, see joints' : 'Fail';
  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Structure</h1>
        </div>
      </div>

      <SettingsBar />

      <section className="sheet">
        <div className="stats">
          <div className="stat">
            <div className="stat__label">Lowest margin</div>
            <div className="stat__value">{formatMargin(S.minMargin)}</div>
            <div className="stat__sub">{S.governing ? `${S.governing.name}, ${S.governing.mode.toLowerCase()}` : '—'}</div>
          </div>
          <div className="stat">
            <div className="stat__label">Status</div>
            <div className="stat__value">
              <span className={`status status--${S.status}`} style={{ fontSize: 'inherit' }}>
                <StatusIcon status={S.status} size={16} /> {statusWord}
              </span>
            </div>
          </div>
          <UStat label="Min. wall needed" text={U.f('thickness', tMinMax)} sub="for the required SF" />
          <UStat label="Axial proof load" text={U.f('force', peqMax)} sub={`limit × ${proofFactor.toFixed(2)}, worst tube`} />
          <UStat label="3-point bend load" text={U.f('force', f3Max)} sub="proof moment, worst tube" />
        </div>
      </section>

      <Sheet title="Allowance used" sub="100 % = at the required SF">
        <div ref={ref}>
          <RocketStrip rocket={rocket} layout={res.layout} width={width} margin={alignedMargin(width)} xDomain={xDomainSI} />
          <Plot
            width={width}
            height={170}
            series={[
              { id: 'us', label: 'Strength, N/A + M/Z', x: xs.map(dx), y: S.profile.utilStrength.map((v) => v * 100), color: 'var(--series-1)' },
              { id: 'ub', label: 'Shell buckling, SP-8007', x: xs.map(dx), y: S.profile.utilBuckling.map((v) => v * 100), color: 'var(--series-2)' },
            ]}
            xDomain={xDomain}
            includeZero
            refLines={[{ y: 100, label: 'Limit', color: 'var(--ink-2)' }]}
            yLabel="Allowance used (%)"
            xLabel={`Station from nose tip (${U.u('position')})`}
            valueFormat={(v) => `${v.toFixed(1)} %`}
            hoverTitle={(x) => `x = ${U.f('position', U.s('position', x))}`}
            markers={res.layout.joints.filter((j) => !j.bonded).map((j) => ({ x: dx(j.x) }))}
            legend
            ariaLabel="Share of the allowance used along the airframe"
          />
        </div>
      </Sheet>

      <Sheet title="Sections" flush>
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>Section</th>
                <th>OD × wall</th>
                <th>D/t</th>
                <th className="l">Governs</th>
                <th>SF strength</th>
                <th>SF shell</th>
                <th>SF column</th>
                <th>SF req.</th>
                <th>Margin</th>
                <th className="l">Status</th>
              </tr>
            </thead>
            <tbody>
              {S.members.map((m) => (
                <tr key={m.id}>
                  <td>{m.name}</td>
                  <td>
                    {U.f('length', m.section.Do, { unit: false })} × {U.f('thickness', m.section.t)}
                  </td>
                  <td>{m.Dt.toFixed(0)}</td>
                  <td className="l">{FAILURE_MODE_LABEL[m.governing.mode]}</td>
                  <td>{formatSF(m.sfStrength)}</td>
                  <td>{m.kind === 'tube' ? formatSF(m.sfBuckling) : '—'}</td>
                  <td>{m.kind === 'tube' ? formatSF(m.sfColumn) : '—'}</td>
                  <td>{m.sfRequired.toFixed(1)}</td>
                  <td>
                    <strong>{formatMargin(m.governing.margin)}</strong>
                  </td>
                  <td className="l">
                    <StatusBadge status={m.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <details className="details" style={{ borderTop: '1px solid var(--rule)' }}>
          <summary style={{ padding: '0 var(--s4)' }}>Hand calculation per section</summary>
          {S.members.map((m) => (
            <MemberDetail key={m.id} m={m} />
          ))}
        </details>
      </Sheet>

      <Sheet title="Joints" sub="Coupler carries the full moment" flush>
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>Joint</th>
                <th className="l">Carried by</th>
                <th>Moment</th>
                <th>SF</th>
                <th>Z / Z tube</th>
                <th>Wall for equal Z</th>
                <th>Length</th>
                <th className="l">Status</th>
              </tr>
            </thead>
            <tbody>
              {S.joints.map((j, i) => (
                <JointRow key={i} j={j} />
              ))}
              {S.joints.length === 0 && (
                <tr>
                  <td colSpan={8} className="muted">
                    No joints: the airframe is a single section.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Sheet>

      {S.flutter.length > 0 && (
        <Sheet title="Fin flutter" sub={`NACA TN 4197, flutter speed ≥ ${(flutterFactor ?? DEFAULT_FLUTTER_FACTOR).toFixed(2)} × flight speed`} flush>
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Fin set</th>
                  <th className="l">Material</th>
                  <th>Shear modulus G</th>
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
                  <FlutterRow key={f.id} f={f} />
                ))}
              </tbody>
            </table>
          </div>
        </Sheet>
      )}

      <Sheet title="Sizing and proof test" sub={`Proof = limit × ${proofFactor.toFixed(2)}`} flush>
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>Tube</th>
                <th>Wall</th>
                <th>Min. wall</th>
                <th title="P_eq = N + 2M/R">Equivalent axial (limit)</th>
                <th>Axial proof load</th>
                <th>Proof moment</th>
                <th title="F = 4M/L">3-point bend load (span)</th>
              </tr>
            </thead>
            <tbody>
              {tubes.map((m) => (
                <tr key={m.id}>
                  <td>{m.name}</td>
                  <td>{U.f('thickness', m.section.t)}</td>
                  <td>{m.tMin !== null ? U.f('thickness', m.tMin) : 'Not achievable'}</td>
                  <td>{U.f('force', m.proof?.peq)}</td>
                  <td>
                    <strong>{U.f('force', m.proof?.proofLoad)}</strong>
                  </td>
                  <td>{U.f('moment', m.proof?.mProof)}</td>
                  <td>
                    {U.f('force', m.proof?.f3pt)} ({U.f('length', m.proof?.span)})
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <ProofSetup tubes={tubes.filter((t) => t.proof)} proofFactor={proofFactor} />
      </Sheet>
    </div>
  );
}
