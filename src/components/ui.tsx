import katex from 'katex';
import type { ReactNode } from 'react';
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { FormatOptions, QuantityKind } from '../core/units';
import { fmt, fromDisplay, toDisplay, unitOf } from '../core/units';
import type { Status } from '../core/structures';
import { useStore } from '../state/store';

// ---------------------------------------------------------------------------
// Units
// ---------------------------------------------------------------------------

export function useUnits() {
  const system = useStore((s) => s.units);
  return {
    system,
    f: (kind: QuantityKind, si: number | null | undefined, opts?: FormatOptions) => fmt(system, kind, si, opts),
    d: (kind: QuantityKind, si: number) => toDisplay(system, kind, si),
    s: (kind: QuantityKind, v: number) => fromDisplay(system, kind, v),
    u: (kind: QuantityKind) => unitOf(system, kind).label,
  };
}

// ---------------------------------------------------------------------------
// Inputs
// ---------------------------------------------------------------------------

function trimNumber(v: number, decimals: number): string {
  if (!Number.isFinite(v)) return '';
  const s = v.toFixed(Math.min(Math.max(decimals + 2, 0), 8));
  return s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s;
}

interface QtyInputProps {
  kind: QuantityKind;
  value: number;
  onChange: (si: number) => void;
  id?: string;
  min?: number;
  max?: number;
  /** Allow zero/negative values (default: min 0). */
  allowNegative?: boolean;
  disabled?: boolean;
  ariaLabel?: string;
}

/** Number input that shows and accepts values in the current display unit. Values in/out are SI. */
export function QtyInput({ kind, value, onChange, id, min, max, allowNegative, disabled, ariaLabel }: QtyInputProps) {
  const system = useStore((s) => s.units);
  const unit = unitOf(system, kind);
  const display = toDisplay(system, kind, value);
  const [text, setText] = useState(() => trimNumber(display, unit.decimals));
  const [focused, setFocused] = useState(false);
  const [invalid, setInvalid] = useState(false);

  useEffect(() => {
    if (!focused) {
      setText(trimNumber(display, unit.decimals));
      setInvalid(false);
    }
  }, [display, focused, unit.decimals]);

  const commit = (raw: string) => {
    const v = Number(raw.replace(',', '.'));
    // min and max are SI, like value; compare after converting the typed display value.
    const si = fromDisplay(system, kind, v);
    const lo = min ?? (allowNegative ? -Infinity : 0);
    const hi = max ?? Infinity;
    if (raw.trim() === '' || !Number.isFinite(v) || si < lo || si > hi) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    onChange(si);
  };

  return (
    <span className="qty">
      <input
        id={id}
        className={`input${invalid ? ' input--invalid' : ''}`}
        type="text"
        inputMode="decimal"
        value={text}
        disabled={disabled}
        aria-label={ariaLabel}
        aria-invalid={invalid || undefined}
        onFocus={() => setFocused(true)}
        onBlur={() => {
          setFocused(false);
          commit(text);
        }}
        onChange={(e) => {
          setText(e.target.value);
          commit(e.target.value);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        }}
      />
      {unit.label && <span className="qty__unit">{unit.label}</span>}
    </span>
  );
}

/** Plain number input (no unit conversion), e.g. counts and ratios. */
export function NumberInput({
  value,
  onChange,
  min,
  max,
  step,
  integer,
  id,
  suffix,
}: {
  value: number;
  onChange: (v: number) => void;
  min?: number;
  max?: number;
  step?: number;
  integer?: boolean;
  id?: string;
  suffix?: string;
}) {
  const [text, setText] = useState(String(value));
  const [focused, setFocused] = useState(false);
  const [invalid, setInvalid] = useState(false);
  useEffect(() => {
    if (!focused) setText(String(Math.round(value * 1e6) / 1e6));
  }, [value, focused]);
  const commit = (raw: string) => {
    const v = Number(raw.replace(',', '.'));
    if (raw.trim() === '' || !Number.isFinite(v) || (min !== undefined && v < min) || (max !== undefined && v > max) || (integer && !Number.isInteger(v))) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    onChange(v);
  };
  return (
    <span className="qty">
      <input
        id={id}
        className={`input${invalid ? ' input--invalid' : ''}`}
        type="text"
        inputMode={integer ? 'numeric' : 'decimal'}
        step={step}
        value={text}
        onFocus={() => setFocused(true)}
        onBlur={() => {
          setFocused(false);
          commit(text);
        }}
        onChange={(e) => {
          setText(e.target.value);
          commit(e.target.value);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        }}
      />
      {suffix && <span className="qty__unit">{suffix}</span>}
    </span>
  );
}

export function Field({ label, hint, children, htmlFor }: { label: ReactNode; hint?: ReactNode; children: ReactNode; htmlFor?: string }) {
  return (
    <div className="field field--row">
      <label htmlFor={htmlFor}>{label}</label>
      {children}
      {hint && <div className="field__hint">{hint}</div>}
    </div>
  );
}

/** Field that wires a generated id between the label and a QtyInput. */
export function QtyField(props: Omit<QtyInputProps, 'id'> & { label: ReactNode; hint?: ReactNode }) {
  const id = useId();
  const { label, hint, ...rest } = props;
  return (
    <Field label={label} hint={hint} htmlFor={id}>
      <QtyInput id={id} {...rest} />
    </Field>
  );
}

export function SelectField<T extends string>({
  label,
  value,
  options,
  onChange,
  hint,
}: {
  label: ReactNode;
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (v: T) => void;
  hint?: ReactNode;
}) {
  const id = useId();
  return (
    <Field label={label} hint={hint} htmlFor={id}>
      <select id={id} className="select" value={value} onChange={(e) => onChange(e.target.value as T)}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </Field>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  block,
  label,
}: {
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (v: T) => void;
  block?: boolean;
  label: string;
}) {
  return (
    <div className={`segmented${block ? ' segmented--block' : ''}`} role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Check({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode }) {
  return (
    <label className="check">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {children}
    </label>
  );
}

// ---------------------------------------------------------------------------
// Display
// ---------------------------------------------------------------------------

const STATUS_WORD: Record<Status, string> = { pass: 'Pass', caution: 'Caution', fail: 'Fail' };

export function StatusIcon({ status, size = 15 }: { status: Status; size?: number }) {
  if (status === 'pass')
    return (
      <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true">
        <circle cx="8" cy="8" r="7.5" fill="var(--good)" />
        <path d="M4.5 8.2l2.3 2.3 4.7-4.9" fill="none" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  if (status === 'caution')
    return (
      <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true">
        <path d="M8 1l7.5 13.5h-15z" fill="var(--warn)" />
        <path d="M8 6v4" stroke="#1b2630" strokeWidth="1.8" strokeLinecap="round" />
        <circle cx="8" cy="12.3" r="1" fill="#1b2630" />
      </svg>
    );
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true">
      <circle cx="8" cy="8" r="7.5" fill="var(--bad)" />
      <path d="M5.2 5.2l5.6 5.6M10.8 5.2l-5.6 5.6" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

export function StatusBadge({ status, label }: { status: Status; label?: string }) {
  return (
    <span className={`status status--${status}`}>
      <StatusIcon status={status} />
      {label ?? STATUS_WORD[status]}
    </span>
  );
}

export function Stat({ label, value, unit, sub }: { label: ReactNode; value: ReactNode; unit?: string; sub?: ReactNode }) {
  return (
    <div className="stat">
      <div className="stat__label">{label}</div>
      <div className="stat__value num">
        {value}
        {unit && <small>{unit}</small>}
      </div>
      {sub && <div className="stat__sub">{sub}</div>}
    </div>
  );
}

/** Split a formatted "12.3 N·m" string into value and unit for a Stat. */
export function splitUnit(s: string): { value: string; unit?: string } {
  if (s.endsWith('°')) return { value: s };
  const i = s.lastIndexOf(' ');
  if (i < 0) return { value: s };
  return { value: s.slice(0, i), unit: s.slice(i + 1) };
}

export function UStat({ label, text, sub }: { label: ReactNode; text: string; sub?: ReactNode }) {
  const { value, unit } = splitUnit(text);
  return <Stat label={label} value={value} unit={unit} sub={sub} />;
}

export function Sheet({ title, sub, actions, children, flush, className }: { title?: ReactNode; sub?: ReactNode; actions?: ReactNode; children: ReactNode; flush?: boolean; className?: string }) {
  return (
    <section className={`sheet${className ? ` ${className}` : ''}`}>
      {(title || actions) && (
        <div className="sheet__head">
          <div>
            {title && <h2>{title}</h2>}
            {sub && <div className="sub">{sub}</div>}
          </div>
          {actions && <div className="row">{actions}</div>}
        </div>
      )}
      <div className={flush ? 'sheet__body sheet__body--flush' : 'sheet__body'}>{children}</div>
    </section>
  );
}

export function Tex({ children, block }: { children: string; block?: boolean }) {
  const html = katex.renderToString(children, { throwOnError: false, displayMode: !!block, output: 'html' });
  if (block) return <div className="equation" dangerouslySetInnerHTML={{ __html: html }} />;
  return <span dangerouslySetInnerHTML={{ __html: html }} />;
}

export function Warnings({ items }: { items: string[] }) {
  if (items.length === 0) return null;
  return (
    <div className="banner banner--caution" role="status">
      <StatusIcon status="caution" />
      <ul>
        {items.map((w, i) => (
          <li key={i}>{w}</li>
        ))}
      </ul>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Hooks
// ---------------------------------------------------------------------------

/** Track the content width of an element. */
export function useElementWidth<T extends HTMLElement>(fallback = 800): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(fallback);
  const measure = useCallback(() => {
    if (ref.current) setWidth(ref.current.clientWidth || fallback);
  }, [fallback]);
  useLayoutEffect(() => {
    measure();
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => measure());
    ro.observe(el);
    return () => ro.disconnect();
  }, [measure]);
  return [ref, width];
}

export function formatMargin(margin: number): string {
  if (!Number.isFinite(margin)) return '—';
  if (margin > 99) return '> +99';
  return `${margin >= 0 ? '+' : '−'}${Math.abs(margin).toFixed(2)}`;
}

export function formatSF(sf: number): string {
  if (!Number.isFinite(sf)) return '∞';
  if (sf >= 1000) return '> 999';
  return sf.toFixed(sf >= 100 ? 0 : sf >= 10 ? 1 : 2);
}
