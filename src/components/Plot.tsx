import type { ReactNode } from 'react';
import { useMemo, useRef, useState } from 'react';

export interface PlotSeries {
  id: string;
  label: string;
  x: number[];
  y: number[];
  color: string;
  /** 'area' fills to y = 0 (shear/moment diagram style). */
  kind?: 'line' | 'area';
  dashed?: boolean;
  width?: number;
  /** Exclude from the tooltip. */
  silent?: boolean;
}

export interface PlotMarker {
  x: number;
  label?: string;
  dashed?: boolean;
}

export interface PlotRefLine {
  y: number;
  label?: string;
  color?: string;
}

export interface PlotPoint {
  x: number;
  y: number;
  label: string;
  color?: string;
}

export interface PlotMargin {
  l: number;
  r: number;
  t: number;
  b: number;
}

export const ALIGNED_MARGIN: PlotMargin = { l: 72, r: 60, t: 12, b: 28 };
/** Margins for diagrams aligned under the rocket drawing; tighter on phones. */
export function alignedMargin(width: number): PlotMargin {
  return width < 560 ? { l: 50, r: 30, t: 12, b: 28 } : ALIGNED_MARGIN;
}

interface PlotProps {
  width: number;
  height: number;
  series: PlotSeries[];
  xDomain?: [number, number];
  yDomain?: [number, number];
  margin?: PlotMargin;
  yLabel?: string;
  xLabel?: string;
  xFormat?: (v: number) => string;
  yFormat?: (v: number) => string;
  /** Explicit x tick positions (e.g. decades on a log axis). */
  xTickValues?: number[];
  /** Tooltip value format (defaults to yFormat); include units here. */
  valueFormat?: (v: number) => string;
  /** Header line of the tooltip. */
  hoverTitle?: (x: number) => string;
  hoverX?: number | null;
  onHoverX?: (x: number | null) => void;
  /** Called with the x value when the plot is clicked or tapped. */
  onPickX?: (x: number) => void;
  markers?: PlotMarker[];
  refLines?: PlotRefLine[];
  points?: PlotPoint[];
  includeZero?: boolean;
  hideXAxis?: boolean;
  legend?: boolean;
  ariaLabel?: string;
  /** Extra SVG drawn on top, receives the scales. */
  overlay?: (sx: (x: number) => number, sy: (y: number) => number) => ReactNode;
}

export function niceTicks(min: number, max: number, count = 5): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [];
  if (max === min) return [min];
  const raw = (max - min) / count;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const norm = raw / mag;
  const step = (norm < 1.5 ? 1 : norm < 3 ? 2 : norm < 7 ? 5 : 10) * mag;
  const ticks: number[] = [];
  for (let v = Math.ceil(min / step - 1e-9) * step; v <= max + step * 1e-9; v += step) ticks.push(Math.abs(v) < step * 1e-9 ? 0 : v);
  return ticks;
}

export function defaultFormat(v: number): string {
  const a = Math.abs(v);
  if (a === 0) return '0';
  if (a >= 10000) return v.toLocaleString('en-US', { maximumFractionDigits: 0 });
  if (a >= 100) return v.toFixed(0);
  if (a >= 10) return v.toFixed(1).replace(/\.0$/, '');
  if (a >= 1) return v.toFixed(2).replace(/\.?0+$/, '');
  return v.toPrecision(2);
}

function interpAt(xs: number[], ys: number[], x: number): number {
  const n = xs.length;
  if (n === 0) return NaN;
  if (x < xs[0] || x > xs[n - 1]) return NaN;
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (xs[mid] <= x) lo = mid;
    else hi = mid;
  }
  if (hi === lo) return ys[lo];
  const t = (x - xs[lo]) / (xs[hi] - xs[lo] || 1);
  const a = ys[lo];
  const b = ys[hi];
  if (!Number.isFinite(a)) return b;
  if (!Number.isFinite(b)) return a;
  return a + t * (b - a);
}

function pathFor(xs: number[], ys: number[], sx: (x: number) => number, sy: (y: number) => number): string {
  let d = '';
  let pen = false;
  for (let i = 0; i < xs.length; i++) {
    const y = ys[i];
    if (!Number.isFinite(y)) {
      pen = false;
      continue;
    }
    d += `${pen ? 'L' : 'M'}${sx(xs[i]).toFixed(1)},${sy(y).toFixed(1)}`;
    pen = true;
  }
  return d;
}

function areaFor(xs: number[], ys: number[], sx: (x: number) => number, sy: (y: number) => number): string {
  let d = '';
  let run: number[] = [];
  const flush = () => {
    if (run.length < 2) {
      run = [];
      return;
    }
    const y0 = sy(0).toFixed(1);
    d += `M${sx(xs[run[0]]).toFixed(1)},${y0}`;
    for (const i of run) d += `L${sx(xs[i]).toFixed(1)},${sy(ys[i]).toFixed(1)}`;
    d += `L${sx(xs[run[run.length - 1]]).toFixed(1)},${y0}Z`;
    run = [];
  };
  for (let i = 0; i < xs.length; i++) {
    if (Number.isFinite(ys[i])) run.push(i);
    else flush();
  }
  flush();
  return d;
}

export function Plot({
  width,
  height,
  series,
  xDomain,
  yDomain,
  margin: marginProp,
  yLabel,
  xLabel,
  xFormat = defaultFormat,
  yFormat = defaultFormat,
  xTickValues,
  valueFormat,
  hoverTitle,
  hoverX,
  onHoverX,
  onPickX,
  markers = [],
  refLines = [],
  points = [],
  includeZero = true,
  hideXAxis,
  legend,
  ariaLabel,
  overlay,
}: PlotProps) {
  const margin = marginProp ?? alignedMargin(width);
  const [localHover, setLocalHover] = useState<number | null>(null);
  const hx = hoverX !== undefined ? hoverX : localHover;
  const setHover = onHoverX ?? setLocalHover;
  const ref = useRef<SVGSVGElement>(null);

  const [x0, x1] = useMemo<[number, number]>(() => {
    if (xDomain) return xDomain;
    let lo = Infinity;
    let hi = -Infinity;
    for (const s of series) for (const v of s.x) {
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    return Number.isFinite(lo) ? [lo, hi > lo ? hi : lo + 1] : [0, 1];
  }, [series, xDomain]);

  const [y0, y1] = useMemo<[number, number]>(() => {
    if (yDomain) return yDomain;
    let lo = includeZero ? 0 : Infinity;
    let hi = includeZero ? 0 : -Infinity;
    for (const s of series)
      for (const v of s.y) {
        if (!Number.isFinite(v)) continue;
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
    for (const r of refLines) {
      lo = Math.min(lo, r.y);
      hi = Math.max(hi, r.y);
    }
    if (!Number.isFinite(lo) || !Number.isFinite(hi)) return [0, 1];
    if (hi === lo) return [lo - 1, hi + 1];
    const pad = (hi - lo) * 0.08;
    return [lo < 0 || !includeZero ? lo - pad : lo, hi + pad];
  }, [series, yDomain, includeZero, refLines]);

  const iw = Math.max(10, width - margin.l - margin.r);
  const ih = Math.max(10, height - margin.t - margin.b);
  const sx = (x: number) => margin.l + ((x - x0) / (x1 - x0)) * iw;
  const sy = (y: number) => margin.t + (1 - (y - y0) / (y1 - y0)) * ih;
  const yTicks = niceTicks(y0, y1, Math.max(2, Math.round(ih / 40)));
  const xTicks = xTickValues ? xTickValues.filter((v) => v >= x0 && v <= x1) : niceTicks(x0, x1, Math.max(2, Math.round(iw / 90)));

  const xFromEvent = (e: React.PointerEvent<SVGRectElement>): number | null => {
    const rect = ref.current?.getBoundingClientRect();
    if (!rect) return null;
    const px = e.clientX - rect.left;
    const x = x0 + ((px - margin.l) / iw) * (x1 - x0);
    return Math.min(x1, Math.max(x0, x));
  };
  const onMove = (e: React.PointerEvent<SVGRectElement>) => {
    const x = xFromEvent(e);
    if (x !== null) setHover(x);
  };
  const onDown = (e: React.PointerEvent<SVGRectElement>) => {
    const x = xFromEvent(e);
    if (x === null) return;
    setHover(x);
    onPickX?.(x);
  };

  const hoverVals =
    hx !== null && hx !== undefined
      ? series.filter((s) => !s.silent).map((s) => ({ s, y: interpAt(s.x, s.y, hx) }))
      : [];
  const tipLeft = hx !== null && hx !== undefined ? sx(hx) : 0;
  const tipOnLeft = tipLeft > width - 200;

  return (
    <div className="plot" style={{ width }}>
      {legend && series.filter((s) => !s.silent).length > 1 && (
        <div className="legend" style={{ paddingLeft: margin.l, marginBottom: 4 }}>
          {series
            .filter((s) => !s.silent)
            .map((s) => (
              <span key={s.id}>
                <i className={s.dashed ? 'dash' : ''} style={{ background: s.color, color: s.color }} />
                {s.label}
              </span>
            ))}
        </div>
      )}
      <svg ref={ref} width={width} height={height} role="img" aria-label={ariaLabel ?? yLabel}>
        {/* grid */}
        {yTicks.map((t) => (
          <g key={`y${t}`}>
            <line x1={margin.l} x2={margin.l + iw} y1={sy(t)} y2={sy(t)} stroke={t === 0 ? 'var(--axis)' : 'var(--grid)'} strokeWidth={1} />
            <text x={margin.l - 6} y={sy(t)} dy="0.32em" textAnchor="end" fontSize={11} fill="var(--ink-2)" className="num">
              {yFormat(t)}
            </text>
          </g>
        ))}
        {!hideXAxis &&
          xTicks.map((t) => (
            <text key={`x${t}`} x={sx(t)} y={margin.t + ih + 16} textAnchor="middle" fontSize={11} fill="var(--ink-2)" className="num">
              {xFormat(t)}
            </text>
          ))}
        <line x1={margin.l} x2={margin.l + iw} y1={margin.t + ih} y2={margin.t + ih} stroke="var(--axis)" />
        {yLabel && (
          <text x={12} y={margin.t + ih / 2} transform={`rotate(-90 12 ${margin.t + ih / 2})`} textAnchor="middle" fontSize={11} fill="var(--ink-2)">
            {yLabel}
          </text>
        )}
        {xLabel && !hideXAxis && (
          <text x={margin.l + iw} y={height - 2} textAnchor="end" fontSize={11} fill="var(--ink-2)">
            {xLabel}
          </text>
        )}

        {/* markers */}
        {markers.map((m, i) => (
          <g key={`m${i}`}>
            <line x1={sx(m.x)} x2={sx(m.x)} y1={margin.t} y2={margin.t + ih} stroke="var(--rule-strong)" strokeDasharray={m.dashed === false ? undefined : '3 3'} />
            {m.label && (
              <text x={sx(m.x) + 3} y={margin.t + 9} fontSize={10} fill="var(--ink-3)">
                {m.label}
              </text>
            )}
          </g>
        ))}

        {/* series */}
        <defs>
          <clipPath id={`clip-${ariaLabel ?? yLabel ?? 'p'}`.replace(/[^a-zA-Z0-9-]/g, '')}>
            <rect x={margin.l} y={margin.t - 2} width={iw} height={ih + 4} />
          </clipPath>
        </defs>
        <g clipPath={`url(#${`clip-${ariaLabel ?? yLabel ?? 'p'}`.replace(/[^a-zA-Z0-9-]/g, '')})`}>
          {series.map((s) =>
            s.kind === 'area' ? <path key={`a${s.id}`} d={areaFor(s.x, s.y, sx, sy)} fill={s.color} opacity={0.12} /> : null,
          )}
          {series.map((s) => (
            <path
              key={`l${s.id}`}
              d={pathFor(s.x, s.y, sx, sy)}
              fill="none"
              stroke={s.color}
              strokeWidth={s.width ?? 2}
              strokeDasharray={s.dashed ? '6 4' : undefined}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          ))}
        </g>

        {refLines.map((r, i) => (
          <g key={`r${i}`}>
            <line x1={margin.l} x2={margin.l + iw} y1={sy(r.y)} y2={sy(r.y)} stroke={r.color ?? 'var(--ink-2)'} strokeDasharray="5 4" strokeWidth={1.25} />
            {r.label && (
              <text x={margin.l + iw - 4} y={sy(r.y) - 4} textAnchor="end" fontSize={10.5} fill="var(--ink-2)">
                {r.label}
              </text>
            )}
          </g>
        ))}

        {points.map((p, i) => (
          <g key={`p${i}`}>
            <circle cx={sx(p.x)} cy={sy(p.y)} r={4.5} fill={p.color ?? 'var(--ink)'} stroke="var(--sheet)" strokeWidth={2} />
            <text
              x={sx(p.x) + (sx(p.x) > margin.l + iw - 140 ? -8 : 8)}
              y={sy(p.y) + (p.y >= 0 ? -8 : 14)}
              textAnchor={sx(p.x) > margin.l + iw - 140 ? 'end' : 'start'}
              fontSize={11}
              fontWeight={600}
              fill="var(--ink)"
              className="num"
              paintOrder="stroke"
              stroke="var(--sheet)"
              strokeWidth={3}
            >
              {p.label}
            </text>
          </g>
        ))}

        {overlay?.(sx, sy)}

        {/* hover */}
        {hx !== null && hx !== undefined && (
          <g pointerEvents="none">
            <line x1={sx(hx)} x2={sx(hx)} y1={margin.t} y2={margin.t + ih} stroke="var(--ink-2)" strokeWidth={1} />
            {hoverVals.map(({ s, y }) =>
              Number.isFinite(y) ? <circle key={s.id} cx={sx(hx)} cy={sy(y)} r={4} fill={s.color} stroke="var(--sheet)" strokeWidth={2} /> : null,
            )}
          </g>
        )}
        <rect
          x={margin.l}
          y={margin.t}
          width={iw}
          height={ih}
          fill="transparent"
          onPointerMove={onMove}
          onPointerDown={onDown}
          onPointerLeave={() => setHover(null)}
          style={{ touchAction: 'pan-y', cursor: onPickX ? 'pointer' : undefined }}
        />
      </svg>
      {hx !== null && hx !== undefined && hoverVals.some((h) => Number.isFinite(h.y)) && (
        <div
          className="plot__tooltip"
          style={{
            top: margin.t + 4 + (legend ? 20 : 0),
            left: tipOnLeft ? undefined : tipLeft + 10,
            right: tipOnLeft ? width - tipLeft + 10 : undefined,
          }}
        >
          <div className="k">{hoverTitle ? hoverTitle(hx) : xFormat(hx)}</div>
          {hoverVals.map(({ s, y }) =>
            Number.isFinite(y) ? (
              <div key={s.id}>
                {hoverVals.length > 1 && <span className="k">{s.label}: </span>}
                <strong>{(valueFormat ?? yFormat)(y)}</strong>
              </div>
            ) : null,
          )}
        </div>
      )}
    </div>
  );
}
