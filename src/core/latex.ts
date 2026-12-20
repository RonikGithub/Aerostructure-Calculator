/**
 * LaTeX export: a stand-alone .tex document of the calculations, with every
 * equation written out and its numbers substituted, tables of results and
 * pgfplots figures. Compiles with pdflatex (amsmath, booktabs, siunitx,
 * pgfplots). SI units throughout (mm, N, N·m, MPa), as in the engineering core.
 */

import type { AnalysisResult } from './analysis';
import { compressibilityBeta, finInterference, finMac, finRegime, finsetCna, finsetCnaSupersonic, FIN_SUBSONIC_MAX_MACH, FIN_SUPERSONIC_MIN_MACH } from './aero';
import { FLUTTER_DN_RATIO } from './flutter';
import type { FigureSpec } from './figures';
import { figurePgfplots, sweepFigures, texColorDefs, texEscape } from './figures';
import type { FlightInput } from './flight';
import { finArea, finCpFromRootLE, finMidChordLength, stackEndDiameters } from './geometry';
import { componentMass } from './mass';
import { getMaterial } from './materials';
import type { FinSet, Rocket } from './model';
import { COMPONENT_LABEL, isStack } from './model';
import type { AnalysisSettings } from './analysis';
import type { MemberCheck } from './structures';
import { FAILURE_MODE_LABEL } from './structures';
import type { SweepResult } from './sweep';
import { G0 } from './units';

const T = String.raw;
const DEG = 180 / Math.PI;

export interface LatexInput {
  rocket: Rocket;
  flight: FlightInput;
  settings: AnalysisSettings;
  res: AnalysisResult;
  sweep: SweepResult | null;
  /** YYYY-MM-DD */
  date: string;
}

// ---------------------------------------------------------------------------
// Number helpers
// ---------------------------------------------------------------------------

/** Plain number for siunitx: fixed decimals, or significant figures when d is undefined. */
export function n(v: number, d?: number): string {
  if (!Number.isFinite(v)) return v > 0 ? '\\ensuremath{\\infty}' : '\\ensuremath{-\\infty}';
  if (d !== undefined) return v.toFixed(d).replace(/^-0(\.0+)?$/, '0$1');
  const a = Math.abs(v);
  if (a === 0) return '0';
  if (a >= 1e6 || a < 1e-3) return v.toExponential(3).replace(/e\+?(-?)0*(\d+)/, 'e$1$2');
  return String(+v.toPrecision(4));
}
const mm = (m: number, d = 1) => T`\SI{${n(m * 1000, d)}}{\milli\metre}`;
const MPa = (pa: number, d = 2) => T`\SI{${n(pa / 1e6, d)}}{\mega\pascal}`;
const N_ = (f: number, d = 1) => T`\SI{${n(f, d)}}{\newton}`;
const Nm = (m: number, d = 2) => T`\SI{${n(m, d)}}{\newton\metre}`;
const kg = (m: number, d = 3) => T`\SI{${n(m, d)}}{\kilogram}`;
// Usable in text and in math mode.
const sf = (v: number) => (Number.isFinite(v) ? (v > 999 ? '\\ensuremath{>999}' : n(v, 2)) : '\\ensuremath{\\infty}');
const margin = (v: number) =>
  Number.isFinite(v) ? (v > 99 ? '\\ensuremath{>+99}' : `\\ensuremath{${v >= 0 ? '+' : '-'}}${n(Math.abs(v), 2)}`) : '---';
const esc = texEscape;

function row(cells: string[]): string {
  return `${cells.join(' & ')} \\\\`;
}

function table(spec: string, head: string[], rows: string[][], caption?: string): string {
  return [
    '\\begin{table}[htbp]',
    '\\centering',
    caption ? `\\caption{${caption}}` : '',
    '\\small',
    '\\begin{adjustbox}{max width=\\linewidth}',
    `\\begin{tabular}{${spec}}`,
    '\\toprule',
    row(head),
    '\\midrule',
    ...rows.map(row),
    '\\bottomrule',
    '\\end{tabular}',
    '\\end{adjustbox}',
    '\\end{table}',
  ]
    .filter(Boolean)
    .join('\n');
}

function figure(spec: FigureSpec, label: string): string {
  return ['\\begin{figure}[htbp]', '\\centering', figurePgfplots(spec, '0.92\\linewidth', '0.58\\linewidth'), `\\caption{${esc(spec.caption)}}`, `\\label{fig:${label}}`, '\\end{figure}'].join('\n');
}

/** Down-sample a station series for plotting (pgfplots slows with thousands of points). */
function thin(x: number[], ys: number[][], max = 160): { x: number[]; ys: number[][] } {
  const step = Math.max(1, Math.ceil(x.length / max));
  const idx = x.map((_, i) => i).filter((i) => i % step === 0 || i === x.length - 1);
  return { x: idx.map((i) => x[i]), ys: ys.map((y) => idx.map((i) => y[i])) };
}

// ---------------------------------------------------------------------------
// Document
// ---------------------------------------------------------------------------

export function latexReport({ rocket, flight, settings, res, sweep, date }: LatexInput): string {
  if (!res.ok || !res.structure || res.cases.length === 0) throw new Error('Run a complete analysis before exporting.');
  const S = res.structure;
  const L = res.layout;
  const c = res.cases[res.designIndex];
  const st = c.state;
  const A = L.refArea;
  const d = L.refDiameter;
  const qA = st.q * A;
  const out: string[] = [];
  const push = (...s: string[]) => out.push(...s);

  // ---- preamble ----
  push(
    T`\documentclass[11pt]{article}`,
    T`\usepackage[T1]{fontenc}`,
    T`\usepackage{lmodern}`,
    T`\usepackage[margin=1in]{geometry}`,
    T`\usepackage{amsmath,amssymb}`,
    T`\usepackage{booktabs}`,
    T`\usepackage{adjustbox}`,
    T`\usepackage{siunitx}`,
    T`\sisetup{group-separator={,}, group-minimum-digits=4, per-mode=symbol}`,
    T`\usepackage{xcolor}`,
    T`\usepackage{pgfplots}`,
    T`\pgfplotsset{compat=1.17}`,
    T`\usepackage{caption}`,
    T`\usepackage[hidelinks]{hyperref}`,
    texColorDefs(),
    '',
    T`\title{Aerostructural analysis of ${esc(rocket.name)}}`,
    T`\author{Aerostructure Calculator}`,
    T`\date{${date}}`,
    '',
    T`\begin{document}`,
    T`\maketitle`,
    '',
  );

  // ---- summary ----
  const gov = S.governing;
  push(
    T`\section*{Summary}`,
    T`\begin{itemize}`,
    T`\item Lowest margin of safety: ${margin(S.minMargin)}${gov ? `, ${esc(gov.name)} (${esc(gov.mode.toLowerCase())})` : ''}.`,
    T`\item Peak bending moment ${Nm(Math.abs(c.peaks.moment))} at $x = ${n(c.peaks.momentAt * 1000, 0)}$\,mm; peak compression ${N_(c.peaks.compression, 0)} at $x = ${n(c.peaks.compressionAt * 1000, 0)}$\,mm.`,
    sweep
      ? T`\item Allowable angle of attack at the design condition: ${sweep.alphaAllowable === null ? T`above \ang{${n(sweep.alpha[sweep.alpha.length - 1] * DEG, 1)}} (the sweep limit)` : T`\ang{${n(sweep.alphaAllowable * DEG, 2)}}, set by ${esc(sweep.allowableBy ?? '')}`}.`
      : '',
    T`\item Required factor of safety: ${settings.structure.sfMode === 'nakka' ? '2 for metals and 3 for non-metals (Nakka)' : n(settings.structure.sfCustom, 2)}, on ${settings.structure.allowable} strength.`,
    T`\end{itemize}`,
    T`Stations $x$ are measured aft from the nose tip. Axial force is positive in compression.`,
    '',
  );

  // ---- 1. configuration ----
  push(T`\section{Configuration}`);
  const stackRows = rocket.components.filter(isStack).map((p) => {
    const pl = L.placed.get(p.id)!;
    const e = stackEndDiameters(rocket, p);
    const dia = Math.abs(e.fore - e.aft) < 1e-9 ? n(e.aft * 1000, 1) : `${n(e.fore * 1000, 1)} $\\to$ ${n(e.aft * 1000, 1)}`;
    const mat = getMaterial(p.materialId, rocket.customMaterials);
    return [esc(p.name), esc(COMPONENT_LABEL[p.type]), `${n(pl.x0 * 1000, 0)}--${n(pl.x1 * 1000, 0)}`, dia, n(p.wallThickness * 1000, 2), esc(mat.name), n(componentMass(rocket, L, p, 1), 3)];
  });
  push(table('llrrrlr', ['Part', 'Type', 'Station (mm)', 'OD (mm)', 'Wall (mm)', 'Material', 'Mass (kg)'], stackRows, 'Airframe stack, nose to tail.'));
  const attRows = rocket.components
    .filter((p) => !isStack(p))
    .map((p) => {
      const pl = L.placed.get(p.id);
      return [esc(p.name), esc(p.type === 'mass' && p.kind === 'motor' ? 'Motor' : COMPONENT_LABEL[p.type]), pl ? `${n(pl.x0 * 1000, 0)}--${n(pl.x1 * 1000, 0)}` : '---', n(componentMass(rocket, L, p, 1), 3)];
    });
  if (attRows.length) push(table('llrr', ['Component', 'Type', 'Station (mm)', 'Mass (kg)'], attRows, 'Attached components (masses as used, propellant loaded).'));
  push(
    table(
      'lrr',
      ['', 'Loaded', 'Burnout'],
      [
        ['Mass (kg)', n(res.massLoaded.mass, 3), n(res.massBurnout.mass, 3)],
        ['CG, $x_{cg}$ (mm)', n(res.massLoaded.cg * 1000, 1), n(res.massBurnout.cg * 1000, 1)],
        [T`Pitch inertia, $I_{cg}$ (\si{\kilogram\metre\squared})`, n(res.massLoaded.Icg, 4), n(res.massBurnout.Icg, 4)],
        ['CP, Barrowman (mm)', n(res.stabilityLoaded.cp * 1000, 1), n(res.stabilityBurnout.cp * 1000, 1)],
        ['Static margin (cal)', n(res.stabilityLoaded.margin, 2), n(res.stabilityBurnout.margin, 2)],
      ],
      T`Mass properties. Length ${mm(L.stackLength)}, reference diameter $d = ${n(d * 1000, 2)}$\,mm.`,
    ),
    '',
  );

  // ---- 2. design condition ----
  push(T`\section{Design condition}`);
  const src =
    flight.source === 'velocity'
      ? T`maximum velocity ${T`\SI{${n(flight.velocity, 1)}}{\metre\per\second}`} at ${T`\SI{${n(flight.altitude, 0)}}{\metre}`} above ground`
      : flight.source === 'q'
        ? T`dynamic pressure ${T`\SI{${n(flight.q / 1000, 2)}}{\kilo\pascal}`} at Mach ${n(flight.mach, 2)}`
        : T`flight data ${esc(flight.csv?.fileName ?? '')}, ${res.cases.length} instants of the ascent; the governing instant (largest bending moment) is ${esc(st.label)}`;
  push(
    T`The design case is the ${src}.`,
    T`\begin{align}`,
    T`q &= \tfrac{1}{2}\rho V^2 = \SI{${n(st.q / 1000, 3)}}{\kilo\pascal}, & M &= ${n(st.mach, 3)}, \\`,
    T`\alpha &= \ang{${n(st.alpha * DEG, 2)}}, & a_s &= \SI{${n(c.aSensed, 2)}}{\metre\per\second\squared} = ${n(c.aSensed / G0, 2)}\,g_0,`,
    T`\end{align}`,
    T`with the propellant ${st.propellantFraction >= 0.999 ? 'fully loaded' : st.propellantFraction <= 0.001 ? 'burnt out' : `${n(st.propellantFraction * 100, 0)}\\,\\% remaining`} (rocket mass ${kg(c.mass.mass)}, CG at ${mm(c.mass.cg)}).`,
    '',
  );

  // ---- 3. normal force ----
  push(
    T`\section{Aerodynamic normal force (Barrowman)}`,
    T`Each component carries a normal force $N_i = q\,A_\text{ref}\,(C_{N\alpha})_i\,\alpha$ with`,
    T`\begin{equation}`,
    T`A_\text{ref} = \frac{\pi d^2}{4} = \frac{\pi\,(\SI{${n(d, 4)}}{\metre})^2}{4} = \SI{${n(A * 1e4, 3)}}{\centi\metre\squared}, \qquad q A_\text{ref}\,\alpha = \SI{${n(qA * st.alpha, 2)}}{\newton}.`,
    T`\end{equation}`,
    T`The nose has $(C_{N\alpha})_N = 2\,(d_\text{base}/d)^2$ per radian, distributed by slender-body theory $\mathrm{d}N/\mathrm{d}x = 2 q\alpha\,\mathrm{d}S/\mathrm{d}x$; transitions take $(C_{N\alpha})_T = 2(S_\text{aft} - S_\text{fore})/A_\text{ref}$ the same way.`,
  );
  const fins = rocket.components.filter((p): p is FinSet => p.type === 'finset');
  const reg = finRegime(st.mach, settings.aero.compressibility);
  for (const f of fins) {
    const parent = rocket.components.find((p) => p.id === f.parentId);
    const R = parent && isStack(parent) ? stackEndDiameters(rocket, parent).aft / 2 : d / 2;
    const s = f.span;
    const l = finMidChordLength(f);
    const K = finInterference(f, R);
    const Msub = reg.regime === 'subsonic' ? st.mach : FIN_SUBSONIC_MAX_MACH;
    const beta = settings.aero.compressibility ? compressibilityBeta(Msub) : 1;
    const term = (beta * 2 * l) / (f.rootChord + f.tipChord);
    const cnaSub = (K * 4 * f.count * (s / d) ** 2) / (1 + Math.sqrt(1 + term * term));
    push(
      T`For ${esc(f.name)} ($n = ${f.count}$, $s = ${n(s * 1000, 1)}$\,mm, $C_r = ${n(f.rootChord * 1000, 1)}$\,mm, $C_t = ${n(f.tipChord * 1000, 1)}$\,mm, mid-chord length $l_m = ${n(l * 1000, 1)}$\,mm, body radius $R = ${n(R * 1000, 1)}$\,mm):`,
      T`\begin{align}`,
      T`K_{fb} &= 1 + \frac{${f.count <= 4 ? '' : '0.5\\,'}R}{s + R} = ${n(K, 4)}, \qquad \beta = \sqrt{1 - M^2} = ${n(beta, 4)}${settings.aero.compressibility ? (reg.regime === 'subsonic' ? '' : `\\ (M = ${n(FIN_SUBSONIC_MAX_MACH, 1)})`) : '\\ (\\text{not applied})'},\\`,
      T`(C_{N\alpha})_{F,\text{sub}} &= K_{fb}\,\frac{4n\,(s/d)^2}{1 + \sqrt{1 + \left(\dfrac{2\beta l_m}{C_r + C_t}\right)^2}} = ${n(K, 4)} \times \frac{4 \cdot ${f.count}\,(${n(s / d, 4)})^2}{1 + \sqrt{1 + (${n(term, 4)})^2}} = ${n(cnaSub, 4)}.`,
      T`\end{align}`,
    );
    if (reg.regime !== 'subsonic') {
      const Msup = Math.max(st.mach, FIN_SUPERSONIC_MIN_MACH);
      const bs = Math.sqrt(Msup * Msup - 1);
      const Sf = finArea(f);
      const cnaSup = finsetCnaSupersonic(f, R, d, Msup);
      const { mac, xLE } = finMac(f);
      push(
        T`Above Mach ${n(FIN_SUPERSONIC_MIN_MACH, 1)} each panel follows linearised supersonic (Ackeret) thin-plate theory, $C_{N\alpha} = 4/\sqrt{M^2 - 1}$ on its own area $S_F = \SI{${n(Sf * 1e4, 3)}}{\centi\metre\squared}$, with $n/2$ effective panels and the CP at the mid-chord of the mean aerodynamic chord ($\bar c = ${n(mac * 1000, 1)}$\,mm, leading edge ${n(xLE * 1000, 1)}\,mm aft of the root LE):`,
        T`\begin{equation}`,
        T`(C_{N\alpha})_{F,\text{sup}} = K_{fb}\,\frac{n}{2}\,\frac{4}{\sqrt{M^2 - 1}}\,\frac{S_F}{A_\text{ref}} = ${n(K, 4)} \times \frac{${f.count}}{2} \times \frac{4}{${n(bs, 4)}} \times \frac{${n(Sf * 1e4, 3)}}{${n(A * 1e4, 3)}} = ${n(cnaSup, 4)}${reg.regime === 'transonic' ? `\\quad (M = ${n(Msup, 1)})` : ''}.`,
        T`\end{equation}`,
      );
      if (reg.regime === 'transonic') {
        const cna = finsetCna(f, R, d, st.mach, true);
        push(
          T`At $M = ${n(st.mach, 3)}$ the two are blended linearly between Mach ${n(FIN_SUBSONIC_MAX_MACH, 1)} and ${n(FIN_SUPERSONIC_MIN_MACH, 1)} (weight $w = ${n(reg.w, 3)}$ on the supersonic value): $(C_{N\alpha})_F = ${n(cnaSub, 4)} + ${n(reg.w, 3)}\,(${n(cnaSup, 4)} - ${n(cnaSub, 4)}) = ${n(cna, 4)}$. The CP is blended the same way between Barrowman's ${n(finCpFromRootLE(f) * 1000, 1)}\,mm and ${n((xLE + mac / 2) * 1000, 1)}\,mm aft of the root LE.`,
        );
      }
    }
  }
  const nfRows = c.normal.breakdown.map((b) => {
    const con = res.aero.contributions.find((x) => x.id === b.componentId && x.kind === b.kind);
    return [esc(b.label), con ? n(con.cna, 4) : '---', n(b.x * 1000, 1), n(b.F, 2)];
  });
  nfRows.push(['\\textbf{Total}', n(res.aero.cna, 4), n(c.normal.xcp * 1000, 1), `\\textbf{${n(c.normal.total, 2)}}`]);
  push(table('lrrr', ['Component', T`$C_{N\alpha}$ (1/rad)`, '$x_{cp}$ (mm)', '$N$ (N)'], nfRows, T`Normal forces at the design condition. The total $C_{N\alpha}$ is the linear (Barrowman) value.`));
  if (settings.aero.bodyLift) push(T`Body lift (Galejs, $C_N = K\,(A_\text{plan}/A_\text{ref})\,\alpha^2$, $K = 1.1$) is included in the total.`);
  push('');

  // ---- 4. inertia relief and diagrams ----
  const Vend = c.shear[c.shear.length - 1];
  const Mend = c.moment[c.moment.length - 1];
  push(
    T`\section{Inertia relief, shear and bending}`,
    T`The rocket is a free body: the normal forces are reacted by a lateral acceleration and a pitch acceleration acting on the real mass distribution (Nakka, RD\_body Fig.~2--3):`,
    T`\begin{equation}`,
    T`a_n = \frac{\sum N_i}{m} = \frac{${n(c.normal.total, 2)}}{${n(c.mass.mass, 3)}} = \SI{${n(c.lateralAccel, 3)}}{\metre\per\second\squared}, \qquad \ddot\theta = \frac{M_{cg}}{I_{cg}} = \SI{${n(c.pitchAccel, 3)}}{\radian\per\second\squared}.`,
    T`\end{equation}`,
    T`Shear $V(x)$ is the sum of lateral forces forward of the cut and $M(x) = \sum F_j (x - x_j)$. Peak values are $|V|_\text{max} = ${N_(Math.abs(c.peaks.shear))}$ at $x = ${n(c.peaks.shearAt * 1000, 0)}$\,mm and $|M|_\text{max} = ${Nm(Math.abs(c.peaks.moment))}$ at $x = ${n(c.peaks.momentAt * 1000, 0)}$\,mm. Equilibrium check at the tail: $V(L) = ${n(Vend, 3)}$\,N, $M(L) = ${n(Mend, 3)}$\,N\,m.`,
    '',
  );
  const xs = c.x.map((v) => v * 1000);
  const t1 = thin(xs, [c.shear, c.moment, c.axial]);
  const posLabel = { text: 'Station from nose tip (mm)', tex: 'Station from nose tip, $x$ (mm)' };
  const nk = res.nakka;
  const momentSeries = [{ name: 'Detailed (inertia relief)', x: t1.x, y: t1.ys[1] }];
  if (nk) {
    const xn = t1.x.map((x) => x / 1000);
    momentSeries.push({ name: 'Nakka two-force method', x: t1.x, y: xn.map((x) => (x >= nk.xNoseCp && x <= nk.xFinCp ? nk.result.moment(x - nk.xNoseCp) : NaN)) });
  }
  push(
    figure({ id: 'shear', caption: 'Shear force along the airframe at the design condition.', xLabel: posLabel, yLabel: { text: 'Shear force (N)', tex: 'Shear force, $V$ (N)' }, series: [{ name: 'Shear', x: t1.x, y: t1.ys[0] }], xMin: 0 }, 'shear'),
    figure({ id: 'moment', caption: 'Bending moment along the airframe at the design condition.', xLabel: posLabel, yLabel: { text: 'Bending moment (N·m)', tex: 'Bending moment, $M$ (N\\,m)' }, series: momentSeries, xMin: 0 }, 'moment'),
    figure({ id: 'axial', caption: 'Axial force along the airframe (positive in compression).', xLabel: posLabel, yLabel: { text: 'Axial force (N)', tex: 'Axial force, $N$ (N)' }, series: [{ name: 'Axial', x: t1.x, y: t1.ys[2] }], xMin: 0 }, 'axial'),
    '',
  );

  // ---- 5. Nakka two-force ----
  push(T`\section{Nakka two-force method (RD\_body Eq.~4--8)}`);
  if (nk) {
    const r = nk.result;
    push(
      T`The nose force $N_N$ acts at the nose CP and the fin force $N_F$ at the fin CP, reacted by uniform inertia loads $w_1$ forward of the CG and $w_2$ aft of it. With $x_1 = x_{cg} - x_N = ${n(nk.x1 * 1000, 1)}$\,mm and $x_2 = x_F - x_{cg} = ${n(nk.x2 * 1000, 1)}$\,mm:`,
      T`\begin{align}`,
      T`N_N &= q A_\text{ref} (C_{N\alpha})_N \alpha = ${N_(nk.Nn, 2)}, \qquad N_F = q A_\text{ref} (C_{N\alpha})_F \alpha = ${N_(nk.Nf, 2)},\\`,
      T`N_N + N_F &= w_1 x_1 + w_2 x_2, \qquad -N_N x_1 + N_F x_2 + \tfrac{1}{2} w_1 x_1^2 - \tfrac{1}{2} w_2 x_2^2 = 0,\\`,
      T`w_1 &= \SI{${n(r.w1, 2)}}{\newton\per\metre}, \qquad w_2 = \SI{${n(r.w2, 2)}}{\newton\per\metre},\\`,
      T`M(x) &= N_N x - \tfrac{1}{2} w_1 x^2 \quad (0 \le x \le x_1), \qquad M_\text{max} = ${Nm(Math.abs(r.Mmax))} \text{ at } ${n(r.xMmax * 1000, 1)}\,\text{mm aft of the nose CP}.`,
      T`\end{align}`,
      T`The detailed method gives ${Nm(Math.abs(c.peaks.moment))}, so the hand method is ${n(Math.abs(r.Mmax) / Math.max(Math.abs(c.peaks.moment), 1e-12), 2)} times the detailed moment.`,
    );
  } else push(T`Not applicable: the method needs a nose cone, fins, and the CG between the nose CP and the fin CP.`);
  push('');

  // ---- 6. axial ----
  push(
    T`\section{Axial load (Nakka fusestru, RD\_body Eq.~11--12)}`,
    T`\begin{equation}`,
    T`N(x) = m_\text{fwd}(x)\,a_s + D_\text{fwd}(x) - T_\text{fwd}(x), \qquad a_s = \frac{T - D}{m},`,
    T`\end{equation}`,
    T`with drag $D = q A_\text{ref} C_D = ${n(st.q / 1000, 3)}\times10^3 \cdot ${n(A, 6)} \cdot ${n(c.cd, 3)} = ${N_(c.drag)}$ applied ${settings.dragDistribution === 'nose' ? 'at the nose tip (conservative)' : 'in proportion to wetted area'} and thrust $T = ${N_(c.thrust)}$ at the motor's aft end ($x = ${n(c.thrustStation * 1000, 0)}$\,mm). Peak compression ${N_(c.peaks.compression, 0)} at $x = ${n(c.peaks.compressionAt * 1000, 0)}$\,mm.`,
    '',
  );

  // ---- 7. section checks ----
  push(
    T`\section{Section stresses and buckling (RD\_body Eq.~9--13, NASA SP-8007)}`,
    T`At each station the extreme-fibre stress is $f = N/A + |M| c/I$ and the strength factor of safety is $\mathit{SF} = \sigma_\text{allow}/f$. Shell buckling uses the SP-8007 knockdown $\gamma$ with the interaction $R_c + R_b \le 1$. Margin of safety $= \mathit{SF}/\mathit{SF}_\text{req} - 1$.`,
  );
  const tubes = S.members.filter((m) => m.kind === 'tube');
  for (const m of tubes) push(memberBlock(m));
  push(
    table(
      'lrrrrrrr',
      ['Section', 'OD $\\times$ t (mm)', '$D/t$', 'Governs', '$\\mathit{SF}$', '$\\mathit{SF}_\\text{req}$', 'Margin', ''],
      S.members.map((m) => [
        esc(m.name),
        `${n(m.section.Do * 1000, 1)} $\\times$ ${n(m.section.t * 1000, 2)}`,
        n(m.Dt, 0),
        esc(FAILURE_MODE_LABEL[m.governing.mode]),
        sf(m.governing.sf),
        n(m.sfRequired, 1),
        margin(m.governing.margin),
        m.status === 'pass' ? 'Pass' : 'Fail',
      ]),
      'Section checks. Nose cones and transitions are checked for wall stress at the local radius; conical-shell buckling is not evaluated.',
    ),
    '',
  );

  // ---- 8. joints ----
  push(T`\section{Joints (RD\_body Eq.~15--16)}`, T`The whole bending moment at a joint plane passes through the coupler or shoulder. Nakka sizes it for a section modulus at least that of the tube, $Z_c \ge Z_t$, and a length of about two calibres.`);
  push(
    table(
      'lllrrrrl',
      ['Joint (mm)', 'Between', 'Carried by', '$M$ (N\\,m)', '$Z_c/Z_t$', '$\\mathit{SF}$', 'Margin', ''],
      S.joints.map((j) => [
        n(j.x * 1000, 0),
        `${esc(j.fwdName)} / ${esc(j.aftName)}`,
        j.elementKind === 'none' ? 'None' : j.elementKind === 'bonded' ? 'Bonded (one piece)' : esc(j.elementName),
        n(Math.abs(j.M), 2),
        j.elementKind === 'none' || !Number.isFinite(j.zRatio) ? '---' : n(j.zRatio, 2),
        j.elementKind === 'none' || j.elementKind === 'bonded' ? '---' : sf(j.sfStrength),
        Number.isFinite(j.margin) ? margin(j.margin) : '---',
        j.status === 'pass' ? 'Pass' : j.status === 'caution' ? 'Caution' : 'Fail',
      ]),
      'Joint checks.',
    ),
    '',
  );

  // ---- flutter ----
  if (S.flutter.length) {
    push(
      T`\section{Fin flutter (NACA TN 4197)}`,
      T`Martin's flutter boundary, with $D_N/p_0 = 24\varepsilon\gamma/\pi = ${n(FLUTTER_DN_RATIO, 3)}$ ($\varepsilon = 0.25$, $\gamma = 1.4$), panel aspect ratio $\mathit{AR} = s^2/S$, taper $\lambda = C_t/C_r$, thickness ratio $t/c$ on the root chord, in-plane shear modulus $G$ and local static pressure $p = 2q/(\gamma M^2)$:`,
      T`\begin{equation}`,
      T`V_f = a\,\sqrt{\frac{G}{\dfrac{D_N}{p_0}\,p\,\dfrac{\mathit{AR}^3\,(\lambda + 1)}{2\,(\mathit{AR} + 2)\,(t/c)^3}}}, \qquad \frac{V_f}{V} \ge ${n(settings.structure.flutterFactor ?? 1.15, 2)}.`,
      T`\end{equation}`,
    );
    for (const f of S.flutter) {
      const r = f.ratios;
      const X = FLUTTER_DN_RATIO * f.pressure * r.AR ** 3 * (r.lambda + 1) / (2 * (r.AR + 2) * r.tOverC ** 3);
      push(
        T`For ${esc(f.name)} (${esc(f.materialName)}, $G = \SI{${n(f.G / 1e9, 3)}}{\giga\pascal}$, $\mathit{AR} = ${n(r.AR, 3)}$, $\lambda = ${n(r.lambda, 3)}$, $t/c = ${n(r.tOverC, 4)}$) at ${esc(f.label)} ($M = ${n(f.mach, 3)}$, $p = \SI{${n(f.pressure / 1000, 3)}}{\kilo\pascal}$):`,
        T`\begin{equation}`,
        T`\frac{V_f}{a} = \sqrt{\frac{${n(f.G / 1e9, 3)}\times10^{9}}{${n(X / 1e9, 4)}\times10^{9}}} = ${n(f.flutterMach, 3)}${f.flutterVelocity !== null ? `, \\qquad V_f = \\SI{${n(f.flutterVelocity, 0)}}{\\metre\\per\\second}` : ''}, \qquad \frac{V_f}{V} = ${n(f.ratio, 3)}, \quad \text{margin } ${margin(f.margin)}.`,
        T`\end{equation}`,
      );
    }
  }

  // ---- 9. sizing and proof ----
  const pf = settings.structure.proofFactor;
  push(
    T`\section{Sizing and proof test}`,
    T`The equivalent axial load combines compression and bending into one test load, $P_\text{eq} = N + |M|\,cA/I \approx N + 2|M|/R$ for a thin wall. The proof load is $P_\text{proof} = k\,P_\text{eq}$ with $k = ${n(pf, 2)}$. A bend test over the tube length $L$ reaches the proof moment $k M$ with a centre load $F_3 = 4kM/L$ (three-point) or a total load $F_4 = 8kM/L$ (four-point, quarter points).`,
    table(
      'lrrrrrr',
      ['Tube', 'Wall (mm)', '$t_\\text{min}$ (mm)', '$P_\\text{eq}$ (N)', '$P_\\text{proof}$ (N)', '$kM$ (N\\,m)', '$F_3$ / $F_4$ (N)'],
      tubes.map((m) => [
        esc(m.name),
        n(m.section.t * 1000, 2),
        m.tMin === null ? '---' : n(m.tMin * 1000, 2),
        n(m.proof?.peq ?? 0, 0),
        n(m.proof?.proofLoad ?? 0, 0),
        n(m.proof?.mProof ?? 0, 1),
        `${n(m.proof?.f3pt ?? 0, 0)} / ${n(m.proof?.f4pt ?? 0, 0)}`,
      ]),
      'Minimum wall for zero margin (loads held fixed) and proof-test loads.',
    ),
    '',
  );

  // ---- 10. sweep ----
  if (sweep) {
    const figs = sweepFigures(sweep, 'SI', pf);
    push(
      T`\section{Angle-of-attack sweep}`,
      T`The flight state of the design condition ($q = \SI{${n(sweep.base.q / 1000, 3)}}{\kilo\pascal}$, $M = ${n(sweep.base.mach, 3)}$) is held fixed and $\alpha$ is varied from \ang{${n(sweep.alpha[0] * DEG, 2)}} to \ang{${n(sweep.alpha[sweep.alpha.length - 1] * DEG, 2)}} in ${sweep.alpha.length} steps. ${
        sweep.alphaAllowable === null
          ? 'No section reaches zero margin in this range.'
          : T`The lowest margin reaches zero at $\alpha = \ang{${n(sweep.alphaAllowable * DEG, 2)}}$ (${esc(sweep.allowableBy ?? '')})${sweep.atAllowable ? T`, where the peak bending moment is ${Nm(sweep.atAllowable.peakMoment)}` : ''}.`
      }`,
      ...figs.map((f) => figure(f, f.id)),
      '',
    );
  }

  // ---- references ----
  push(
    T`\section*{References}`,
    T`\begin{enumerate}`,
    T`\item R.~Nakka, \emph{Rocket body design} (RD\_body), Richard Nakka's Experimental Rocketry Web Site, \url{https://www.nakka-rocketry.net/RD_body.html}.`,
    T`\item R.~Nakka, \emph{Appendix B: Barrowman normal force}, \url{https://www.nakka-rocketry.net/RD_Appendix_B.html}.`,
    T`\item R.~Nakka, \emph{Fuselage (body tube) structural analysis}, \url{https://www.nakka-rocketry.net/fusestru.html}.`,
    T`\item J.~S.~Barrowman, \emph{The practical calculation of the aerodynamic characteristics of slender finned vehicles}, M.S. thesis, Catholic University of America, 1967.`,
    T`\item NASA SP-8007, \emph{Buckling of thin-walled circular cylinders}, 1968 (rev.).`,
    T`\end{enumerate}`,
    '',
    T`\end{document}`,
    '',
  );
  return out.filter((l) => l !== '').join('\n').replace(/\n(\\section)/g, '\n\n$1');
}

/** One tube: section properties, governing stresses and buckling with numbers substituted. */
function memberBlock(m: MemberCheck): string {
  const s = m.section;
  const g = m.governing;
  const sp = g.stress;
  const b = m.buckling;
  const lines = [
    T`\subsection*{${esc(m.name)} (${esc(m.material.name)})}`,
    T`$D_o = ${n(s.Do * 1000, 2)}$\,mm, $t = ${n(s.t * 1000, 3)}$\,mm, $L = ${n((m.x1 - m.x0) * 1000, 0)}$\,mm, $\sigma_\text{allow} = ${MPa(m.allowable, 0)}$, $E = \SI{${n(m.material.E / 1e9, 1)}}{\giga\pascal}$, $\nu = ${n(m.material.nu, 2)}$.`,
    T`\begin{align}`,
    T`A &= \tfrac{\pi}{4}(D_o^2 - D_i^2) = \SI{${n(s.A * 1e6, 1)}}{\milli\metre\squared}, \qquad I = \tfrac{\pi}{64}(D_o^4 - D_i^4) = \SI{${n(s.I * 1e12, 0)}}{\milli\metre\tothe{4}}, \qquad Z = I/c = \SI{${n(s.Z * 1e9, 0)}}{\milli\metre\cubed},\\`,
    T`f_c &= \frac{N}{A} = \frac{\SI{${n(g.N, 1)}}{\newton}}{\SI{${n(s.A * 1e6, 1)}}{\milli\metre\squared}} = ${MPa(sp.sigmaAxial, 3)}, \qquad f_b = \frac{|M|}{Z} = \frac{\SI{${n(Math.abs(g.M) * 1000, 0)}}{\newton\milli\metre}}{\SI{${n(s.Z * 1e9, 0)}}{\milli\metre\cubed}} = ${MPa(sp.sigmaBending, 3)},\\`,
    T`f &= \max(f_b + f_c,\; f_b - f_c) = ${MPa(sp.sigmaMax, 3)}, \qquad \mathit{SF}_\text{strength} = \frac{\sigma_\text{allow}}{f} = ${sf(sp.sfStrength)},`,
  ];
  if (b) {
    lines.push(
      T`\\ \frac{R}{t} &= ${n(b.Rt, 1)}, \quad \phi = \tfrac{1}{16}\sqrt{R/t} = ${n(b.phi, 4)}, \quad \gamma_c = 1 - 0.901(1 - e^{-\phi}) = ${n(b.gammaAxial, 4)}, \quad \gamma_b = 1 - 0.731(1 - e^{-\phi}) = ${n(b.gammaBending, 4)},\\`,
      T`\sigma_\text{cl} &= \frac{E t}{R\sqrt{3(1-\nu^2)}} = ${MPa(b.sigmaClassical, 1)}, \qquad \sigma_{cr,c} = \gamma_c \sigma_\text{cl} = ${MPa(b.sigmaCrAxial, 1)}, \qquad \sigma_{cr,b} = \gamma_b \sigma_\text{cl} = ${MPa(b.sigmaCrBending, 1)},\\`,
      T`\mathit{SF}_\text{shell} &= \frac{1}{R_c + R_b} = \frac{1}{${n(sp.Rc, 4)} + ${n(sp.Rb, 4)}} = ${sf(m.sfBuckling)}, \qquad ${
        m.maxCompression > 0
          ? T`\mathit{SF}_\text{column} = \frac{\pi^2 E I / L^2}{N_\text{max}} = \frac{\SI{${n(m.eulerLoad, 0)}}{\newton}}{\SI{${n(m.maxCompression, 0)}}{\newton}} = ${sf(m.sfColumn)}.`
          : T`P_{cr} = \pi^2 E I / L^2 = \SI{${n(m.eulerLoad, 0)}}{\newton}\ \text{(no compression in this tube)}.`
      }`,
    );
  }
  lines.push(
    T`\end{align}`,
    T`Governing: ${esc(FAILURE_MODE_LABEL[g.mode].toLowerCase())} at $x = ${n(g.x * 1000, 0)}$\,mm ($N = ${N_(g.N)}$, $M = ${Nm(g.M)}$), $\mathit{SF} = ${sf(g.sf)}$ against $\mathit{SF}_\text{req} = ${n(m.sfRequired, 1)}$, margin ${margin(g.margin)}.`,
  );
  return lines.join('\n');
}
