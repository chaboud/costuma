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

  /** a finger turning it at `rate` rad/s for `secs` (a move each frame, as pointer events come) */
  const drag = (t: Turn, rate: number, secs: number, each?: (t: Turn) => void) => {
    const dt = 1 / 60;
    for (let i = 0; i < Math.round(secs / dt); i++) { t.turnBy(rate * dt); t.step(dt); each?.(t); }
  };

  it('in the hand its angle is the finger\'s, what is drawn a glide behind, and let go slowly it stays at the angle it was left', () => {
    const t = new Turn();
    let step = 0, prev = t.shown;
    const watch = (x: Turn) => { step = Math.max(step, Math.abs(x.shown - prev)); prev = x.shown; };
    drag(t, 1.2, 0.75, watch);
    expect(t.inHand).toBe(true);
    expect(t.cause).toBe('hand');
    expect(t.theta).toBeCloseTo(0.9, 6);
    // drawn behind the finger by about its speed times the glide
    expect(0.9 - t.shown).toBeGreaterThan(0);
    expect(0.9 - t.shown).toBeLessThan(1.2 * TURN_TUNE.hand * 1.5);
    t.letGo();
    run(t, 1, 1 / 60, watch);
    expect(t.shown).toBeCloseTo(0.9, 3);
    expect(t.busy).toBe(false);
    expect(t.off).toBeGreaterThan(0.5);
    // no frame moved it further than the finger's own speed would
    expect(step).toBeLessThan(1.2 / 60 * 1.2);
    // and it stays: nothing turns it by itself
    run(t, 5);
    expect(t.shown).toBeCloseTo(0.9, 6);
  });

  it('let go with a flick it spins on the same way, slows and lands on a face, with no jump of speed', () => {
    for (const dir of [1, -1]) {
      const t = new Turn();
      let prev = t.shown, rate = 0, jump = 0, back = false;
      const watch = (x: Turn) => {
        const r = (x.shown - prev) * 60;
        jump = Math.max(jump, Math.abs(r - rate)); if (r * dir < -1e-6) back = true;
        rate = r; prev = x.shown;
      };
      drag(t, dir * 7, 0.35, watch);
      // (the hand's own start is the finger's doing: what is watched is the letting go and after)
      jump = 0;
      const at = t.theta;
      t.letGo();
      expect(Math.abs(t.omega)).toBeGreaterThan(TURN_TUNE.flick);
      expect(Math.abs(t.omega)).toBeLessThanOrEqual(TURN_TUNE.maxFlick);
      run(t, 9, 1 / 60, watch);
      expect(atFace(t.shown)).toBe(true);
      expect(t.shown).toBe(t.theta);
      expect(t.busy).toBe(false);
      expect((t.theta - at) * dir).toBeGreaterThan(Math.PI);
      // a frame's change of the drawn speed (rad/s): never a start or a stop in a frame
      expect(jump).toBeLessThan(0.6);
      expect(back).toBe(false);
    }
  });

  it('a quick flick, over in two frames, still spins it: the speed is the finger\'s, and what is drawn gathers it over the glide', () => {
    const t = new Turn();
    let prev = t.shown, rate = 0, jump = 0, fastest = 0;
    const watch = (x: Turn) => { const r = (x.shown - prev) * 60; jump = Math.max(jump, r - rate); fastest = Math.max(fastest, r); rate = r; prev = x.shown; };
    drag(t, 9, 2 / 60, watch);
    // (two frames in, what is drawn has hardly begun to move: its own reading would not be a flick)
    expect(Math.abs(t.omega)).toBeLessThan(TURN_TUNE.flick * 2);
    t.letGo(false, 9);
    expect(t.omega).toBe(9);
    run(t, 9, 1 / 60, watch);
    expect(fastest).toBeGreaterThan(5);
    // it gathers speed over the glide, a few frames, not in one
    expect(jump).toBeLessThan(9 * (1 - Math.exp(-1 / 60 / TURN_TUNE.hand)) * 1.1);
    expect(atFace(t.shown)).toBe(true);
    expect(t.theta).toBeGreaterThan(Math.PI);
    // faster than the cap is the cap; slower than a flick stays
    const u = new Turn();
    drag(u, 1, 0.1); u.letGo(false, 99);
    expect(u.omega).toBe(TURN_TUNE.maxFlick);
    const v = new Turn();
    drag(v, 1, 0.1); v.letGo(false, TURN_TUNE.flick * 0.9);
    run(v, 1);
    expect(v.shown).toBeCloseTo(0.1, 4);
    expect(v.busy).toBe(false);
  });

  it('left at an angle, a tap turns it half round at that angle, and settling takes it to its nearest face', () => {
    const t = new Turn();
    drag(t, 1, 0.5); t.letGo(); run(t, 1);
    const left = t.theta;
    expect(left).toBeCloseTo(0.5, 2);
    t.flip(); run(t, TURN_TUNE.flip + 0.1);
    expect(t.theta).toBeCloseTo(left + Math.PI, 6);
    t.settle();
    expect(t.busy).toBe(true);
    run(t, TURN_TUNE.settle + 0.1);
    expect(t.theta).toBeCloseTo(Math.PI, 6);
    expect(t.busy).toBe(false);
    // on a face there is nothing to settle
    t.settle();
    expect(t.busy).toBe(false);
  });

  it('taken in the hand it stops what it was doing: a flip caught half way runs on a little and stays; a second finger leaves it as it is', () => {
    const t = new Turn();
    t.flip(); run(t, TURN_TUNE.flip / 2);
    const at = t.theta, speed = t.omega;
    expect(at).toBeGreaterThan(0.5);
    expect(speed).toBeGreaterThan(2);
    t.grab();
    let prev = t.shown, rate = speed, jump = 0, back = false;
    const watch = (x: Turn) => { const r = (x.shown - prev) * 60; jump = Math.max(jump, Math.abs(r - rate)); if (r < -1e-9) back = true; rate = r; prev = x.shown; };
    run(t, 0.5, 1 / 60, watch);
    // (it ran on by its speed times the glide, slowing all the way: no stop in a frame)
    expect(t.shown - at).toBeGreaterThan(speed * TURN_TUNE.hand * 0.9);
    expect(t.shown - at).toBeLessThan(speed * TURN_TUNE.hand * 1.1);
    expect(jump).toBeLessThan(speed * (1 - Math.exp(-1 / 60 / TURN_TUNE.hand)) * 1.1);
    expect(back).toBe(false);
    const stopped = t.shown;
    t.letGo();
    run(t, 1);
    expect(t.shown).toBeCloseTo(stopped, 3);
    expect(t.busy).toBe(false);
    // dragged fast, then a second finger down: no flick, it stays where the first left it
    const u = new Turn();
    drag(u, 8, 0.25);
    u.letGo(true);
    run(u, 1);
    expect(u.shown).toBeCloseTo(2, 3);
    expect(u.busy).toBe(false);
    // while it is in the hand a tap or a swoop does nothing
    const v = new Turn();
    v.grab(); v.flip(); v.swoop(1); run(v, 2);
    expect(v.theta).toBe(0);
  });
  it('counted from elsewhere (shift), nothing about its motion changes: the same move, the same speed, the same glide', () => {
    // (a coast lands on a face, and the faces do not move with it: there, only a shift of whole half turns leaves
    // the motion as it was)
    const cases: [(t: Turn) => void, number][] = [[(t) => t.flip(), 1.25], [(t) => { t.hold(1); }, 1.25], [(t) => { t.turnBy(0.5); t.letGo(false, 6); }, 3 * Math.PI]];
    for (const [set, d] of cases) {
      const a = new Turn(), b = new Turn();
      set(a); set(b);
      run(a, 0.3); run(b, 0.3);
      b.shift(d);
      for (let i = 0; i < 240; i++) {
        a.step(1 / 60); b.step(1 / 60);
        expect(b.shown - a.shown).toBeCloseTo(d, 9);
        expect(b.theta - a.theta).toBeCloseTo(d, 9);
        expect(b.omega).toBeCloseTo(a.omega, 9);
      }
    }
  });
});
