import { useMemo, useState } from 'react';
import { fileStem } from '../components/download';
import type { FigureSize } from '../components/PaperFigure';
import { PaperFigure } from '../components/PaperFigure';
import { formatMargin, NumberInput, QtyInput, Segmented, Sheet, useUnits, Warnings } from '../components/ui';
import { sweepFigures } from '../core/figures';
import { useAnalysis, useStore, useSweep } from '../state/store';

const DEG = Math.PI / 180;

function SweepBar({ size, setSize }: { size: FigureSize; setSize: (s: FigureSize) => void }) {
  const sw = useStore((s) => s.sweep);
  const set = useStore((s) => s.setSweep);
  return (
    <section className="sheet" style={{ padding: 'var(--s3) var(--s4)' }}>
      <div className="row" style={{ gap: 'var(--s5)', alignItems: 'flex-end', flexWrap: 'wrap' }}>
        <div className="field" style={{ width: 120 }}>
          <span className="field__label">α from</span>
          <QtyInput kind="angle" value={sw.alphaMin} min={0} max={sw.alphaMax - 0.01 * DEG} onChange={(v) => set({ alphaMin: v })} ariaLabel="Lowest angle of attack" />
        </div>
        <div className="field" style={{ width: 120 }}>
          <span className="field__label">α to</span>
          <QtyInput kind="angle" value={sw.alphaMax} min={sw.alphaMin + 0.01 * DEG} max={60 * DEG} onChange={(v) => set({ alphaMax: v })} ariaLabel="Highest angle of attack" />
        </div>
        <div className="field" style={{ width: 90 }}>
          <span className="field__label">Points</span>
          <NumberInput value={sw.points} min={3} max={200} step={1} onChange={(v) => set({ points: Math.round(v) })} />
        </div>
        <div className="field">
          <span className="field__label">Figure width</span>
          <Segmented
            label="Figure width"
            value={size}
            options={[
              { value: 'single', label: 'Single column (3.5 in)' },
              { value: 'double', label: 'Double column (7.2 in)' },
            ]}
            onChange={setSize}
          />
        </div>
      </div>
    </section>
  );
}

export function SweepPage() {
  const res = useAnalysis();
  const sw = useSweep(res);
  const U = useUnits();
  const rocketName = useStore((s) => s.rocket.name);
  const proofFactor = useStore((s) => s.settings.structure.proofFactor);
  const [size, setSize] = useState<FigureSize>('single');
  const figs = useMemo(() => (sw ? sweepFigures(sw, U.system, proofFactor) : []), [sw, U.system, proofFactor]);

  if (!sw) {
    return (
      <div className="page">
        <div className="page-head">
          <h1>AoA sweep</h1>
        </div>
        <Warnings items={res.warnings} />
      </div>
    );
  }
  const b = sw.base;
  const S = res.structure;
  const unjoined = S ? S.joints.filter((j) => j.elementKind === 'none') : [];
  const designMargin = S
    ? Math.min(...S.members.map((m) => m.governing.margin), ...S.joints.filter((j) => j.elementKind !== 'none').map((j) => j.margin))
    : NaN;
  const stem = fileStem(rocketName);
  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>AoA sweep</h1>
        </div>
      </div>

      <SweepBar size={size} setSize={setSize} />
      <Warnings items={unjoined.length ? [`${unjoined.length} joint${unjoined.length > 1 ? 's have' : ' has'} no coupler or shoulder and ${unjoined.length > 1 ? 'are' : 'is'} left out of the sweep.`] : []} />

      <section className="sheet">
        <div className="stats">
          <div className="stat">
            <div className="stat__label">Allowable α</div>
            <div className="stat__value">{sw.alphaAllowable === null ? `> ${U.f('angle', sw.alpha[sw.alpha.length - 1])}` : U.f('angle', sw.alphaAllowable)}</div>
            <div className="stat__sub">{sw.allowableBy ? `zero margin: ${sw.allowableBy}` : 'no section reaches zero margin'}</div>
          </div>
          <div className="stat">
            <div className="stat__label">Design α</div>
            <div className="stat__value">{U.f('angle', b.alpha)}</div>
            <div className="stat__sub">lowest margin {formatMargin(designMargin)}</div>
          </div>
          <div className="stat">
            <div className="stat__label">Dynamic pressure</div>
            <div className="stat__value">{U.f('pressure', b.q)}</div>
            <div className="stat__sub">
              Mach {b.mach.toFixed(2)}, {b.label}
            </div>
          </div>
          <div className="stat">
            <div className="stat__label">Peak moment at allowable α</div>
            <div className="stat__value">{sw.atAllowable ? U.f('moment', sw.atAllowable.peakMoment) : '—'}</div>
            <div className="stat__sub">{sw.atAllowable ? `equivalent axial ${U.f('force', sw.atAllowable.peakPeq)}` : 'detailed method'}</div>
          </div>
        </div>
      </section>

      <Sheet title="Figures" sub="Flight state of the governing instant, α varied">
        <div className={`paper-figs${size === 'double' ? ' paper-figs--double' : ''}`}>
          {figs.map((f) => (
            <PaperFigure key={f.id} spec={f} size={size} fileStem={stem} />
          ))}
        </div>
      </Sheet>

      <Sheet title="Sweep table" flush>
        <div style={{ maxHeight: 360, overflow: 'auto' }}>
          <table className="data">
            <thead>
              <tr>
                <th>α</th>
                <th>Normal force</th>
                <th>Peak moment</th>
                <th>Nakka M<sub>max</sub></th>
                <th>Equivalent axial</th>
                <th>Lowest margin</th>
                <th>Governs</th>
              </tr>
            </thead>
            <tbody>
              {sw.alpha.map((a, i) => (
                <tr key={i}>
                  <td className="num">{U.f('angle', a)}</td>
                  <td className="num">{U.f('force', sw.normalForce[i])}</td>
                  <td className="num">{U.f('moment', sw.peakMoment[i])}</td>
                  <td className="num">{Number.isFinite(sw.nakkaMoment[i]) ? U.f('moment', sw.nakkaMoment[i]) : '—'}</td>
                  <td className="num">{U.f('force', sw.peakPeq[i])}</td>
                  <td className="num">{formatMargin(sw.minMargin[i])}</td>
                  <td>{sw.governing[i]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Sheet>
    </div>
  );
}
