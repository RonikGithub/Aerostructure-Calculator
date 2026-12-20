/**
 * Proof-test setup sketches for one tube: axial compression, three-point bend
 * and four-point (quarter-point) bend, dimensioned with the tube's own numbers.
 * Schematic, not to scale.
 */
import type { MemberCheck } from '../core/structures';
import { useUnits } from './ui';

const INK = 'var(--draw-line)';
const DIM = 'var(--ink-3)';
const LOAD = 'var(--accent)';
const FILL = 'var(--draw-fill-2)';

function Arrow({ x, y0, y1, color = LOAD }: { x: number; y0: number; y1: number; color?: string }) {
  // Arrow from y0 to y1 (head at y1).
  const dir = y1 > y0 ? 1 : -1;
  return (
    <g stroke={color} fill={color}>
      <line x1={x} x2={x} y1={y0} y2={y1 - dir * 7} strokeWidth={2} />
      <path d={`M${x - 5},${y1 - dir * 9} L${x + 5},${y1 - dir * 9} L${x},${y1} Z`} stroke="none" />
    </g>
  );
}

/** Horizontal dimension line with end ticks and a centred label. */
function HDim({ x0, x1, y, label, below = false }: { x0: number; x1: number; y: number; label: string; below?: boolean }) {
  return (
    <g stroke={DIM} strokeWidth={1}>
      <line x1={x0} x2={x1} y1={y} y2={y} />
      <line x1={x0} x2={x0} y1={y - 5} y2={y + 5} />
      <line x1={x1} x2={x1} y1={y - 5} y2={y + 5} />
      <text x={(x0 + x1) / 2} y={below ? y + 15 : y - 4} textAnchor="middle" fontSize={11} fill="var(--ink-2)" stroke="none">
        {label}
      </text>
    </g>
  );
}

/** Vertical dimension line with a label rotated along it. */
function VDim({ x, y0, y1, label }: { x: number; y0: number; y1: number; label: string }) {
  const ym = (y0 + y1) / 2;
  return (
    <g stroke={DIM} strokeWidth={1}>
      <line x1={x} x2={x} y1={y0} y2={y1} />
      <line x1={x - 5} x2={x + 5} y1={y0} y2={y0} />
      <line x1={x - 5} x2={x + 5} y1={y1} y2={y1} />
      <text x={x - 5} y={ym} textAnchor="middle" fontSize={11} fill="var(--ink-2)" stroke="none" transform={`rotate(-90 ${x - 5} ${ym})`}>
        {label}
      </text>
    </g>
  );
}

function Support({ x, y }: { x: number; y: number }) {
  return (
    <g>
      <path d={`M${x},${y} L${x - 9},${y + 15} L${x + 9},${y + 15} Z`} fill={FILL} stroke={INK} strokeWidth={1.2} />
      <line x1={x - 14} x2={x + 14} y1={y + 15} y2={y + 15} stroke={INK} strokeWidth={1.2} />
      {[-12, -6, 0, 6].map((d) => (
        <line key={d} x1={x + d} x2={x + d + 5} y1={y + 20} y2={y + 15} stroke={INK} strokeWidth={0.8} />
      ))}
    </g>
  );
}

function Label({ x, y, children, anchor = 'middle', color = 'var(--ink)', weight = 400 }: { x: number; y: number; children: string; anchor?: 'start' | 'middle' | 'end'; color?: string; weight?: number }) {
  return (
    <text x={x} y={y} textAnchor={anchor} fontSize={11.5} fill={color} fontWeight={weight}>
      {children}
    </text>
  );
}

function Panel({ title, rows, children, viewBox }: { title: string; rows: Array<[string, string]>; children: React.ReactNode; viewBox: string }) {
  return (
    <div className="proof-panel">
      <div className="proof-panel__title">{title}</div>
      <svg viewBox={viewBox} role="img" aria-label={`${title} setup`} style={{ width: '100%', height: 'auto', display: 'block', fontFamily: 'var(--font)' }}>
        {children}
      </svg>
      <div>
        {rows.map(([k, v]) => (
          <div className="result-line" key={k}>
            <span>{k}</span>
            <strong>{v}</strong>
          </div>
        ))}
      </div>
    </div>
  );
}

export function ProofTestDrawings({ m, proofFactor }: { m: MemberCheck; proofFactor: number }) {
  const U = useUnits();
  const p = m.proof;
  if (!p) return null;
  const L = p.span;
  const D = m.section.Do;
  const k = proofFactor.toFixed(2);

  // Bend-test layout (viewBox 340 wide): tube from 30 to 310.
  const bx0 = 30;
  const bx1 = 310;
  const by = 78;
  const bh = 26;
  const bmid = (bx0 + bx1) / 2;
  const q1 = bx0 + (bx1 - bx0) / 4;
  const q3 = bx0 + (3 * (bx1 - bx0)) / 4;

  return (
    <div className="proof-grid">
      <Panel
        title="Axial compression"
        viewBox="0 0 300 270"
        rows={[
          ['Proof load', U.f('force', p.proofLoad)],
          ['Limit load P_eq', U.f('force', p.peq)],
          ['Factor', `× ${k}`],
        ]}
      >
        {/* platens */}
        <rect x={95} y={52} width={110} height={10} fill={FILL} stroke={INK} strokeWidth={1.2} />
        <rect x={95} y={222} width={110} height={10} fill={FILL} stroke={INK} strokeWidth={1.2} />
        {/* tube (section view: walls shown) */}
        <rect x={125} y={62} width={50} height={160} fill="var(--sheet)" stroke={INK} strokeWidth={1.4} />
        <rect x={125} y={62} width={5} height={160} fill={FILL} stroke="none" />
        <rect x={170} y={62} width={5} height={160} fill={FILL} stroke="none" />
        {/* end plugs */}
        <rect x={130} y={62} width={40} height={14} fill="none" stroke={DIM} strokeWidth={1} strokeDasharray="3 2" />
        <rect x={130} y={208} width={40} height={14} fill="none" stroke={DIM} strokeWidth={1} strokeDasharray="3 2" />
        {/* ground */}
        <line x1={80} x2={220} y1={232} y2={232} stroke={INK} strokeWidth={1.2} />
        {Array.from({ length: 12 }, (_, i) => (
          <line key={i} x1={84 + i * 12} x2={90 + i * 12} y1={239} y2={232} stroke={INK} strokeWidth={0.8} />
        ))}
        <Arrow x={150} y0={8} y1={50} />
        <Label x={160} y={26} anchor="start" color={LOAD} weight={600}>{`P = ${U.f('force', p.proofLoad)}`}</Label>
        <VDim x={105} y0={62} y1={222} label={`L = ${U.f('length', L)}`} />
        <HDim x0={125} x1={175} y={248} label={`OD ${U.f('length', D)}`} below />
        <Label x={210} y={72} anchor="start" color={DIM}>end plug</Label>
        <Label x={210} y={50} anchor="start" color={DIM}>platen</Label>
      </Panel>

      <Panel
        title="Three-point bend"
        viewBox="0 0 340 250"
        rows={[
          ['Centre load F', U.f('force', p.f3pt)],
          ['Proof moment kM', U.f('moment', p.mProof)],
          ['Span', U.f('length', L)],
        ]}
      >
        <rect x={bx0} y={by} width={bx1 - bx0} height={bh} fill="var(--sheet)" stroke={INK} strokeWidth={1.4} />
        <Support x={bx0} y={by + bh} />
        <Support x={bx1} y={by + bh} />
        <Arrow x={bmid} y0={24} y1={by - 2} />
        <Label x={bmid + 8} y={40} anchor="start" color={LOAD} weight={600}>{`F = ${U.f('force', p.f3pt)}`}</Label>
        <Label x={bx0} y={by + bh + 34} color={DIM}>{`F/2`}</Label>
        <Label x={bx1} y={by + bh + 34} color={DIM}>{`F/2`}</Label>
        <HDim x0={bx0} x1={bmid} y={by + bh + 52} label={`L/2 = ${U.f('length', L / 2)}`} />
        <HDim x0={bmid} x1={bx1} y={by + bh + 52} label={`L/2 = ${U.f('length', L / 2)}`} />
        <HDim x0={bx0} x1={bx1} y={by + bh + 74} label={`L = ${U.f('length', L)}`} />
        {/* moment diagram */}
        <path d={`M${bx0},200 L${bmid},236 L${bx1},200 Z`} fill="var(--accent-wash)" stroke={LOAD} strokeWidth={1.4} />
        <Label x={bmid} y={248} color="var(--ink-2)">{`M max = kM = ${U.f('moment', p.mProof)}`}</Label>
      </Panel>

      <Panel
        title="Four-point bend (quarter points)"
        viewBox="0 0 340 250"
        rows={[
          ['Total load F', U.f('force', p.f4pt)],
          ['Each loading point', U.f('force', p.f4pt / 2)],
          ['Load points from supports', U.f('length', L / 4)],
          ['Proof moment kM', U.f('moment', p.mProof)],
        ]}
      >
        <rect x={bx0} y={by} width={bx1 - bx0} height={bh} fill="var(--sheet)" stroke={INK} strokeWidth={1.4} />
        <Support x={bx0} y={by + bh} />
        <Support x={bx1} y={by + bh} />
        {/* spreader beam */}
        <rect x={q1 - 6} y={22} width={q3 - q1 + 12} height={8} fill={FILL} stroke={INK} strokeWidth={1.2} />
        <Arrow x={bmid} y0={2} y1={21} />
        <Arrow x={q1} y0={31} y1={by - 2} />
        <Arrow x={q3} y0={31} y1={by - 2} />
        <Label x={bmid + 8} y={13} anchor="start" color={LOAD} weight={600}>{`F = ${U.f('force', p.f4pt)}`}</Label>
        <Label x={q1 - 8} y={56} anchor="end" color={LOAD}>F/2</Label>
        <Label x={q3 + 8} y={56} anchor="start" color={LOAD}>F/2</Label>
        <Label x={bx0} y={by + bh + 34} color={DIM}>{`F/2`}</Label>
        <Label x={bx1} y={by + bh + 34} color={DIM}>{`F/2`}</Label>
        <HDim x0={bx0} x1={q1} y={by + bh + 52} label="L/4" />
        <HDim x0={q1} x1={q3} y={by + bh + 52} label={`L/2 = ${U.f('length', L / 2)}`} />
        <HDim x0={q3} x1={bx1} y={by + bh + 52} label={`L/4`} />
        <HDim x0={bx0} x1={bx1} y={by + bh + 74} label={`L = ${U.f('length', L)}`} />
        <path d={`M${bx0},200 L${q1},236 L${q3},236 L${bx1},200 Z`} fill="var(--accent-wash)" stroke={LOAD} strokeWidth={1.4} />
        <Label x={bmid} y={248} color="var(--ink-2)">{`M = kM = ${U.f('moment', p.mProof)} between loads`}</Label>
      </Panel>
    </div>
  );
}
