/**
 * Publication figures: a plain description of a line chart (FigureSpec) that
 * the UI draws as SVG/PNG and the LaTeX export writes as pgfplots, so a figure
 * looks the same in the app and in a paper. Pure: no React, no DOM.
 */

import type { SweepResult } from './sweep';
import type { QuantityKind, UnitSystem } from './units';
import { toDisplay, unitOf } from './units';

export interface FigLabel {
  /** Plain text with Unicode (α, ·) for SVG. */
  text: string;
  /** LaTeX for pgfplots. */
  tex: string;
}

export interface FigSeries {
  name: string;
  x: number[];
  y: number[];
}

export interface FigRefLine {
  /** Value on the axis it is drawn across (y for horizontal, x for vertical). */
  value: number;
  label: FigLabel;
}

export interface FigureSpec {
  /** File name stem. */
  id: string;
  caption: string;
  xLabel: FigLabel;
  yLabel: FigLabel;
  series: FigSeries[];
  hLines?: FigRefLine[];
  vLines?: FigRefLine[];
  logY?: boolean;
  xMin?: number;
  xMax?: number;
  yMin?: number;
}

/** Fixed series order: app tokens first, then the validated dataviz slots. */
export const FIG_COLORS = ['#c8102e', '#2b5caa', '#00b894', '#f47230', '#6a4ce2', '#f2a600', '#008a17', '#ee7fac'];
/** Dash patterns (in pt) so series stay apart in greyscale print; pgfplots names alongside. */
export const FIG_DASH: Array<{ svg: string; tex: string }> = [
  { svg: '', tex: 'solid' },
  { svg: '4 2', tex: 'dashed' },
  { svg: '5 1.5 1 1.5', tex: 'dashdotted' },
  { svg: '1 1.5', tex: 'densely dotted' },
  { svg: '2.5 1.5', tex: 'densely dashed' },
  { svg: '6 2 1 2 1 2', tex: 'dashdotdotted' },
  { svg: '7 2.5', tex: 'loosely dashed' },
  { svg: '1 3', tex: 'loosely dotted' },
];
export const FIG_MARKS = ['circle', 'square', 'triangle', 'diamond', 'circle-open', 'square-open', 'triangle-open', 'diamond-open'] as const;
const TEX_MARKS = ['*', 'square*', 'triangle*', 'diamond*', 'o', 'square', 'triangle', 'diamond'];

const DEG = 180 / Math.PI;

function unitLabel(system: UnitSystem, kind: QuantityKind): FigLabel {
  const u = unitOf(system, kind).label;
  return { text: u, tex: u.replace('·', '$\\cdot$') };
}

function label(name: string, nameTex: string, system: UnitSystem, kind: QuantityKind): FigLabel {
  const u = unitLabel(system, kind);
  return { text: `${name} (${u.text})`, tex: `${nameTex} (${u.tex})` };
}

const AOA_LABEL: FigLabel = { text: 'Angle of attack, α (deg)', tex: 'Angle of attack, $\\alpha$ (deg)' };

/** Figures of an angle-of-attack sweep, in the given unit system. */
export function sweepFigures(sw: SweepResult, system: UnitSystem, proofFactor: number): FigureSpec[] {
  const a = sw.alpha.map((v) => v * DEG);
  const vLines: FigRefLine[] = [{ value: sw.base.alpha * DEG, label: { text: 'Design α', tex: 'Design $\\alpha$' } }];
  if (sw.alphaAllowable !== null) vLines.push({ value: sw.alphaAllowable * DEG, label: { text: 'Allowable α', tex: 'Allowable $\\alpha$' } });

  // Sections that come near their limit; the eight lowest at most.
  const finite = (ys: number[]) => ys.filter((y) => Number.isFinite(y) && y > 0);
  const relevant = sw.members
    .filter((m) => finite(m.sf).length > 1 && Math.min(...finite(m.sf)) < 100 * m.sfRequired)
    .sort((p, q) => Math.min(...finite(p.sf)) / p.sfRequired - Math.min(...finite(q.sf)) / q.sfRequired)
    .slice(0, FIG_COLORS.length);
  const required = [...new Set(relevant.map((m) => m.sfRequired))].sort((p, q) => p - q);
  // Number repeated names (two parts both called "Transition").
  const names = relevant.map((m) => m.name);
  const nameOf = (i: number) => {
    const same = names.filter((n) => n === names[i]).length;
    return same > 1 ? `${names[i]} ${names.slice(0, i + 1).filter((n) => n === names[i]).length}` : names[i];
  };
  const sf: FigureSpec = {
    id: 'factor-of-safety-vs-aoa',
    caption: 'Factor of safety against angle of attack (lowest of strength and buckling per section).',
    xLabel: AOA_LABEL,
    yLabel: { text: 'Factor of safety', tex: 'Factor of safety' },
    series: relevant.map((m, i) => ({ name: nameOf(i), x: a, y: m.sf.map((v) => (Number.isFinite(v) && v > 0 ? v : NaN)) })),
    hLines: required.map((r) => ({ value: r, label: { text: `Required SF ${r}`, tex: `Required SF ${r}` } })),
    vLines,
    logY: true,
    xMin: 0,
  };

  const mom: FigureSpec = {
    id: 'bending-moment-vs-aoa',
    caption: 'Peak bending moment against angle of attack.',
    xLabel: AOA_LABEL,
    yLabel: label('Peak bending moment', 'Peak bending moment', system, 'moment'),
    series: [
      { name: 'Detailed (inertia relief)', x: a, y: sw.peakMoment.map((v) => toDisplay(system, 'moment', v)) },
      ...(sw.nakkaMoment.some(Number.isFinite) ? [{ name: 'Nakka two-force method', x: a, y: sw.nakkaMoment.map((v) => toDisplay(system, 'moment', v)) }] : []),
    ],
    vLines,
    xMin: 0,
    yMin: 0,
  };

  const peq: FigureSpec = {
    id: 'equivalent-axial-load-vs-aoa',
    caption: `Equivalent axial load N + 2M/R of the worst tube, and the proof load (× ${proofFactor}).`,
    xLabel: AOA_LABEL,
    yLabel: label('Equivalent axial load', 'Equivalent axial load', system, 'force'),
    series: [
      { name: 'Limit, N + 2M/R', x: a, y: sw.peakPeq.map((v) => toDisplay(system, 'force', v)) },
      { name: `Proof load (× ${proofFactor})`, x: a, y: sw.peakPeq.map((v) => toDisplay(system, 'force', v * proofFactor)) },
    ],
    vLines,
    xMin: 0,
    yMin: 0,
  };
  return [sf, mom, peq];
}

// ---------------------------------------------------------------------------
// Axis helpers shared by the SVG renderer and pgfplots
// ---------------------------------------------------------------------------

export function niceLinearTicks(min: number, max: number, count = 6): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [];
  if (max <= min) return [min];
  const raw = (max - min) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const n = raw / mag;
  const step = (n < 1.5 ? 1 : n < 3 ? 2 : n < 7 ? 5 : 10) * mag;
  const out: number[] = [];
  for (let v = Math.ceil(min / step - 1e-9) * step; v <= max + step * 1e-9; v += step) out.push(Math.abs(v) < step * 1e-9 ? 0 : v);
  return out;
}

/** Raise max to the next tick of a nice scale from min. */
function roundUpToTick(min: number, max: number): number {
  const t = niceLinearTicks(min, max);
  if (t.length < 2) return max;
  const step = t[1] - t[0];
  return Math.ceil(max / step - 1e-9) * step;
}

export interface FigExtent {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

/** Data extent with nice limits (decades for a log axis). */
export function figureExtent(spec: FigureSpec): FigExtent {
  const xs = spec.series.flatMap((s) => s.x).filter(Number.isFinite);
  const ys = spec.series.flatMap((s) => s.y).filter((v) => Number.isFinite(v) && (!spec.logY || v > 0));
  for (const h of spec.hLines ?? []) ys.push(h.value);
  let x0 = spec.xMin ?? Math.min(...xs);
  let x1 = Math.max(...xs);
  if (!Number.isFinite(x0) || !Number.isFinite(x1) || x1 <= x0) [x0, x1] = [0, 1];
  x1 = roundUpToTick(x0, x1);
  let y0: number;
  let y1: number;
  if (spec.logY) {
    const lo = ys.length ? Math.min(...ys) : 1;
    const hi = ys.length ? Math.max(...ys) : 10;
    y0 = 10 ** Math.floor(Math.log10(lo));
    y1 = 10 ** Math.ceil(Math.log10(hi));
    if (y1 <= y0) y1 = y0 * 10;
    // Keep the plot readable: at most four decades above the lowest data.
    y1 = Math.min(y1, y0 * 1e4);
  } else {
    let lo = ys.length ? Math.min(...ys) : 0;
    const hi = ys.length ? Math.max(...ys) : 1;
    if (spec.yMin !== undefined) lo = Math.min(lo, spec.yMin);
    y0 = lo;
    y1 = roundUpToTick(lo, hi > lo ? hi : lo + 1);
  }
  return { x0, x1, y0, y1 };
}

// ---------------------------------------------------------------------------
// CSV and pgfplots
// ---------------------------------------------------------------------------

function csvCell(s: string): string {
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Long-form CSV: x, then one column per series (series share x here). */
export function figureCsv(spec: FigureSpec): string {
  const x = spec.series[0]?.x ?? [];
  const head = [spec.xLabel.text, ...spec.series.map((s) => s.name)].map(csvCell).join(',');
  const rows = x.map((xv, i) => [xv, ...spec.series.map((s) => s.y[i])].map((v) => (Number.isFinite(v) ? String(+v.toPrecision(8)) : '')).join(','));
  return [head, ...rows].join('\n') + '\n';
}

export function texEscape(s: string): string {
  return s
    .replace(/\\/g, '\\textbackslash{}')
    .replace(/([&%$#_{}])/g, '\\$1')
    .replace(/~/g, '\\textasciitilde{}')
    .replace(/\^/g, '\\textasciicircum{}')
    .replace(/α/g, '$\\alpha$')
    .replace(/·/g, '$\\cdot$')
    .replace(/×/g, '$\\times$')
    .replace(/−/g, '-')
    .replace(/°/g, '$^\\circ$');
}

/** \definecolor lines for the figure palette (put in the preamble). */
export function texColorDefs(): string {
  return FIG_COLORS.map((c, i) => `\\definecolor{fig${String.fromCharCode(65 + i)}}{HTML}{${c.slice(1).toUpperCase()}}`).join('\n');
}

function num(v: number): string {
  return String(+v.toPrecision(6));
}

/** A tikzpicture with one pgfplots axis. Needs \usepackage{pgfplots} and texColorDefs(). */
export function figurePgfplots(spec: FigureSpec, width = '\\linewidth', height = '0.62\\linewidth'): string {
  const e = figureExtent(spec);
  const opts = [
    `width=${width}`,
    `height=${height}`,
    `xlabel={${spec.xLabel.tex}}`,
    `ylabel={${spec.yLabel.tex}}`,
    `xmin=${num(e.x0)}, xmax=${num(e.x1)}`,
    `ymin=${num(e.y0)}, ymax=${num(e.y1)}`,
    spec.logY ? 'ymode=log, log basis y=10' : '',
    'tick align=inside, xtick pos=both, ytick pos=both',
    'grid=major, major grid style={draw=black!12, line width=0.3pt}',
    'every axis plot/.append style={line width=1pt}',
    'legend cell align=left',
    spec.series.length > 3
      ? 'legend columns=2, legend style={at={(0.5,-0.24)}, anchor=north, font=\\footnotesize, draw=none, /tikz/every even column/.append style={column sep=8pt}}'
      : 'legend style={font=\\footnotesize, draw=black!40, fill=white, fill opacity=0.9, text opacity=1}',
    'label style={font=\\small}, tick label style={font=\\footnotesize}',
    'unbounded coords=jump',
  ].filter(Boolean);
  const lines: string[] = ['\\begin{tikzpicture}', `\\begin{axis}[\n  ${opts.join(',\n  ')}\n]`];
  spec.series.forEach((s, i) => {
    const n = s.x.length;
    const every = Math.max(1, Math.round(n / 7));
    const style = [`color=fig${String.fromCharCode(65 + (i % 8))}`, FIG_DASH[i % 8].tex, `mark=${TEX_MARKS[i % 8]}`, `mark repeat=${every}`, `mark phase=${1 + (i % every)}`, 'mark size=1.4pt', 'mark options={solid}'];
    const pts = s.x.map((x, k) => (Number.isFinite(s.y[k]) && (!spec.logY || s.y[k] > 0) ? `(${num(x)},${num(s.y[k])})` : '(nan,nan)')).join(' ');
    lines.push(`\\addplot[${style.join(', ')}] coordinates {${pts}};`);
    lines.push(`\\addlegendentry{${texEscape(s.name)}}`);
  });
  const hl = [...(spec.hLines ?? [])].sort((p, q) => p.value - q.value);
  hl.forEach((h, i) => {
    // Two close lines: the lower label goes under its line.
    const next = hl[i + 1];
    const close = next !== undefined && (spec.logY ? next.value / h.value < 1.8 : (next.value - h.value) / (e.y1 - e.y0) < 0.06);
    lines.push(`\\addplot[black!70, dashed, line width=0.6pt, forget plot] coordinates {(${num(e.x0)},${num(h.value)}) (${num(e.x1)},${num(h.value)})};`);
    lines.push(`\\node[anchor=${close ? 'north' : 'south'} east, font=\\scriptsize, black!70] at (axis cs:${num(e.x1)},${num(h.value)}) {${h.label.tex}};`);
  });
  for (const v of spec.vLines ?? []) {
    lines.push(`\\addplot[black!55, densely dotted, line width=0.6pt, forget plot] coordinates {(${num(v.value)},${num(e.y0)}) (${num(v.value)},${num(e.y1)})};`);
    lines.push(`\\node[anchor=south west, rotate=90, font=\\scriptsize, black!70] at (axis cs:${num(v.value)},${num(e.y0)}) {${v.label.tex}};`);
  }
  lines.push('\\end{axis}', '\\end{tikzpicture}');
  return lines.join('\n');
}
