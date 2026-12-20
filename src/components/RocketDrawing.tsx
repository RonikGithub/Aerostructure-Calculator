import type { ReactNode } from 'react';
import type { Layout } from '../core/geometry';
import {
  couplerOuterDiameter,
  finPolygon,
  massDrawDiameter,
  noseBaseDiameter,
  noseRadius,
  noseShoulderDiameter,
  stackEndDiameters,
  stackRadiusAt,
} from '../core/geometry';
import type { Deflection } from '../core/deflection';
import type { StationLoads } from '../core/loads';
import { valueAt } from '../core/loads';
import type { MassKind, Rocket, RocketComponent } from '../core/model';
import { isStack } from '../core/model';

const MASS_FILL: Record<MassKind, string> = {
  generic: '#e4e9ec',
  motor: '#f1dccd',
  avionics: '#d9e4f0',
  recovery: '#e3ead6',
  payload: '#ece2f0',
  ballast: '#dcdcdc',
};

export interface ShapeOptions {
  selectedId?: string | null;
  onSelect?: (id: string) => void;
  showInternals?: boolean;
  /** Fade the airframe so overlaid loads read first. */
  muted?: boolean;
}

/** Max radial extent (body radius + fin span) of the rocket, m. */
export function radialExtent(rocket: Rocket, layout: Layout): number {
  let r = layout.refDiameter / 2;
  for (const c of rocket.components) {
    if (c.type === 'finset') {
      const parent = rocket.components.find((p) => p.id === c.parentId);
      const R = parent && isStack(parent) ? stackEndDiameters(rocket, parent).aft / 2 : layout.refDiameter / 2;
      r = Math.max(r, R + c.span);
    }
  }
  return r;
}

/** Airframe shapes in a parent SVG. sx maps station (m) to px; k is px per metre radially; cy is the axis. */
export function RocketShapes({ rocket, layout, sx, k, cy, opts = {} }: { rocket: Rocket; layout: Layout; sx: (x: number) => number; k: number; cy: number; opts?: ShapeOptions }) {
  const { selectedId, onSelect, showInternals = true, muted } = opts;
  const sel = (c: RocketComponent) => c.id === selectedId;
  const stroke = (c: RocketComponent) => (sel(c) ? 'var(--accent-ink)' : 'var(--draw-line)');
  const sw = (c: RocketComponent) => (sel(c) ? 2.25 : 1.25);
  const fill = (c: RocketComponent, base: string) => (sel(c) ? 'var(--accent-wash)' : base);
  const click = (c: RocketComponent) =>
    onSelect
      ? {
          onClick: (e: React.MouseEvent) => {
            e.stopPropagation();
            onSelect(c.id);
          },
          style: { cursor: 'pointer' },
        }
      : {};

  const outer: ReactNode[] = [];
  const fins: ReactNode[] = [];
  const internals: ReactNode[] = [];

  for (const s of layout.stack) {
    const c = s.c;
    if (c.type === 'nosecone') {
      const R = noseBaseDiameter(rocket, c) / 2;
      const n = 48;
      const top: string[] = [];
      const bot: string[] = [];
      for (let i = 0; i <= n; i++) {
        const xi = (c.length * i) / n;
        const r = noseRadius(c.shape, c.shapeParam, c.length, R, xi);
        top.push(`${sx(s.x0 + xi).toFixed(1)},${(cy - r * k).toFixed(1)}`);
        bot.unshift(`${sx(s.x0 + xi).toFixed(1)},${(cy + r * k).toFixed(1)}`);
      }
      outer.push(
        <path key={c.id} d={`M${top.join('L')}L${bot.join('L')}Z`} fill={fill(c, 'var(--draw-fill)')} stroke={stroke(c)} strokeWidth={sw(c)} {...click(c)}>
          <title>{c.name}</title>
        </path>,
      );
      if (showInternals && c.shoulderLength > 0) {
        const rs = noseShoulderDiameter(rocket, c) / 2;
        internals.push(
          <rect key={`${c.id}-sh`} x={sx(s.x1)} y={cy - rs * k} width={sx(s.x1 + c.shoulderLength) - sx(s.x1)} height={2 * rs * k} fill="none" stroke="var(--draw-hidden)" strokeDasharray="4 3" strokeWidth={1} pointerEvents="none" />,
        );
      }
    } else if (c.type === 'transition') {
      const n = 32;
      const top: string[] = [];
      const bot: string[] = [];
      for (let i = 0; i <= n; i++) {
        const xi = (c.length * i) / n;
        const r = stackRadiusAt(rocket, c, xi);
        top.push(`${sx(s.x0 + xi).toFixed(1)},${(cy - r * k).toFixed(1)}`);
        bot.unshift(`${sx(s.x0 + xi).toFixed(1)},${(cy + r * k).toFixed(1)}`);
      }
      outer.push(
        <path key={c.id} d={`M${top.join('L')}L${bot.join('L')}Z`} fill={fill(c, 'var(--draw-fill)')} stroke={stroke(c)} strokeWidth={sw(c)} {...click(c)}>
          <title>{c.name}</title>
        </path>,
      );
    } else {
      const R = c.outerDiameter / 2;
      outer.push(
        <rect key={c.id} x={sx(s.x0)} y={cy - R * k} width={Math.max(0.5, sx(s.x1) - sx(s.x0))} height={2 * R * k} fill={fill(c, 'var(--draw-fill)')} stroke={stroke(c)} strokeWidth={sw(c)} {...click(c)}>
          <title>{c.name}</title>
        </rect>,
      );
    }
  }

  for (const c of rocket.components) {
    const p = layout.placed.get(c.id);
    if (!p) continue;
    if (c.type === 'finset') {
      const parent = rocket.components.find((q) => q.id === c.parentId);
      const R = parent && isStack(parent) ? stackEndDiameters(rocket, parent).aft / 2 : layout.refDiameter / 2;
      const poly = finPolygon(c);
      const up = poly.map(([a, h]) => `${sx(p.x0 + a).toFixed(1)},${(cy - (R + h) * k).toFixed(1)}`).join(' ');
      const dn = poly.map(([a, h]) => `${sx(p.x0 + a).toFixed(1)},${(cy + (R + h) * k).toFixed(1)}`).join(' ');
      fins.push(
        <g key={c.id} {...click(c)}>
          <title>{`${c.name} (${c.count} fins)`}</title>
          <polygon points={up} fill={fill(c, 'var(--draw-fill-2)')} stroke={stroke(c)} strokeWidth={sw(c)} strokeLinejoin="round" />
          <polygon points={dn} fill={fill(c, 'var(--draw-fill-2)')} stroke={stroke(c)} strokeWidth={sw(c)} strokeLinejoin="round" />
        </g>,
      );
    } else if (c.type === 'coupler' && showInternals) {
      const r = couplerOuterDiameter(rocket, c) / 2;
      internals.push(
        <rect key={c.id} x={sx(p.x0)} y={cy - r * k} width={Math.max(1, sx(p.x1) - sx(p.x0))} height={2 * r * k} fill={sel(c) ? 'var(--accent-wash)' : 'none'} stroke={sel(c) ? 'var(--accent-ink)' : 'var(--draw-hidden)'} strokeDasharray="5 3" strokeWidth={sel(c) ? 2 : 1.1} {...click(c)}>
          <title>{c.name}</title>
        </rect>,
      );
    } else if (c.type === 'mass' && showInternals) {
      const r = massDrawDiameter(rocket, c) / 2;
      const w = Math.max(4, sx(p.x1) - sx(p.x0));
      internals.push(
        <rect key={c.id} x={p.x1 > p.x0 ? sx(p.x0) : sx(p.x0) - 2} y={cy - r * k} width={w} height={2 * r * k} rx={3} fill={sel(c) ? 'var(--accent-wash)' : MASS_FILL[c.kind]} stroke={sel(c) ? 'var(--accent-ink)' : 'var(--draw-hidden)'} strokeWidth={sel(c) ? 2 : 1} {...click(c)}>
          <title>{`${c.name}`}</title>
        </rect>,
      );
    }
  }

  return (
    <g opacity={muted ? 0.75 : 1}>
      {fins}
      {outer}
      <g opacity={0.95}>{internals}</g>
    </g>
  );
}

export function CgSymbol({ x, y, r = 7, label = 'CG' }: { x: number; y: number; r?: number; label?: string }) {
  return (
    <g pointerEvents="none">
      <circle cx={x} cy={y} r={r} fill="#fff" stroke="var(--ink)" strokeWidth={1.25} />
      <path d={`M${x},${y}L${x + r},${y}A${r},${r} 0 0 1 ${x},${y + r}Z`} fill="var(--ink)" />
      <path d={`M${x},${y}L${x - r},${y}A${r},${r} 0 0 1 ${x},${y - r}Z`} fill="var(--ink)" />
      {label && (
        <text x={x} y={y - r - 4} textAnchor="middle" fontSize={11} fontWeight={600} fill="var(--ink)" paintOrder="stroke" stroke="#fff" strokeWidth={3}>
          {label}
        </text>
      )}
    </g>
  );
}

export function CpSymbol({ x, y, r = 7, label = 'CP' }: { x: number; y: number; r?: number; label?: string }) {
  return (
    <g pointerEvents="none">
      <circle cx={x} cy={y} r={r} fill="#fff" stroke="var(--ink)" strokeWidth={1.25} />
      <circle cx={x} cy={y} r={r - 3.2} fill="none" stroke="var(--ink)" strokeWidth={1.25} />
      <circle cx={x} cy={y} r={1.6} fill="var(--ink)" />
      {label && (
        <text x={x} y={y + r + 13} textAnchor="middle" fontSize={11} fontWeight={600} fill="var(--ink)" paintOrder="stroke" stroke="#fff" strokeWidth={3}>
          {label}
        </text>
      )}
    </g>
  );
}

function Arrow({ x1, y1, x2, y2, color = 'var(--ink)', width = 1.5, head = 7 }: { x1: number; y1: number; x2: number; y2: number; color?: string; width?: number; head?: number }) {
  const ang = Math.atan2(y2 - y1, x2 - x1);
  const hx1 = x2 - head * Math.cos(ang - 0.42);
  const hy1 = y2 - head * Math.sin(ang - 0.42);
  const hx2 = x2 - head * Math.cos(ang + 0.42);
  const hy2 = y2 - head * Math.sin(ang + 0.42);
  return (
    <g>
      <line x1={x1} y1={y1} x2={x2 - (head * 0.7) * Math.cos(ang)} y2={y2 - (head * 0.7) * Math.sin(ang)} stroke={color} strokeWidth={width} />
      <path d={`M${x2},${y2}L${hx1},${hy1}L${hx2},${hy2}Z`} fill={color} />
    </g>
  );
}

/** Standalone profile view used by the Airframe page. */
export function RocketProfileView({
  rocket,
  layout,
  width,
  cg,
  cp,
  selectedId,
  onSelect,
  dimension,
  formatLength,
  maxHeight = 210,
}: {
  rocket: Rocket;
  layout: Layout;
  width: number;
  cg?: number;
  cp?: number;
  selectedId?: string | null;
  onSelect?: (id: string | null) => void;
  dimension?: boolean;
  formatLength?: (m: number) => string;
  maxHeight?: number;
}) {
  const ml = 28;
  const mr = 28;
  const x0 = Math.min(0, layout.xMin);
  const x1 = Math.max(layout.xMax, 0.01);
  const ext = radialExtent(rocket, layout);
  let k = (width - ml - mr) / (x1 - x0);
  // Keep the drawing within maxHeight by limiting the scale (keeps true aspect ratio).
  const bodyH = 2 * ext * k;
  if (bodyH > maxHeight - 70) k = (maxHeight - 70) / (2 * ext);
  const drawnW = (x1 - x0) * k;
  const offset = ml + (width - ml - mr - drawnW) / 2;
  const sx = (x: number) => offset + (x - x0) * k;
  const top = 26;
  const cy = top + ext * k;
  const height = cy + ext * k + (dimension ? 44 : 20);
  return (
    <svg width={width} height={height} role="img" aria-label={`Side view of ${rocket.name}`} onClick={() => onSelect?.(null)} style={{ display: 'block' }}>
      <line x1={sx(x0) - 10} x2={sx(x1) + 10} y1={cy} y2={cy} stroke="var(--rule-strong)" strokeDasharray="12 3 2 3" strokeWidth={0.8} />
      <RocketShapes rocket={rocket} layout={layout} sx={sx} k={k} cy={cy} opts={{ selectedId, onSelect: onSelect ? (id) => onSelect(id) : undefined }} />
      {cg !== undefined && <CgSymbol x={sx(cg)} y={cy} />}
      {cp !== undefined && <CpSymbol x={sx(cp)} y={cy} />}
      {dimension && (
        <g>
          {(() => {
            const yd = cy + ext * k + 26;
            const a = sx(0);
            const b = sx(layout.stackLength);
            return (
              <>
                <line x1={a} x2={a} y1={cy + ext * k + 8} y2={yd + 6} stroke="var(--ink-3)" strokeWidth={0.8} />
                <line x1={b} x2={b} y1={cy + 2} y2={yd + 6} stroke="var(--ink-3)" strokeWidth={0.8} />
                <Arrow x1={(a + b) / 2} y1={yd} x2={a} y2={yd} color="var(--ink-2)" width={0.9} head={6} />
                <Arrow x1={(a + b) / 2} y1={yd} x2={b} y2={yd} color="var(--ink-2)" width={0.9} head={6} />
                <text x={(a + b) / 2} y={yd - 4} textAnchor="middle" fontSize={11} fill="var(--ink-2)" className="num" paintOrder="stroke" stroke="#fff" strokeWidth={4}>
                  {formatLength ? formatLength(layout.stackLength) : layout.stackLength.toFixed(3)}
                </text>
              </>
            );
          })()}
        </g>
      )}
    </svg>
  );
}

/**
 * Free-body load diagram: the rocket with aerodynamic normal forces (below,
 * pushing up), distributed inertia loads (above), drag and thrust (axial).
 * Uses the same horizontal scale as the aligned plots below it.
 */
/**
 * The airframe outline bent to its elastic deflection, drawn `scale` times
 * larger than it is. Fins move with the body at their station.
 */
function DeformedShape({ rocket, layout, sx, k, cy, d, scale }: { rocket: Rocket; layout: Layout; sx: (x: number) => number; k: number; cy: number; d: Deflection; scale: number }) {
  const xa = d.x[0];
  const xb = d.x[d.x.length - 1];
  const yc = (x: number) => cy - valueAt(d.x, d.v, Math.min(Math.max(x, xa), xb)) * scale * k;
  const radiusAt = (x: number) => {
    for (const s of layout.stack) if (x >= s.x0 && x <= s.x1) return stackRadiusAt(rocket, s.c, x - s.x0);
    return 0;
  };
  const n = 160;
  const top: string[] = [];
  const bot: string[] = [];
  const mid: string[] = [];
  for (let i = 0; i <= n; i++) {
    const x = xa + ((xb - xa) * i) / n;
    const r = radiusAt(x) * k;
    const y = yc(x);
    top.push(`${sx(x).toFixed(1)},${(y - r).toFixed(1)}`);
    bot.unshift(`${sx(x).toFixed(1)},${(y + r).toFixed(1)}`);
    mid.push(`${sx(x).toFixed(1)},${y.toFixed(1)}`);
  }
  const fins: ReactNode[] = [];
  for (const c of rocket.components) {
    if (c.type !== 'finset') continue;
    const p = layout.placed.get(c.id);
    if (!p) continue;
    const parent = rocket.components.find((q) => q.id === c.parentId);
    const R = parent && isStack(parent) ? stackEndDiameters(rocket, parent).aft / 2 : layout.refDiameter / 2;
    const poly = finPolygon(c);
    for (const side of [-1, 1]) {
      const pts = poly.map(([a, h]) => `${sx(p.x0 + a).toFixed(1)},${(yc(p.x0 + a) + side * (R + h) * k).toFixed(1)}`).join(' ');
      fins.push(<polygon key={`${c.id}${side}`} points={pts} fill="var(--accent)" fillOpacity={0.08} stroke="var(--accent)" strokeWidth={1.4} strokeLinejoin="round" />);
    }
  }
  return (
    <g pointerEvents="none">
      {fins}
      <path d={`M${top.join('L')}L${bot.join('L')}Z`} fill="var(--accent)" fillOpacity={0.08} stroke="var(--accent)" strokeWidth={1.6} strokeLinejoin="round" />
      <path d={`M${mid.join('L')}`} fill="none" stroke="var(--accent)" strokeWidth={0.9} strokeDasharray="6 3" />
    </g>
  );
}

export function LoadDiagram({
  rocket,
  layout,
  loads,
  width,
  margin,
  xDomain,
  formatForce,
  formatLineLoad,
  formatAngle,
  showAxial = true,
  hoverX,
  deformed,
}: {
  rocket: Rocket;
  layout: Layout;
  loads: StationLoads;
  width: number;
  margin: { l: number; r: number };
  xDomain: [number, number];
  formatForce: (n: number) => string;
  formatLineLoad: (n: number) => string;
  formatAngle: (rad: number) => string;
  showAxial?: boolean;
  hoverX?: number | null;
  /** Elastic deflection and the exaggeration factor it is drawn at. */
  deformed?: { d: Deflection; scale: number } | null;
}) {
  const [x0, x1] = xDomain;
  const iw = width - margin.l - margin.r;
  const k = iw / (x1 - x0);
  const sx = (x: number) => margin.l + (x - x0) * k;
  const ext = radialExtent(rocket, layout);
  const bandH = 32;
  const top = 26 + bandH;
  // Room above and below the body for the exaggerated deflection.
  const defPad = deformed ? deformed.d.maxAbs * deformed.scale * k + 4 : 0;
  const cy = top + defPad + ext * k;
  const bottomBody = cy + ext * k;
  const arrowsTop = bottomBody + 8 + defPad;
  const arrowMax = 42;

  // Aero resultants. Each label goes in the first row where its estimated
  // width does not meet the label before it (up to four rows).
  const aero = loads.normal.breakdown.filter((b) => Math.abs(b.F) > 1e-9);
  const maxF = Math.max(1e-9, ...aero.map((b) => Math.abs(b.F)));
  const rowOf = new Map<number, number>();
  const labelX = new Map<number, number>();
  {
    const maxRows = 4;
    const lastRight = Array.from({ length: maxRows }, () => -Infinity);
    aero
      .map((b, i) => ({ i, X: sx(b.x), w: Math.max(b.label.length * 5.9, formatForce(b.F).length * 6.6) + 10 }))
      .sort((a, b) => a.X - b.X)
      .forEach(({ i, X, w }) => {
        const cx = Math.min(Math.max(X, w / 2), width - w / 2);
        let row = lastRight.findIndex((r) => cx - w / 2 >= r);
        if (row < 0) row = lastRight.indexOf(Math.min(...lastRight));
        lastRight[row] = cx + w / 2;
        rowOf.set(i, row);
        labelX.set(i, cx);
      });
  }
  const rows = Math.max(0, ...rowOf.values()) + 1;
  const height = arrowsTop + arrowMax + 34 + (rows - 1) * 28;
  const narrow = width < 560;

  // Inertia band (sampled)
  const wmax = Math.max(1e-9, ...loads.inertiaLine.map((v) => Math.abs(v)));
  const baseY = top - 6;
  const samples: Array<{ x: number; w: number }> = [];
  const stepPx = 13;
  const nS = Math.max(8, Math.floor(iw / stepPx));
  for (let i = 0; i <= nS; i++) {
    const x = x0 + ((x1 - x0) * i) / nS;
    // Average the line load over the sample window to avoid aliasing point masses.
    const half = (x1 - x0) / nS / 2;
    let sum = 0;
    let cnt = 0;
    for (let j = 0; j < loads.x.length; j++) {
      if (loads.x[j] >= x - half && loads.x[j] <= x + half) {
        sum += loads.inertiaLine[j];
        cnt++;
      }
    }
    samples.push({ x, w: cnt ? sum / cnt : 0 });
  }
  const sMax = Math.max(1e-9, ...samples.map((s) => Math.abs(s.w)));
  const len = (w: number) => (Math.abs(w) / sMax) * bandH;
  const curve = samples.map((s) => `${sx(s.x).toFixed(1)},${(baseY - len(s.w)).toFixed(1)}`).join('L');
  const bandPath = `M${sx(samples[0].x)},${baseY}L${curve}L${sx(samples[samples.length - 1].x)},${baseY}Z`;

  const alphaDeg = (loads.state.alpha * 180) / Math.PI;
  const windAng = Math.max(Math.abs(loads.state.alpha), (6 * Math.PI) / 180) * Math.sign(loads.state.alpha || 1);

  return (
    <svg width={width} height={height} role="img" aria-label="Free-body diagram of the airframe with aerodynamic and inertia loads" style={{ display: 'block', overflow: 'visible' }}>
      {/* inertia band */}
      <path d={bandPath} fill="var(--series-2)" opacity={0.1} />
      <path d={`M${curve}`} fill="none" stroke="var(--series-2)" strokeWidth={1.25} />
      <line x1={sx(x0)} x2={sx(x1)} y1={baseY} y2={baseY} stroke="var(--series-2)" strokeWidth={0.8} opacity={0.5} />
      {samples.map((s, i) => {
        const L = len(s.w);
        if (L < 4 || i % 2 === 1) return null;
        const X = sx(s.x);
        return s.w < 0 ? (
          <Arrow key={i} x1={X} y1={baseY - L} x2={X} y2={baseY} color="var(--series-2)" width={1.1} head={5} />
        ) : (
          <Arrow key={i} x1={X} y1={baseY} x2={X} y2={baseY - L} color="var(--series-2)" width={1.1} head={5} />
        );
      })}
      <text x={sx(x0)} y={14} fontSize={11.5} fill="var(--ink-2)">
        <tspan fontWeight={600} fill="var(--ink)">Inertia loads</tspan>
        <tspan dx={6}>{narrow ? `peak ${formatLineLoad(wmax)}` : `reacting the air loads, peak ${formatLineLoad(wmax)}`}</tspan>
      </text>

      {/* airframe */}
      <line x1={sx(x0) - 8} x2={sx(x1) + 8} y1={cy} y2={cy} stroke="var(--rule-strong)" strokeDasharray="12 3 2 3" strokeWidth={0.8} />
      <g opacity={deformed ? 0.45 : 1}>
        <RocketShapes rocket={rocket} layout={layout} sx={sx} k={k} cy={cy} opts={{ showInternals: !deformed, muted: true }} />
      </g>
      {deformed && <DeformedShape rocket={rocket} layout={layout} sx={sx} k={k} cy={cy} d={deformed.d} scale={deformed.scale} />}
      <CgSymbol x={sx(loads.mass.cg)} y={cy} r={6} label="" />
      <CpSymbol x={sx(loads.normal.xcp)} y={cy} r={6} label="" />

      {/* aero normal forces */}
      {aero.map((b, i) => {
        const L = 16 + (Math.abs(b.F) / maxF) * (arrowMax - 16);
        const X = sx(b.x);
        const y0 = arrowsTop + L;
        const row = rowOf.get(i) ?? 0;
        const yl = arrowsTop + (row === 0 ? L : arrowMax + 28 * row);
        const LX = labelX.get(i) ?? X;
        const dashed = b.kind === 'body';
        const color = 'var(--series-1)';
        return (
          <g key={i}>
            {b.F >= 0 ? (
              <Arrow x1={X} y1={y0} x2={X} y2={arrowsTop} color={color} width={dashed ? 1.5 : 2.25} head={8} />
            ) : (
              <Arrow x1={X} y1={arrowsTop} x2={X} y2={y0} color={color} width={2.25} head={8} />
            )}
            {yl > y0 && <line x1={X} x2={X} y1={y0 + 2} y2={yl + 3} stroke="var(--rule-strong)" strokeWidth={0.8} />}
            <text x={LX} y={yl + 14} textAnchor="middle" fontSize={11} fill="var(--ink-2)" paintOrder="stroke" stroke="#fff" strokeWidth={3}>
              {b.label}
            </text>
            <text x={LX} y={yl + 27} textAnchor="middle" fontSize={11.5} fontWeight={600} fill="var(--ink)" className="num" paintOrder="stroke" stroke="#fff" strokeWidth={3}>
              {formatForce(b.F)}
            </text>
          </g>
        );
      })}

      {/* axial */}
      {showAxial && loads.drag > 0 && (
        <g>
          <Arrow x1={sx(0) - 46} y1={cy} x2={sx(0) - 4} y2={cy} color="var(--ink-2)" width={1.75} head={7} />
          <text x={sx(0) - 48} y={cy - 7} textAnchor="start" fontSize={11} fill="var(--ink-2)" className="num">
            D {formatForce(loads.drag)}
          </text>
        </g>
      )}
      {showAxial && loads.thrust > 0 && (
        <g>
          <Arrow x1={sx(loads.thrustStation) + 46} y1={cy} x2={sx(loads.thrustStation) + 2} y2={cy} color="var(--ink-2)" width={1.75} head={7} />
          <text x={sx(loads.thrustStation) + 24} y={cy - 7} textAnchor="middle" fontSize={11} fill="var(--ink-2)" className="num">
            T {formatForce(loads.thrust)}
          </text>
        </g>
      )}

      {/* relative wind, in the title row so it never meets the inertia band */}
      {(() => {
        const label = narrow
          ? `α = ${formatAngle(loads.state.alpha)}`
          : `Relative wind, α = ${formatAngle(loads.state.alpha)}${Math.abs(alphaDeg) < 6 && width > 640 ? ' (angle exaggerated)' : ''}`;
        const L = 34;
        const xEnd = width - margin.r;
        const xa = xEnd - L;
        return (
          <g>
            <line x1={xa} y1={10} x2={xEnd} y2={10} stroke="var(--ink-3)" strokeDasharray="2 2" />
            <Arrow x1={xa} y1={10 + L * Math.sin(windAng)} x2={xa + L * Math.cos(windAng)} y2={10} color="var(--ink-2)" width={1.4} head={6} />
            <text x={xa - 8} y={14} textAnchor="end" fontSize={11} fill="var(--ink-2)">
              {label}
            </text>
          </g>
        );
      })()}

      {hoverX !== null && hoverX !== undefined && (
        <line x1={sx(hoverX)} x2={sx(hoverX)} y1={top - 4} y2={bottomBody + 4} stroke="var(--ink-2)" strokeWidth={1} pointerEvents="none" />
      )}
    </svg>
  );
}

/** Rocket silhouette on the aligned horizontal scale (same margins as the plots). */
export function RocketStrip({
  rocket,
  layout,
  width,
  margin,
  xDomain,
}: {
  rocket: Rocket;
  layout: Layout;
  width: number;
  margin: { l: number; r: number };
  xDomain: [number, number];
}) {
  const [x0, x1] = xDomain;
  const iw = width - margin.l - margin.r;
  const kx = iw / (x1 - x0);
  const ext = radialExtent(rocket, layout);
  // Always the same scale both ways: compressing radially distorts the shape.
  const k = kx;
  const sx = (x: number) => margin.l + (x - x0) * kx;
  const cy = 4 + ext * k;
  return (
    <svg width={width} height={cy * 2} role="img" aria-label="Rocket outline" style={{ display: 'block' }}>
      <RocketShapes rocket={rocket} layout={layout} sx={sx} k={k} cy={cy} opts={{ showInternals: true, muted: true }} />
    </svg>
  );
}
