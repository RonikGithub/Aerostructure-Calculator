import { beforeEach, describe, expect, it } from 'vitest';
import { runAnalysis } from '../core/analysis';
import { layoutRocket } from '../core/geometry';
import { clearHistory, compactFlightData, decodeDesign, encodeDesign, makeDesignFile, redo, undo, useHistory, useStore } from './store';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('share link encoding', () => {
  it('round-trips the design file', () => {
    const file = makeDesignFile();
    const payload = encodeDesign(file);
    expect(payload).toMatch(/^[A-Za-z0-9_-]+$/);
    const back = decodeDesign(payload);
    expect(back.rocket).toEqual(file.rocket);
    expect(back.flight).toEqual(file.flight);
    expect(back.settings).toEqual(file.settings);
  });

  it('rejects a damaged link with a readable message', () => {
    const payload = encodeDesign(makeDesignFile());
    expect(() => decodeDesign(payload.slice(0, payload.length / 2))).toThrow(/damaged|not an Aerostructure/);
    expect(() => decodeDesign('!!!')).toThrow();
  });
});

describe('undo / redo', () => {
  beforeEach(() => {
    useStore.getState().loadTemplate('fg4');
    clearHistory();
  });

  it('undoes and redoes separate edits one at a time', async () => {
    const s = useStore.getState();
    const v0 = s.flight.velocity;
    s.setFlight({ velocity: 300 });
    await wait(750);
    useStore.getState().setFlight({ velocity: 320 });
    expect(useHistory.getState().past.length).toBe(2);
    undo();
    expect(useStore.getState().flight.velocity).toBe(300);
    undo();
    expect(useStore.getState().flight.velocity).toBe(v0);
    expect(undo()).toBe(false);
    redo();
    expect(useStore.getState().flight.velocity).toBe(300);
    redo();
    expect(useStore.getState().flight.velocity).toBe(320);
  });

  it('merges a quick burst of edits (typing) into one step', () => {
    const s = useStore.getState();
    const v0 = s.flight.velocity;
    for (const v of [3, 30, 301]) useStore.getState().setFlight({ velocity: v });
    expect(useHistory.getState().past.length).toBe(1);
    undo();
    expect(useStore.getState().flight.velocity).toBe(v0);
  });

  it('a new edit clears the redo list', async () => {
    useStore.getState().setFlight({ velocity: 300 });
    undo();
    expect(useHistory.getState().future.length).toBe(1);
    await wait(750);
    useStore.getState().setFlight({ velocity: 310 });
    expect(useHistory.getState().future.length).toBe(0);
  });

  it('ignores display-only changes (units, selection)', () => {
    useStore.getState().setUnits('US');
    useStore.getState().select('x');
    expect(useHistory.getState().past.length).toBe(0);
    useStore.getState().setUnits('SI');
  });
});

describe('share link flight data', () => {
  // Boost at 60 m/s² for 4 s, coast to apogee, then descent: 0.01 s samples.
  const flight = () => {
    const t: number[] = [];
    const h: number[] = [];
    const v: number[] = [];
    let hh = 0;
    let vv = 0;
    for (let i = 0; i <= 6000; i++) {
      const ti = i * 0.01;
      const a = ti < 4 ? 60 : vv > 0 ? -9.81 - 0.0004 * vv * vv : -9.81;
      vv += a * 0.01;
      if (hh <= 0 && vv < 0 && ti > 4) vv = 0;
      hh = Math.max(0, hh + vv * 0.01);
      t.push(ti);
      h.push(hh);
      v.push(vv);
    }
    return { fileName: 'synthetic.csv', t, h, v };
  };

  it('keeps the ascent only, at most 120 rows, with the max-velocity and apogee samples', () => {
    const csv = flight();
    const c = compactFlightData(csv);
    expect(c.t.length).toBeLessThanOrEqual(124);
    const vmax = Math.max(...csv.v);
    expect(Math.max(...c.v!)).toBe(vmax);
    expect(Math.max(...c.h)).toBe(Math.max(...csv.h));
    expect(c.t[c.t.length - 1]).toBeLessThan(csv.t[csv.t.length - 1]);
  });

  it('changes the governing loads by under 3 %', () => {
    useStore.getState().loadTemplate('fg4');
    const csv = flight();
    const base = useStore.getState();
    const full = runAnalysis(base.rocket, { ...base.flight, source: 'csv', csv }, base.settings);
    const thin = runAnalysis(base.rocket, { ...base.flight, source: 'csv', csv: compactFlightData(csv) }, base.settings);
    const pk = (r: typeof full) => Math.abs(r.cases[r.designIndex].peaks.moment);
    expect(Math.abs(pk(thin) / pk(full) - 1)).toBeLessThan(0.03);
    expect(Math.abs(thin.structure!.minMargin - full.structure!.minMargin)).toBeLessThan(0.05 * Math.abs(full.structure!.minMargin) + 0.02);
  });

  it('packs flight data into a short link that decodes to the compacted samples', () => {
    useStore.getState().loadTemplate('fg4');
    const f = makeDesignFile();
    const csv = flight();
    const payload = encodeDesign({ ...f, flight: { ...f.flight, source: 'csv', csv } });
    expect(payload.length).toBeLessThan(2400);
    const back = decodeDesign(payload).flight.csv!;
    const c = compactFlightData(csv);
    expect(back.t.length).toBe(c.t.length);
    for (let i = 0; i < c.t.length; i++) {
      expect(Math.abs(back.t[i] - c.t[i])).toBeLessThan(6e-4);
      expect(Math.abs(back.h[i] - c.h[i])).toBeLessThan(6e-3);
      expect(Math.abs(back.v![i] - c.v![i])).toBeLessThan(6e-3);
    }
  });
});

describe('joint actions', () => {
  const tubes = () => useStore.getState().rocket.components.filter((c) => c.type === 'bodytube');

  it('bonding a joint passes it; moving the parts apart clears the bond', () => {
    useStore.getState().loadTemplate('fg4');
    const [a, b] = tubes();
    // Drop the coupler so the joint has no load path, then bond it.
    const st = useStore.getState();
    useStore.setState({ rocket: { ...st.rocket, components: st.rocket.components.filter((c) => !(c.type === 'coupler' && (c.parentId === a.id || c.parentId === b.id))) } });
    useStore.getState().setBonded(a.id, true);
    const r = useStore.getState().rocket;
    const S = runAnalysis(r, useStore.getState().flight, useStore.getState().settings).structure!;
    const j = S.joints.find((x) => x.fwdName === a.name)!;
    expect(j.elementKind).toBe('bonded');
    expect(j.status).toBe('pass');
    useStore.getState().moveComponent(b.id, -1); // b now sits ahead of a
    const moved = useStore.getState().rocket.components.find((c) => c.id === a.id)!;
    expect('bondedAft' in moved && moved.bondedAft).toBeFalsy();
  });

  it('add coupler spans the joint, sized for equal Z, and stays inside a short tail cone', () => {
    useStore.getState().loadTemplate('fg4');
    const st = useStore.getState();
    const last = tubes()[tubes().length - 1];
    const cone = { id: 'tail', type: 'transition', name: 'Tail cone', length: 0.05, foreDiameter: null, aftDiameter: 0.08, wallThickness: 0.002, shape: 'conical', shapeParam: 0, materialId: last.materialId, foreShoulderLength: 0, aftShoulderLength: 0, shoulderThickness: 0, massOverride: null } as const;
    useStore.setState({ rocket: { ...st.rocket, components: [...st.rocket.components, cone as never] } });
    const id = useStore.getState().addJointCoupler(last.id);
    const r = useStore.getState().rocket;
    const L = layoutRocket(r);
    const p = L.placed.get(id)!;
    const x = L.placed.get(last.id)!.x1;
    expect(p.x0).toBeLessThan(x);
    expect(p.x1).toBeCloseTo(x + 0.05, 9);
    const S = runAnalysis(r, useStore.getState().flight, useStore.getState().settings).structure!;
    const j = S.joints.find((k) => k.aftName === 'Tail cone')!;
    expect(j.elementKind).toBe('coupler');
    expect(j.zRatio).toBeGreaterThanOrEqual(0.999);
  });
});
