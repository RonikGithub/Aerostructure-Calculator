/**
 * Publication-style line figure: boxed axes, inward ticks on all sides, serif
 * type, colour plus dash and marker per series (readable in greyscale), sized
 * in points for a journal column. Exports SVG (vector, true size), PNG at
 * 300 dpi, CSV and pgfplots.
 */

import { useId, useMemo, useRef, useState } from 'react';
import type { FigureSpec } from '../core/figures';
import { FIG_COLORS, FIG_DASH, FIG_MARKS, figureCsv, figureExtent, figurePgfplots, niceLinearTicks, texColorDefs } from '../core/figures';
import { downloadBlob, downloadText } from './download';

export type FigureSize = 'single' | 'double';

const SIZES: Record<FigureSize, { w: number; h: number }> = {
  // Points (1/72 in): 3.5 in single column, 7.16 in double column.
  single: { w: 252, h: 184 },
  double: { w: 516, h: 250 },
};
const FONT = "'Times New Roman', Times, 'Nimbus Roman', 'STIX Two Text', serif";
const M = { l: 44, r: 10, t: 8, b: 30 };

function fmtTick(v: number): string {
  const a = Math.abs(v);
  if (a === 0) return '0';
  if (a >= 1e5 || a < 1e-3) return v.toExponential(0).replace('e+', 'e');
  return String(+v.toPrecision(4)).replace('-', '−');
}

function logTicks(y0: number, y1: number): { major: number[]; minor: number[] } {
  const major: number[] = [];
  const minor: number[] = [];
  for (let e = Math.round(Math.log10(y0)); e <= Math.round(Math.log10(y1)); e++) {
    major.push(10 ** e);
    if (10 ** e < y1) for (let k = 2; k <= 9; k++) if (k * 10 ** e < y1) minor.push(k * 10 ** e);
  }
  return { major, minor };
}

function Marker({ kind, x, y, color }: { kind: (typeof FIG_MARKS)[number]; x: number; y: number; color: string }) {
  const r = 1.9;
  const open = kind.endsWith('-open');
  const fill = open ? '#fff' : color;
  const base = kind.replace('-open', '');
  const common = { fill, stroke: color, strokeWidth: 0.7 };
  if (base === 'circle') return <circle cx={x} cy={y} r={r} {...common} />;
  if (base === 'square') return <rect x={x - r * 0.9} y={y - r * 0.9} width={r * 1.8} height={r * 1.8} {...common} />;
  if (base === 'triangle') return <path d={`M${x},${y - r * 1.15}L${x + r},${y + r * 0.7}L${x - r},${y + r * 0.7}Z`} {...common} />;
  return <path d={`M${x},${y - r * 1.2}L${x + r},${y}L${x},${y + r * 1.2}L${x - r},${y}Z`} {...common} />;
}

export function PaperFigure({ spec, size = 'single', fileStem }: { spec: FigureSpec; size?: FigureSize; fileStem: string }) {
  const svgRef = useRef<SVGSVGElement>(null);
  const clipId = `clip-${useId().replace(/:/g, '')}`;
  const [hover, setHover] = useState<{ i: number; px: number; py: number } | null>(null);
  const { w: W, h: H } = SIZES[size];
  const pw = W - M.l - M.r;
  const ph = H - M.t - M.b;
  const e = useMemo(() => figureExtent(spec), [spec]);
  const log = !!spec.logY;
  const sx = (x: number) => M.l + ((x - e.x0) / (e.x1 - e.x0)) * pw;
  const sy = (y: number) => {
    const t = log ? (Math.log10(y) - Math.log10(e.y0)) / (Math.log10(e.y1) - Math.log10(e.y0)) : (y - e.y0) / (e.y1 - e.y0);
    return M.t + ph * (1 - t);
  };
  const xTicks = niceLinearTicks(e.x0, e.x1, size === 'single' ? 6 : 10).filter((v) => v >= e.x0 - 1e-9 && v <= e.x1 + 1e-9);
  const yLin = log ? null : niceLinearTicks(e.y0, e.y1, 5).filter((v) => v >= e.y0 - 1e-9 && v <= e.y1 + 1e-9);
  const yLog = log ? logTicks(e.y0, e.y1) : null;
  const yMajor = yLin ?? yLog!.major;

  // Paths, broken at gaps.
  const paths = spec.series.map((s) => {
    let d = '';
    let pen = false;
    s.x.forEach((x, k) => {
      const y = s.y[k];
      const ok = Number.isFinite(y) && Number.isFinite(x) && (!log || y > 0);
      if (!ok) {
        pen = false;
        return;
      }
      d += `${pen ? 'L' : 'M'}${sx(x).toFixed(2)},${sy(y).toFixed(2)}`;
      pen = true;
    });
    return d;
  });

  // Legend in the corner that covers the fewest data points.
  const legendRows = spec.series.length;
  const showLegend = legendRows >= 2;
  const lw = Math.min(pw * 0.62, 26 + Math.max(...spec.series.map((s) => s.name.length), 4) * 3.55);
  const lh = 5 + legendRows * 9.5;
  const corner = useMemo(() => {
    const cands = [
      { x: M.l + pw - lw - 4, y: M.t + 4 },
      { x: M.l + 4, y: M.t + 4 },
      { x: M.l + pw - lw - 4, y: M.t + ph - lh - 4 },
      { x: M.l + 4, y: M.t + ph - lh - 4 },
    ];
    let best = cands[0];
    let bestN = Infinity;
    for (const c of cands) {
      let n = 0;
      spec.series.forEach((s) =>
        s.x.forEach((x, k) => {
          const y = s.y[k];
          if (!Number.isFinite(y) || (log && y <= 0)) return;
          const X = sx(x);
          const Y = sy(Math.min(Math.max(y, e.y0), e.y1));
          if (X >= c.x - 3 && X <= c.x + lw + 3 && Y >= c.y - 3 && Y <= c.y + lh + 3) n++;
        }),
      );
      // Keep reference-line labels (drawn at the right end) visible.
      for (const h of spec.hLines ?? []) {
        const Y = sy(h.value);
        if (c.x + lw > M.l + pw - 60 && Y >= c.y - 8 && Y <= c.y + lh + 2) n += 20;
      }
      // ...and the rotated labels of vertical lines (bottom 45 pt, just left of the line).
      for (const v of spec.vLines ?? []) {
        const X = sx(v.value);
        if (X >= c.x - 2 && X - 9 <= c.x + lw && c.y + lh >= M.t + ph - 45) n += 20;
      }
      if (n < bestN) [best, bestN] = [c, n];
    }
    return { ...best, clear: bestN === 0 };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spec, size, e]);
  // No clear corner: legend below the axes, in columns.
  const outside = showLegend && !corner.clear;
  const cols = size === 'single' ? 2 : 3;
  const extraH = outside ? 4 + Math.ceil(legendRows / cols) * 9.5 : 0;
  const Ht = H + extraH;

  const xs = spec.series[0]?.x ?? [];
  const onMove = (ev: React.MouseEvent<SVGSVGElement>) => {
    const svg = svgRef.current;
    if (!svg || xs.length === 0) return;
    const r = svg.getBoundingClientRect();
    const px = ((ev.clientX - r.left) / r.width) * W;
    if (px < M.l || px > M.l + pw) return setHover(null);
    const xv = e.x0 + ((px - M.l) / pw) * (e.x1 - e.x0);
    let i = 0;
    for (let k = 1; k < xs.length; k++) if (Math.abs(xs[k] - xv) < Math.abs(xs[i] - xv)) i = k;
    setHover({ i, px: ev.clientX - r.left, py: ev.clientY - r.top });
  };

  const svgText = () => {
    const node = svgRef.current!.cloneNode(true) as SVGSVGElement;
    node.querySelectorAll('[data-hover]').forEach((n) => n.remove());
    node.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    node.setAttribute('width', `${(W / 72).toFixed(3)}in`);
    node.setAttribute('height', `${(Ht / 72).toFixed(3)}in`);
    node.removeAttribute('style');
    return `<?xml version="1.0" encoding="UTF-8"?>\n${new XMLSerializer().serializeToString(node)}`;
  };
  const saveSvg = () => downloadText(svgText(), `${fileStem}-${spec.id}.svg`, 'image/svg+xml');
  const savePng = () => {
    const scale = 300 / 72;
    const img = new Image();
    const url = URL.createObjectURL(new Blob([svgText()], { type: 'image/svg+xml;charset=utf-8' }));
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = Math.round(W * scale);
      c.height = Math.round(Ht * scale);
      const ctx = c.getContext('2d')!;
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      c.toBlob((b) => b && downloadBlob(b, `${fileStem}-${spec.id}.png`), 'image/png');
    };
    img.src = url;
  };
  const saveCsv = () => downloadText(figureCsv(spec), `${fileStem}-${spec.id}.csv`, 'text/csv');
  const saveTex = () =>
    downloadText(
      `% Needs \\usepackage{pgfplots} (\\pgfplotsset{compat=1.17}) and these colours:\n${texColorDefs()}\n\n${figurePgfplots(spec)}\n`,
      `${fileStem}-${spec.id}.tex`,
      'application/x-tex',
    );

  const tickLen = 3;
  return (
    <figure className="paper-fig">
      <figcaption className="paper-fig__head">
        <span>{spec.caption}</span>
        <span className="paper-fig__actions">
          <button className="btn btn--sm" type="button" onClick={saveSvg}>
            SVG
          </button>
          <button className="btn btn--sm" type="button" onClick={savePng}>
            PNG
          </button>
          <button className="btn btn--sm" type="button" onClick={saveTex}>
            pgfplots
          </button>
          <button className="btn btn--sm" type="button" onClick={saveCsv}>
            CSV
          </button>
        </span>
      </figcaption>
      <div className="paper-fig__plot">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${W} ${Ht}`}
          fontFamily={FONT}
          style={{ width: '100%', height: 'auto', display: 'block' }}
          role="img"
          aria-label={spec.caption}
          onMouseMove={onMove}
          onMouseLeave={() => setHover(null)}
        >
          <rect x={0} y={0} width={W} height={Ht} fill="#fff" />
          <defs>
            <clipPath id={clipId}>
              <rect x={M.l} y={M.t} width={pw} height={ph} />
            </clipPath>
          </defs>
          {/* grid */}
          <g stroke="#000" strokeOpacity={0.1} strokeWidth={0.35}>
            {xTicks.map((v) => (
              <line key={`gx${v}`} x1={sx(v)} x2={sx(v)} y1={M.t} y2={M.t + ph} />
            ))}
            {yMajor.map((v) => (
              <line key={`gy${v}`} x1={M.l} x2={M.l + pw} y1={sy(v)} y2={sy(v)} />
            ))}
          </g>
          {/* reference lines */}
          <g clipPath={`url(#${clipId})`}>
            {(spec.hLines ?? []).map((h, i, all) => {
              // A label crowded by the line just above it goes below its own line.
              const crowded = all.some((o, k) => k !== i && sy(o.value) < sy(h.value) && sy(h.value) - sy(o.value) < 9);
              return (
              <g key={`h${h.value}`}>
                <line x1={M.l} x2={M.l + pw} y1={sy(h.value)} y2={sy(h.value)} stroke="#444" strokeWidth={0.6} strokeDasharray="3 2" />
                <text x={M.l + pw - 2} y={crowded ? sy(h.value) + 7 : sy(h.value) - 2} textAnchor="end" fontSize={6.5} fill="#333">
                  {h.label.text}
                </text>
              </g>
              );
            })}
            {(spec.vLines ?? []).map((v) => (
              <g key={`v${v.value}`}>
                <line x1={sx(v.value)} x2={sx(v.value)} y1={M.t} y2={M.t + ph} stroke="#555" strokeWidth={0.6} strokeDasharray="1 1.4" />
                <text transform={`translate(${sx(v.value) - 2},${M.t + ph - 3}) rotate(-90)`} fontSize={6.5} fill="#333">
                  {v.label.text}
                </text>
              </g>
            ))}
            {paths.map((d, i) => (
              <path key={`p${i}`} d={d} fill="none" stroke={FIG_COLORS[i % 8]} strokeWidth={1} strokeDasharray={FIG_DASH[i % 8].svg || undefined} strokeLinejoin="round" />
            ))}
            {spec.series.map((s, i) => {
              const every = Math.max(1, Math.round(s.x.length / 7));
              return s.x.map((x, k) =>
                (k - (i % every)) % every === 0 && Number.isFinite(s.y[k]) && (!log || s.y[k] > 0) ? (
                  <Marker key={`m${i}-${k}`} kind={FIG_MARKS[i % 8]} x={sx(x)} y={sy(s.y[k])} color={FIG_COLORS[i % 8]} />
                ) : null,
              );
            })}
          </g>
          {/* frame and ticks (inward, all four sides) */}
          <rect x={M.l} y={M.t} width={pw} height={ph} fill="none" stroke="#000" strokeWidth={0.7} />
          <g stroke="#000" strokeWidth={0.6}>
            {xTicks.map((v) => (
              <g key={`tx${v}`}>
                <line x1={sx(v)} x2={sx(v)} y1={M.t + ph} y2={M.t + ph - tickLen} />
                <line x1={sx(v)} x2={sx(v)} y1={M.t} y2={M.t + tickLen} />
              </g>
            ))}
            {yMajor.map((v) => (
              <g key={`ty${v}`}>
                <line x1={M.l} x2={M.l + tickLen} y1={sy(v)} y2={sy(v)} />
                <line x1={M.l + pw} x2={M.l + pw - tickLen} y1={sy(v)} y2={sy(v)} />
              </g>
            ))}
            {yLog?.minor.map((v) => (
              <g key={`tm${v}`}>
                <line x1={M.l} x2={M.l + tickLen * 0.55} y1={sy(v)} y2={sy(v)} />
                <line x1={M.l + pw} x2={M.l + pw - tickLen * 0.55} y1={sy(v)} y2={sy(v)} />
              </g>
            ))}
          </g>
          <g fontSize={8} fill="#000">
            {xTicks.map((v) => (
              <text key={`lx${v}`} x={sx(v)} y={M.t + ph + 10} textAnchor="middle">
                {fmtTick(v)}
              </text>
            ))}
            {yMajor.map((v) => (
              <text key={`ly${v}`} x={M.l - 3} y={sy(v) + 2.8} textAnchor="end">
                {fmtTick(v)}
              </text>
            ))}
          </g>
          <text x={M.l + pw / 2} y={H - 5} textAnchor="middle" fontSize={9}>
            {spec.xLabel.text}
          </text>
          <text transform={`translate(10,${M.t + ph / 2}) rotate(-90)`} textAnchor="middle" fontSize={9}>
            {spec.yLabel.text}
          </text>
          {/* legend */}
          {outside && (
            <g>
              {spec.series.map((s, i) => (
                <g key={`lo${i}`} transform={`translate(${M.l + (i % cols) * (pw / cols)},${H + 3 + Math.floor(i / cols) * 9.5})`}>
                  <line x1={0} x2={16} y1={0} y2={0} stroke={FIG_COLORS[i % 8]} strokeWidth={1} strokeDasharray={FIG_DASH[i % 8].svg || undefined} />
                  <Marker kind={FIG_MARKS[i % 8]} x={8} y={0} color={FIG_COLORS[i % 8]} />
                  <text x={20} y={2.5} fontSize={7}>
                    {s.name.length > 34 ? `${s.name.slice(0, 33)}…` : s.name}
                  </text>
                </g>
              ))}
            </g>
          )}
          {showLegend && !outside && (
            <g transform={`translate(${corner.x},${corner.y})`}>
              <rect x={0} y={0} width={lw} height={lh} fill="#fff" fillOpacity={0.92} stroke="#000" strokeOpacity={0.45} strokeWidth={0.5} />
              {spec.series.map((s, i) => (
                <g key={`lg${i}`} transform={`translate(4,${7 + i * 9.5})`}>
                  <line x1={0} x2={16} y1={0} y2={0} stroke={FIG_COLORS[i % 8]} strokeWidth={1} strokeDasharray={FIG_DASH[i % 8].svg || undefined} />
                  <Marker kind={FIG_MARKS[i % 8]} x={8} y={0} color={FIG_COLORS[i % 8]} />
                  <text x={20} y={2.5} fontSize={7}>
                    {s.name.length > 40 ? `${s.name.slice(0, 39)}…` : s.name}
                  </text>
                </g>
              ))}
            </g>
          )}
          {/* hover (not exported) */}
          {hover && (
            <line data-hover="" x1={sx(xs[hover.i])} x2={sx(xs[hover.i])} y1={M.t} y2={M.t + ph} stroke="#000" strokeOpacity={0.35} strokeWidth={0.5} />
          )}
        </svg>
        {hover && (
          <div className="paper-fig__tip" style={{ left: hover.px + 12, top: hover.py + 8 }}>
            <div className="paper-fig__tip-x">
              {spec.xLabel.text.replace(/ \(.*\)$/, '').replace(/^.*, /, '')} = {fmtTick(xs[hover.i])}
            </div>
            {spec.series.map((s, i) => (
              <div key={i} className="paper-fig__tip-row">
                <span className="paper-fig__sw" style={{ background: FIG_COLORS[i % 8] }} />
                <span>{s.name}</span>
                <span className="num">{Number.isFinite(s.y[hover.i]) ? fmtTick(s.y[hover.i]) : '—'}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </figure>
  );
}
