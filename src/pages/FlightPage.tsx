import { useState } from 'react';
import { atmosphere } from '../core/atmosphere';
import type { ColumnMapping, CsvTable, FlightSource, Smoothing } from '../core/flight';
import { buildFlightData, designState, detectColumns, parseCsv, syntheticFlightCsv } from '../core/flight';
import { G0 } from '../core/units';
import { Plot } from '../components/Plot';
import { Check, Field, NumberInput, QtyField, Segmented, SelectField, Sheet, UStat, useElementWidth, useUnits, Warnings } from '../components/ui';
import { useAnalysis, useStore } from '../state/store';

function CsvLoader() {
  const flight = useStore((s) => s.flight);
  const setFlight = useStore((s) => s.setFlight);
  const [table, setTable] = useState<CsvTable | null>(null);
  const [map, setMap] = useState<ColumnMapping | null>(null);
  const [fileName, setFileName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [drag, setDrag] = useState(false);

  const apply = (name: string, t: CsvTable, m: ColumnMapping) => {
    setFlight({ csv: buildFlightData(name, t, m), source: 'csv' });
  };

  const load = (name: string, text: string) => {
    setError(null);
    const t = parseCsv(text);
    if (t.rows.length < 5 || t.headers.length < 2) {
      setError('Could not find at least two numeric columns (time and altitude) with five or more rows.');
      return;
    }
    const m = detectColumns(t);
    setTable(t);
    setMap(m);
    setFileName(name);
    apply(name, t, m);
  };

  const onFile = async (f: File) => load(f.name, await f.text());

  const updateMap = (patch: Partial<ColumnMapping>) => {
    if (!table || !map) return;
    const m = { ...map, ...patch };
    setMap(m);
    apply(fileName, table, m);
  };

  const cols = table?.headers.map((h, i) => ({ value: String(i), label: h || `Column ${i + 1}` })) ?? [];

  return (
    <div className="stack">
      <label
        className={`drop${drag ? ' drop--active' : ''}`}
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          const f = e.dataTransfer.files?.[0];
          if (f) void onFile(f);
        }}
      >
        <input
          type="file"
          accept=".csv,.txt,.tsv,text/csv,text/plain"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void onFile(f);
            e.target.value = '';
          }}
        />
        <strong style={{ color: 'var(--ink)' }}>Choose a CSV file or drop it here</strong>
        <span>Time and altitude columns are required; velocity is optional. OpenRocket CSV exports and most altimeter logs work as they are.</span>
      </label>
      <div className="row">
        <button className="btn btn--sm" type="button" onClick={() => load('Example flight (simulated)', syntheticFlightCsv({ burnTime: 2.4, accel: 120, cd: 0.5, massOverArea: 650 }))}>
          Load an example flight
        </button>
        {flight.csv && <span className="muted small">Loaded: {flight.csv.fileName} ({flight.csv.t.length.toLocaleString()} rows)</span>}
      </div>
      {error && <Warnings items={[error]} />}
      {table && map && (
        <div className="fields">
          <SelectField label="Time column" value={String(map.time)} options={cols} onChange={(v) => updateMap({ time: Number(v) })} />
          <SelectField
            label="Time unit"
            value={String(map.timeScale)}
            options={[
              { value: '1', label: 'seconds' },
              { value: '0.001', label: 'milliseconds' },
            ]}
            onChange={(v) => updateMap({ timeScale: Number(v) })}
          />
          <SelectField label="Altitude column" value={String(map.altitude)} options={cols} onChange={(v) => updateMap({ altitude: Number(v) })} />
          <SelectField
            label="Altitude unit"
            value={String(map.altitudeScale)}
            options={[
              { value: '1', label: 'metres' },
              { value: '0.3048', label: 'feet' },
            ]}
            onChange={(v) => updateMap({ altitudeScale: Number(v) })}
          />
          <SelectField
            label="Velocity column"
            value={map.velocity === null ? '' : String(map.velocity)}
            options={[{ value: '', label: 'None: derive from altitude' }, ...cols]}
            onChange={(v) => updateMap({ velocity: v === '' ? null : Number(v) })}
          />
          {map.velocity !== null && (
            <SelectField
              label="Velocity unit"
              value={String(map.velocityScale)}
              options={[
                { value: '1', label: 'm/s' },
                { value: '0.3048', label: 'ft/s' },
              ]}
              onChange={(v) => updateMap({ velocityScale: Number(v) })}
            />
          )}
        </div>
      )}
    </div>
  );
}

function HistoryPlots() {
  const res = useAnalysis();
  const U = useUnits();
  const [ref, width] = useElementWidth<HTMLDivElement>(800);
  const [hover, setHover] = useState<number | null>(null);
  const h = res.history;
  if (!h || h.t.length === 0) return null;
  const w = width >= 760 ? (width - 16) / 2 : width;
  const margin = { l: 64, r: 16, t: 10, b: 28 };
  const tb = h.burnTime;
  const markers = [
    { x: tb, label: 'Burnout' },
    { x: h.t[h.maxQIndex], label: 'Max q' },
  ];
  const plot = (title: string, y: number[], unit: string, color = 'var(--series-1)') => (
    <div>
      <h3 style={{ fontSize: 'var(--fs-sm)', paddingLeft: margin.l, marginBottom: 2 }}>{title}</h3>
      <Plot
        width={w}
        height={170}
        margin={margin}
        series={[{ id: title, label: title, x: h.t, y, color }]}
        yLabel={unit}
        xLabel="Time (s)"
        hoverX={hover}
        onHoverX={setHover}
        hoverTitle={(x) => `t = ${x.toFixed(2)} s`}
        valueFormat={(v) => `${v.toLocaleString('en-US', { maximumFractionDigits: Math.abs(v) < 10 ? 2 : 1 })} ${unit}`}
        markers={markers}
        ariaLabel={title}
      />
    </div>
  );
  return (
    <div ref={ref} className="grid" style={{ gridTemplateColumns: width >= 760 ? '1fr 1fr' : '1fr', gap: 16 }}>
      {plot('Altitude above ground', h.h.map((v) => U.d('altitude', v)), U.u('altitude'))}
      {plot('Velocity', h.v.map((v) => U.d('velocity', v)), U.u('velocity'))}
      {plot('Dynamic pressure', h.q.map((v) => U.d('pressure', v)), U.u('pressure'))}
      {plot('Sensed axial acceleration', h.aSensed.map((v) => v / G0), 'g')}
    </div>
  );
}

export function FlightPage() {
  const flight = useStore((s) => s.flight);
  const settings = useStore((s) => s.settings);
  const setFlight = useStore((s) => s.setFlight);
  const setSettings = useStore((s) => s.setSettings);
  const res = useAnalysis();
  const U = useUnits();
  const dp = designState(flight);
  const atm = atmosphere(flight.altitude + flight.siteElevation);
  const c0 = res.ok ? res.cases[flight.source === 'csv' ? res.designIndex : 0] : null;
  const h = res.history;

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Flight conditions</h1>
        </div>
      </div>

      <div className="grid grid--aside">
        <div className="stack">
          <Sheet title="Design condition">
            <div className="stack">
              <Segmented<FlightSource>
                label="Flight input"
                value={flight.source}
                block
                options={[
                  { value: 'velocity', label: 'Maximum velocity' },
                  { value: 'q', label: 'Dynamic pressure' },
                  { value: 'csv', label: 'Flight data (CSV)' },
                ]}
                onChange={(v) => setFlight({ source: v })}
              />
              {flight.source === 'velocity' && (
                <>
                  <div className="fields">
                    <QtyField label="Maximum velocity" kind="velocity" value={flight.velocity} onChange={(v) => setFlight({ velocity: v })} />
                    <QtyField label="Altitude AGL" kind="altitude" value={flight.altitude} onChange={(v) => setFlight({ altitude: v })} />
                  </div>
                </>
              )}
              {flight.source === 'q' && (
                <div className="fields">
                  <QtyField label="Dynamic pressure q" kind="pressure" value={flight.q} onChange={(v) => setFlight({ q: v })} />
                  <Field label="Mach number">
                    <NumberInput value={flight.mach} min={0} max={10} onChange={(v) => setFlight({ mach: v })} />
                  </Field>
                  <QtyField label="Altitude AGL" kind="altitude" value={flight.altitude} onChange={(v) => setFlight({ altitude: v })} />
                </div>
              )}
              {flight.source === 'csv' && <CsvLoader />}
              <div className="fields">
                <QtyField label="Site elevation" kind="altitude" value={flight.siteElevation} onChange={(v) => setFlight({ siteElevation: v })} />
              </div>
            </div>
          </Sheet>

          {flight.source !== 'csv' ? (
            <Sheet title="Axial loading">
              <div className="fields">
                <Field label="Axial acceleration" hint="Accelerometer reading, (T − D)/m">
                  <NumberInput value={flight.accelG} min={-50} max={500} suffix="g" onChange={(v) => setFlight({ accelG: v })} />
                </Field>
                <SelectField
                  label="Motor state"
                  value={flight.motorState}
                  options={[
                    { value: 'burnout', label: 'Burnout (propellant used)' },
                    { value: 'loaded', label: 'Loaded (full propellant)' },
                  ]}
                  onChange={(v) => setFlight({ motorState: v })}
                />
              </div>
            </Sheet>
          ) : (
            <Sheet title="Processing" sub="Ascent only">
              <div className="fields">
                <SelectField<Smoothing>
                  label="Smoothing"
                  value={flight.smoothing}
                  options={[
                    { value: 'none', label: 'None' },
                    { value: 'light', label: 'Light (0.05 s)' },
                    { value: 'medium', label: 'Medium (0.15 s)' },
                    { value: 'heavy', label: 'Heavy (0.4 s)' },
                  ]}
                  onChange={(v) => setFlight({ smoothing: v })}
                />
                <div className="field">
                  <span className="field__label">Motor burn time</span>
                  <Check checked={flight.burnTime === null} onChange={(v) => setFlight({ burnTime: v ? null : h?.burnTime ?? 2 })}>
                    Detect from maximum velocity
                  </Check>
                </div>
                {flight.burnTime !== null && (
                  <QtyField label="Burn time" kind="time" value={flight.burnTime} onChange={(v) => setFlight({ burnTime: Math.max(v, 0.01) })} />
                )}
              </div>
            </Sheet>
          )}

          <Sheet title="Angle of attack">
            <div className="stack">
              <Segmented
                label="Angle of attack source"
                value={flight.aoa.mode}
                options={[
                  { value: 'fixed', label: 'Fixed angle' },
                  { value: 'gust', label: 'Horizontal wind gust' },
                ]}
                onChange={(v) => setFlight({ aoa: { ...flight.aoa, mode: v } })}
              />
              {flight.aoa.mode === 'fixed' ? (
                <div className="fields">
                  <QtyField label="Angle of attack" kind="angle" value={flight.aoa.alpha} max={Math.PI / 4} onChange={(v) => setFlight({ aoa: { ...flight.aoa, alpha: v } })} hint="Default 15° (conservative). Nakka uses 5° to 10°." />
                </div>
              ) : (
                <div className="fields">
                  <QtyField label="Gust speed" kind="velocity" value={flight.aoa.gust} onChange={(v) => setFlight({ aoa: { ...flight.aoa, gust: v } })} hint="α = atan(gust / V)" />
                  <QtyField label="Maximum angle" kind="angle" value={flight.aoa.maxAlpha} max={Math.PI / 4} onChange={(v) => setFlight({ aoa: { ...flight.aoa, maxAlpha: v } })} hint="Caps α at low speed" />
                </div>
              )}
            </div>
          </Sheet>

          <Sheet title="Aerodynamic model">
            <div className="fields">
              <Field label="Drag coefficient Cd">
                <NumberInput value={settings.cd0} min={0} max={5} onChange={(v) => setSettings({ cd0: v })} />
              </Field>
              <SelectField
                label="Cd with Mach number"
                value={settings.dragModel}
                options={[
                  { value: 'constant', label: 'Constant' },
                  { value: 'mach', label: 'Typical transonic rise' },
                ]}
                onChange={(v) => setSettings({ dragModel: v })}
              />
              <SelectField
                label="Where drag acts"
                value={settings.dragDistribution}
                options={[
                  { value: 'nose', label: 'At the nose (conservative)' },
                  { value: 'wetted', label: 'Spread by wetted area' },
                ]}
                onChange={(v) => setSettings({ dragDistribution: v })}
              />
            </div>
            <div className="stack" style={{ marginTop: 'var(--s3)' }}>
              <Check checked={settings.aero.bodyLift} onChange={(v) => setSettings({ aero: { ...settings.aero, bodyLift: v } })}>
                Include body lift (Galejs, grows with α²)
              </Check>
              <Check checked={settings.aero.compressibility} onChange={(v) => setSettings({ aero: { ...settings.aero, compressibility: v } })}>
                Compressibility correction on fin lift (Prandtl–Glauert, to Mach 0.9)
              </Check>
            </div>
          </Sheet>
        </div>

        <div className="stack" style={{ position: 'sticky', top: 'calc(var(--header-h) + 16px)' }}>
          {flight.source !== 'csv' ? (
            <Sheet title="Design point" flush>
              <div className="stats" style={{ gridTemplateColumns: '1fr 1fr' }}>
                <UStat label="Dynamic pressure" text={U.f('pressure', dp.q)} />
                <UStat label="Mach number" text={dp.mach.toFixed(2)} />
                <UStat label="Velocity" text={U.f('velocity', dp.velocity ?? 0)} />
                <UStat label="Air density" text={`${atm.rho.toFixed(3)} kg/m³`} />
                <UStat label="Angle of attack" text={U.f('angle', dp.alpha)} />
                <UStat label="Axial acceleration" text={`${(dp.aSensed / G0).toFixed(1)} g`} />
              </div>
              {c0 && (
                <div style={{ padding: 'var(--s3) var(--s4)' }}>
                  <table className="kv">
                    <tbody>
                      <tr>
                        <td>Rocket mass at this point</td>
                        <td>{U.f('mass', c0.mass.mass)}</td>
                      </tr>
                      <tr>
                        <td>Drag, Cd = {c0.cd.toFixed(2)}</td>
                        <td>{U.f('force', c0.drag)}</td>
                      </tr>
                      <tr>
                        <td>Thrust implied (m·a + D)</td>
                        <td>{U.f('force', c0.thrust)}</td>
                      </tr>
                      <tr>
                        <td>Total normal force</td>
                        <td>{U.f('force', c0.normal.total)}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              )}
            </Sheet>
          ) : h && h.t.length > 0 ? (
            <Sheet title="Flight summary" flush>
              <div className="stats" style={{ gridTemplateColumns: '1fr 1fr' }}>
                <UStat label="Apogee" text={U.f('altitude', Math.max(...h.h))} sub={`at ${h.apogeeTime.toFixed(1)} s`} />
                <UStat label="Max velocity" text={U.f('velocity', h.v[h.maxVIndex])} sub={`Mach ${Math.max(...h.mach).toFixed(2)}`} />
                <UStat label="Max dynamic pressure" text={U.f('pressure', h.q[h.maxQIndex])} sub={`at ${h.t[h.maxQIndex].toFixed(2)} s`} />
                <UStat label="Max acceleration" text={`${(h.aSensed[h.maxAccelIndex] / G0).toFixed(1)} g`} sub={`at ${h.t[h.maxAccelIndex].toFixed(2)} s`} />
                <UStat label="Burnout" text={`${h.burnTime.toFixed(2)} s`} sub={flight.burnTime === null ? 'from max velocity' : 'entered'} />
                <UStat label="Load cases" text={String(res.cases.length)} sub="instants analysed" />
              </div>
            </Sheet>
          ) : (
            <Sheet title="Flight summary">
              <p className="muted small" style={{ margin: 0 }}>
                Load a CSV to see the flight summary.
              </p>
            </Sheet>
          )}
          <Warnings items={res.warnings.filter((w) => !w.includes('Static margin'))} />
        </div>
      </div>

      {flight.source === 'csv' && h && h.t.length > 0 && (
        <Sheet title="Flight history">
          <HistoryPlots />
        </Sheet>
      )}
    </div>
  );
}
