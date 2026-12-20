import { useState } from 'react';
import type { Envelope, NakkaComparison } from '../core/analysis';
import type { Deflection } from '../core/deflection';
import type { Layout } from '../core/geometry';
import type { StationLoads } from '../core/loads';
import type { Rocket } from '../core/model';
import type { PlotSeries } from './Plot';
import { alignedMargin, Plot } from './Plot';
import { LoadDiagram } from './RocketDrawing';
import { useElementWidth, useUnits } from './ui';

export type DiagramKind = 'shear' | 'moment' | 'axial';

interface Props {
  rocket: Rocket;
  layout: Layout;
  loads: StationLoads;
  nakka?: NakkaComparison | null;
  showNakka?: boolean;
  envelope?: Envelope | null;
  diagrams?: DiagramKind[];
  showFreeBody?: boolean;
  heights?: Partial<Record<DiagramKind, number>>;
  /** Elastic deflection to draw, exaggerated, on the free-body diagram. */
  deflection?: Deflection | null;
}

/** Exaggeration (1, 2 or 5 × 10ⁿ) that draws the peak deflection about `px` pixels. */
function exaggeration(maxAbs: number, k: number, px = 16): number {
  if (!(maxAbs > 0) || !(k > 0)) return 1;
  const raw = px / (maxAbs * k);
  const e = Math.pow(10, Math.floor(Math.log10(raw)));
  const m = raw / e;
  return (m >= 5 ? 5 : m >= 2 ? 2 : 1) * e;
}

/**
 * The rocket free-body diagram with shear, bending-moment and axial-force
 * diagrams underneath, all on one horizontal scale with a shared crosshair.
 */
export function LoadsStack({ rocket, layout, loads, nakka, showNakka, envelope, diagrams = ['shear', 'moment', 'axial'], showFreeBody = true, heights = {}, deflection }: Props) {
  const [ref, width] = useElementWidth<HTMLDivElement>(900);
  const ALIGNED_MARGIN = alignedMargin(width);
  const [hoverSI, setHoverSI] = useState<number | null>(null);
  const U = useUnits();
  const xs = loads.x;
  const xDomainSI: [number, number] = [xs[0], xs[xs.length - 1]];
  const dx = (v: number) => U.d('position', v);
  const xDomain: [number, number] = [dx(xDomainSI[0]), dx(xDomainSI[1])];
  const xDisp = xs.map(dx);
  const hover = hoverSI === null ? null : dx(hoverSI);
  const setHover = (x: number | null) => setHoverSI(x === null ? null : U.s('position', x));
  const markers = layout.joints.filter((j) => !j.bonded).map((j) => ({ x: dx(j.x) }));
  const posLabel = `Station from nose tip (${U.u('position')})`;
  const hoverTitle = (x: number) => `x = ${U.f('position', U.s('position', x))}`;

  const series = (kind: DiagramKind): { s: PlotSeries[]; unitKind: 'force' | 'moment'; label: string; peak?: { x: number; y: number } } => {
    const color = 'var(--series-1)';
    if (kind === 'shear') {
      const y = loads.shear.map((v) => U.d('force', v));
      const s: PlotSeries[] = [{ id: 'V', label: 'Shear V(x)', x: xDisp, y, color, kind: 'area' }];
      if (envelope) {
        s.push({ id: 'Vmax', label: 'Envelope', x: xDisp, y: envelope.shearMax.map((v) => U.d('force', v)), color: 'var(--ink-3)', dashed: true, width: 1, silent: true });
        s.push({ id: 'Vmin', label: 'Envelope', x: xDisp, y: envelope.shearMin.map((v) => U.d('force', v)), color: 'var(--ink-3)', dashed: true, width: 1, silent: true });
      }
      return { s, unitKind: 'force', label: `Shear force (${U.u('force')})`, peak: { x: dx(loads.peaks.shearAt), y: U.d('force', loads.peaks.shear) } };
    }
    if (kind === 'moment') {
      const y = loads.moment.map((v) => U.d('moment', v));
      const s: PlotSeries[] = [{ id: 'M', label: 'Detailed method', x: xDisp, y, color, kind: 'area' }];
      if (showNakka && nakka) {
        const n = 160;
        const nx: number[] = [];
        const ny: number[] = [];
        for (let i = 0; i <= n; i++) {
          const xi = (nakka.result.L * i) / n;
          nx.push(dx(nakka.xNoseCp + xi));
          ny.push(U.d('moment', nakka.result.moment(xi)));
        }
        s.push({ id: 'Mn', label: "Nakka two-force method", x: nx, y: ny, color: 'var(--series-2)', dashed: true });
      }
      if (envelope) {
        s.push({ id: 'Mmax', label: 'Envelope', x: xDisp, y: envelope.momentMax.map((v) => U.d('moment', v)), color: 'var(--ink-3)', dashed: true, width: 1, silent: true });
        s.push({ id: 'Mmin', label: 'Envelope', x: xDisp, y: envelope.momentMin.map((v) => U.d('moment', v)), color: 'var(--ink-3)', dashed: true, width: 1, silent: true });
      }
      return { s, unitKind: 'moment', label: `Bending moment (${U.u('moment')})`, peak: { x: dx(loads.peaks.momentAt), y: U.d('moment', loads.peaks.moment) } };
    }
    const y = loads.axial.map((v) => U.d('force', v));
    const s: PlotSeries[] = [{ id: 'N', label: 'Axial force (compression +)', x: xDisp, y, color, kind: 'area' }];
    if (envelope) {
      s.push({ id: 'Nmax', label: 'Envelope', x: xDisp, y: envelope.axialMax.map((v) => U.d('force', v)), color: 'var(--ink-3)', dashed: true, width: 1, silent: true });
      s.push({ id: 'Nmin', label: 'Envelope', x: xDisp, y: envelope.axialMin.map((v) => U.d('force', v)), color: 'var(--ink-3)', dashed: true, width: 1, silent: true });
    }
    return { s, unitKind: 'force', label: width < 560 || (heights.axial ?? defaultH.axial) < 150 ? `Compression + (${U.u('force')})` : `Axial force, compression + (${U.u('force')})`, peak: { x: dx(loads.peaks.compressionAt), y: U.d('force', loads.peaks.compression) } };
  };

  const title: Record<DiagramKind, string> = { shear: 'Shear force diagram', moment: 'Bending moment diagram', axial: 'Axial force diagram' };
  const defaultH: Record<DiagramKind, number> = { shear: 115, moment: 150, axial: 115 };
  const kPx = (width - ALIGNED_MARGIN.l - ALIGNED_MARGIN.r) / (xDomainSI[1] - xDomainSI[0]);
  const deformed = deflection && deflection.maxAbs > 0 ? { d: deflection, scale: exaggeration(deflection.maxAbs, kPx) } : null;

  return (
    <div ref={ref}>
      {showFreeBody && deformed && (
        <div className="deform-caption num">
          Deformed shape, drawn ×{deformed.scale.toLocaleString('en-US')}. Max deflection {U.f('length', deformed.d.maxAbs)} at {U.f('position', deformed.d.xAtMax)}.
        </div>
      )}
      {showFreeBody && (
        <LoadDiagram
          rocket={rocket}
          layout={layout}
          loads={loads}
          width={width}
          margin={ALIGNED_MARGIN}
          xDomain={xDomainSI}
          formatForce={(n) => U.f('force', n)}
          formatLineLoad={(n) => U.f('lineLoad', n)}
          formatAngle={(a) => U.f('angle', a)}
          hoverX={hoverSI}
          deformed={deformed}
        />
      )}
      {diagrams.map((kind, idx) => {
        const { s, unitKind, label, peak } = series(kind);
        const unit = U.u(unitKind);
        return (
          <div key={kind} style={{ marginTop: idx === 0 && showFreeBody ? 2 : 6 }}>
            <div className="row diagram-head" style={{ paddingLeft: ALIGNED_MARGIN.l, justifyContent: 'space-between', paddingRight: ALIGNED_MARGIN.r }}>
              <h3 style={{ fontSize: 'var(--fs-sm)' }}>{title[kind]}</h3>
              {(() => {
                const hasNakka = kind === 'moment' && s.some((x) => x.id === 'Mn');
                if (!hasNakka && !envelope) return null;
                return (
                  <div className="legend">
                    <span>
                      <i style={{ background: 'var(--series-1)' }} />
                      {envelope ? 'Selected instant' : 'Detailed method'}
                    </span>
                    {hasNakka && (
                      <span style={{ color: 'var(--series-2)' }}>
                        <i className="dash" style={{ color: 'var(--series-2)' }} />
                        <span style={{ color: 'var(--ink-2)' }}>Nakka two-force method</span>
                      </span>
                    )}
                    {envelope && (
                      <span style={{ color: 'var(--ink-3)' }}>
                        <i className="dash" />
                        <span style={{ color: 'var(--ink-2)' }}>Flight envelope</span>
                      </span>
                    )}
                  </div>
                );
              })()}
            </div>
            <Plot
              width={width}
              height={heights[kind] ?? defaultH[kind]}
              series={s}
              xDomain={xDomain}
              yLabel={label}
              xLabel={idx === diagrams.length - 1 ? posLabel : undefined}
              hideXAxis={idx !== diagrams.length - 1}
              hoverX={hover}
              onHoverX={setHover}
              hoverTitle={hoverTitle}
              valueFormat={(v) => `${v.toLocaleString('en-US', { maximumFractionDigits: Math.abs(v) < 10 ? 2 : Math.abs(v) < 100 ? 1 : 0 })} ${unit}`}
              markers={markers}
              points={peak && Math.abs(peak.y) > 0 ? [{ x: peak.x, y: peak.y, label: `${peak.y.toLocaleString('en-US', { maximumFractionDigits: Math.abs(peak.y) < 10 ? 2 : Math.abs(peak.y) < 100 ? 1 : 0 })} ${unit}` }] : []}
              ariaLabel={title[kind]}
            />
          </div>
        );
      })}
    </div>
  );
}
