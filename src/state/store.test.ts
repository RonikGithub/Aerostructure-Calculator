import { beforeEach, describe, expect, it } from 'vitest';
import { clearHistory, decodeDesign, encodeDesign, makeDesignFile, redo, undo, useHistory, useStore } from './store';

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
