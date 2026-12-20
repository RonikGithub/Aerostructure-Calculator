import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, runAnalysis } from './analysis';
import { buildFlightData, DEFAULT_FLIGHT, designState, detectColumns, parseCsv, processFlight, syntheticFlightCsv } from './flight';
import { TEMPLATES } from './templates';

describe('CSV parsing', () => {
  it('reads an OpenRocket export with a commented header and event lines', () => {
    const text = [
      '# Simulation 1',
      '# Time (s),Altitude (ft),Vertical velocity (ft/s),Total acceleration (ft/s²)',
      '# Event IGNITION occurred at t=0 seconds',
      '0,0,0,0',
      '0.1,1,20,400',
      '0.2,4,40,400',
    ].join('\n');
    const table = parseCsv(text);
    expect(table.headers[1]).toBe('Altitude (ft)');
    expect(table.rows.length).toBe(3);
    const map = detectColumns(table);
    expect(map.altitude).toBe(1);
    expect(map.velocity).toBe(2);
    expect(map.altitudeScale).toBeCloseTo(0.3048);
    expect(map.velocityScale).toBeCloseTo(0.3048);
  });

  it('reads headerless two-column whitespace data', () => {
    const table = parseCsv('0 0\n0.5 10\n1.0 40\n');
    expect(table.rows.length).toBe(3);
    const map = detectColumns(table);
    expect(map.time).toBe(0);
    expect(map.altitude).toBe(1);
  });

  it('reads semicolon-delimited data with ms timestamps', () => {
    const table = parseCsv('time (ms);altitude (m)\n0;0\n100;2\n200;8');
    const map = detectColumns(table);
    expect(map.timeScale).toBe(1e-3);
    const data = buildFlightData('x', table, map);
    expect(data.t[2]).toBeCloseTo(0.2);
  });
});

describe('flight processing', () => {
  const csv = syntheticFlightCsv({ burnTime: 2.5, accel: 110, cd: 0.5, massOverArea: 700 });
  const table = parseCsv(csv);
  const data = buildFlightData('synthetic', table, detectColumns(table));

  it('finds burnout near the true burn time from velocity', () => {
    const hist = processFlight(data, { ...DEFAULT_FLIGHT, source: 'csv', csv: data });
    expect(hist.burnTime).toBeGreaterThan(2.2);
    expect(hist.burnTime).toBeLessThan(2.8);
    expect(hist.q[hist.maxQIndex]).toBeGreaterThan(0);
  });

  it('derives velocity from altitude alone when no velocity column exists', () => {
    const altOnly = { ...data, v: null };
    const hist = processFlight(altOnly, { ...DEFAULT_FLIGHT, source: 'csv', csv: altOnly });
    const histV = processFlight(data, { ...DEFAULT_FLIGHT, source: 'csv', csv: data });
    const vmax = Math.max(...hist.v);
    const vmaxTrue = Math.max(...histV.v);
    expect(Math.abs(vmax - vmaxTrue) / vmaxTrue).toBeLessThan(0.03);
  });

  it('runs a full time-history analysis', () => {
    const rocket = TEMPLATES[0].build();
    const res = runAnalysis(rocket, { ...DEFAULT_FLIGHT, source: 'csv', csv: data }, DEFAULT_SETTINGS);
    expect(res.ok).toBe(true);
    expect(res.cases.length).toBeGreaterThan(20);
    expect(res.caseSeries!.t.length).toBe(res.cases.length);
    expect(Number.isFinite(res.structure!.minMargin)).toBe(true);
  });
});

describe('design point', () => {
  it('computes q from velocity and altitude', () => {
    const s = designState({ ...DEFAULT_FLIGHT, velocity: 300, altitude: 0, siteElevation: 0 });
    expect(s.q).toBeCloseTo(0.5 * 1.225 * 300 * 300, -1);
    expect(s.mach).toBeCloseTo(300 / 340.29, 3);
  });
  it('gust mode gives α = atan(Vg / V)', () => {
    const s = designState({ ...DEFAULT_FLIGHT, velocity: 200, aoa: { mode: 'gust', alpha: 0, gust: 10, maxAlpha: 0.3 } });
    expect(s.alpha).toBeCloseTo(Math.atan(10 / 200), 10);
  });
});

describe('templates', () => {
  for (const tpl of TEMPLATES) {
    it(`${tpl.name} analyses cleanly and is statically stable`, () => {
      const res = runAnalysis(tpl.build(), DEFAULT_FLIGHT, DEFAULT_SETTINGS);
      expect(res.ok).toBe(true);
      expect(res.stabilityBurnout.margin).toBeGreaterThan(1);
      expect(res.stabilityLoaded.margin).toBeGreaterThan(1);
      for (const m of res.structure!.members) expect(Number.isFinite(m.governing.sf)).toBe(true);
    });
  }
});
