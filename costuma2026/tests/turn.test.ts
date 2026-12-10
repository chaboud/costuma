import { describe, expect, it } from 'vitest';
import { Turn, TURN_TUNE } from '../src/render/turn';

const run = (t: Turn, secs: number, dt = 1 / 60, each?: (t: Turn) => void) => { for (let i = 0; i < secs / dt; i++) { t.step(dt); each?.(t); } };
const atFace = (th: number) => Math.abs(th / Math.PI - Math.round(th / Math.PI)) < 1e-6;

describe('the panel\'s turn', () => {
  it('a flip goes half round and rests on the other face', () => {
    const t = new Turn();
    t.flip();
    run(t, TURN_TUNE.flip + 0.1);
    expect(t.theta).toBeCloseTo(Math.PI, 6);
    expect(t.omega).toBe(0);
    expect(t.busy).toBe(false);
  });

  it('a swoop goes one and a half turns (or two and a half), lands on the other face, and leans on the way', () => {
    const t = new Turn();
    let lean = 0, arc = 0;
    t.swoop(1);
    run(t, TURN_TUNE.swoop + 0.1, 1 / 60, (x) => { lean = Math.max(lean, Math.abs(x.lean)); arc = Math.max(arc, Math.abs(x.arc)); });
    expect(t.theta).toBeCloseTo(3 * Math.PI, 6);
    expect(lean).toBeGreaterThan(0.1);
    expect(arc).toBeGreaterThan(0.5);
    const u = new Turn();
    u.swoop(-1, true);
    run(u, TURN_TUNE.swoopLong + 0.1);
    expect(u.theta).toBeCloseTo(-5 * Math.PI, 6);
  });

  it('held, it spins up; let go, it coasts and lands on a face, its speed never jumping', () => {
    const t = new Turn();
    t.hold(1);
    run(t, 1);
    const early = t.omega;
    run(t, 1.5);
    expect(t.omega).toBeGreaterThan(early + 3);
    expect(t.omega).toBeLessThanOrEqual(TURN_TUNE.maxSpin);
    expect(t.theta).toBeGreaterThan(2 * Math.PI);
    t.release();
    let prev = t.omega, jump = 0, back = false;
    run(t, 8, 1 / 60, (x) => { jump = Math.max(jump, Math.abs(x.omega - prev)); if (x.omega < -1e-6) back = true; prev = x.omega; });
    expect(atFace(t.theta)).toBe(true);
    expect(t.busy).toBe(false);
    // a frame's change of speed stays what the coast or the landing makes of it: never a stop in a frame
    expect(jump).toBeLessThan(0.6);
    expect(back).toBe(false);
  });

  it('a tap during a coast carries it on, and it still lands on a face', () => {
    const t = new Turn();
    t.hold(-1);
    run(t, 1);
    t.release();
    run(t, 0.2);
    const before = t.theta;
    t.flip();
    run(t, 6);
    expect(atFace(t.theta)).toBe(true);
    expect(t.theta).toBeLessThan(before);
  });

  it('a flip during a flip follows it', () => {
    const t = new Turn();
    t.flip(); run(t, 0.3); t.flip();
    run(t, 2 * TURN_TUNE.flip + 0.2);
    expect(t.theta).toBeCloseTo(2 * Math.PI, 6);
  });
});
