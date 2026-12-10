import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { Portal, PORTAL_TUNE, behindPanel, roundRect, type Panel } from '../src/render/portal';
import { Ground } from '../src/pose/ground';
import { guessIntrinsics } from '../src/pose/solve';
import { synthPerson } from '../src/pose/synth';
import { Tracker } from '../src/pose/tracker';
import { L } from '../src/pose/landmarks';
import { TURN_TUNE } from '../src/render/turn';

const K = guessIntrinsics(720, 1280);
const panel = (z: number, turned = 0): Panel => ({
  O: new THREE.Vector3(0, 0, z), N: new THREE.Vector3(Math.sin(turned), 0, Math.cos(turned)),
  U: new THREE.Vector3(Math.cos(turned), 0, -Math.sin(turned)), V: new THREE.Vector3(0, 1, 0), hw: 0.4, hh: 0.55, r: 0.07, band: 0.055,
});
const ray = (x: number, y: number) => new THREE.Vector3(x, y, -1);

describe('which world a point is drawn in', () => {
  it('facing the camera: behind it through the panel, pencil; in front of it (a hand reaching out), or beside it, real', () => {
    const p = panel(-2);
    expect(behindPanel(p, ray(0, 0), 2.6)).toBe(1);
    expect(behindPanel(p, ray(0, 0), 1.6)).toBe(0);
    expect(behindPanel(p, ray(0.5, 0), 2.6)).toBe(0);
  });
  it('turned half round: the camera\'s own world is the drawn one, and through the panel the real one', () => {
    const p = panel(-2, Math.PI);
    expect(behindPanel(p, ray(0.5, 0), 2.6)).toBe(1);
    expect(behindPanel(p, ray(0, 0), 2.6)).toBe(0);
    expect(behindPanel(p, ray(0, 0), 1.6)).toBe(1);
  });
  it('edge on, nothing is seen through it', () => {
    const p = panel(-2, Math.PI / 2);
    expect(behindPanel(p, ray(0, 0), 2.6)).toBe(behindPanel(p, ray(0.6, 0), 2.6));
  });
  it('the panel\'s rounded inside', () => {
    expect(roundRect(0, 0, 0.4, 0.55, 0.07)).toBeLessThan(0);
    expect(roundRect(0.39, 0.54, 0.4, 0.55, 0.07)).toBeGreaterThan(0); // the corner is rounded off
    expect(roundRect(0.39, 0, 0.4, 0.55, 0.07)).toBeLessThan(0);
  });
});

describe('the portal in the room', () => {
  const setup = (dir: Parameters<typeof synthPerson>[0]['dir']) => {
    const tr = new Tracker(), ground = new Ground();
    const d = synthPerson({ T: { x: 0, y: -0.15, z: -2.4 }, dir }, K);
    for (let i = 1; i <= 12; i++) { tr.update([d], i * 33, K); ground.update(tr.tracks, null, 1 / 30); }
    const p = new Portal({ uCrop: { value: new THREE.Vector4(0, 0, 1, 1) }, uMirror: { value: 0 } }, { uMask: { value: null }, uOn: { value: new THREE.Vector4() } });
    const grid = { w: 90, h: 160, union: new Float32Array(90 * 160).fill(1) };
    return { tr, ground, p, grid, t: tr.tracks[0]! };
  };

  it('stands before the nearest person, toward the camera, upright, and fades in', () => {
    const { ground, p, grid, t } = setup(undefined);
    p.on = true;
    for (let i = 0; i < 30; i++) p.update({ subject: t, people: [t], ground, K, dt: 1 / 30, t: i / 30, beat: 0, grid, room: null });
    expect(p.level).toBeGreaterThan(0.95);
    const chestZ = t.T.z + (t.world[L.shL]!.z + t.world[L.shR]!.z) / 2 * 0.62 + (t.world[L.hipL]!.z + t.world[L.hipR]!.z) / 2 * 0.38;
    expect(p.panel.O.z - chestZ).toBeGreaterThan(PORTAL_TUNE.gap * 0.8);
    expect(p.panel.N.z).toBeGreaterThan(0.9); // facing the camera
    expect(p.panel.V.dot(ground.n)).toBeGreaterThan(0.999);
    expect(p.panel.hw).toBeGreaterThanOrEqual(PORTAL_TUNE.minW / 2 - 1e-6);
  });

  const runner = (x: ReturnType<typeof setup>) => {
    let time = 0;
    return (s: number, each?: () => void) => { for (let i = 0; i < s * 30; i++) { x.p.update({ subject: x.t, people: [x.t], ground: x.ground, K, dt: 1 / 30, t: (time += 1 / 30), beat: 0, grid: x.grid, room: null }); each?.(); } };
  };

  it('turns half round after its dwell, and back after the next', () => {
    const x = setup(undefined), { p } = x, run = runner(x);
    p.on = true;
    run(PORTAL_TUNE.dwell - 0.5);
    expect(p.angle).toBeCloseTo(0, 6);
    run(0.5 + TURN_TUNE.flip + 0.2);
    expect(p.angle).toBeCloseTo(Math.PI, 3);
    expect(p.panel.N.z).toBeLessThan(-0.9);
    expect(p.cause).toBe('dwell');
    run(PORTAL_TUNE.dwell + TURN_TUNE.flip + 0.2);
    expect(Math.cos(p.angle)).toBeCloseTo(1, 3);
  });

  it('every third turn is a swoop: one and a half turns, banked and swept out to the side, square all the way, landing on a face', () => {
    const x = setup(undefined), { p, ground } = x, run = runner(x);
    p.on = true;
    run(2 * (PORTAL_TUNE.dwell + TURN_TUNE.flip) + 0.3);
    expect(p.angle).toBeCloseTo(2 * Math.PI, 3);
    const O0 = p.panel.O.clone();
    let bank = 0, side = 0, skew = 0, fastest = 0, prev = p.angle;
    run(PORTAL_TUNE.dwell + TURN_TUNE.swoop + 0.3, () => {
      const P = p.panel;
      bank = Math.max(bank, Math.acos(Math.min(1, P.V.dot(ground.n))));
      side = Math.max(side, Math.abs(P.O.x - O0.x));
      skew = Math.max(skew, Math.abs(P.U.dot(P.V)), Math.abs(P.U.dot(P.N)), Math.abs(P.V.dot(P.N)), Math.abs(P.U.length() - 1), Math.abs(P.N.length() - 1));
      fastest = Math.max(fastest, Math.abs(p.angle - prev)); prev = p.angle;
    });
    expect(p.cause).toBe('swoop');
    expect(p.angle).toBeCloseTo(5 * Math.PI, 3);
    expect(p.panel.N.z).toBeLessThan(-0.9);
    expect(bank).toBeGreaterThan(0.1);
    expect(side).toBeGreaterThan(0.08);
    expect(skew).toBeLessThan(1e-6);
    // continuous: no frame turns it more than a swoop's top speed allows (1.5 × its mean)
    expect(fastest).toBeLessThan((1.6 * 3 * Math.PI / TURN_TUNE.swoop) / 30);
    // and it has come back to where it stands, upright
    run(1.5);
    expect(p.panel.V.dot(ground.n)).toBeGreaterThan(0.9995);
    expect(Math.abs(p.panel.O.x - O0.x)).toBeLessThan(0.08);
  });

  it('spun by a still press it turns on and on, makes no turn of its own meanwhile, and let go lands on a face', () => {
    const x = setup(undefined), { p } = x, run = runner(x);
    p.on = true;
    run(1);
    p.place(p.panel.O.clone());
    p.spin(1);
    run(3);
    expect(p.angle).toBeGreaterThan(2 * Math.PI);
    expect(p.cause).toBe('hold');
    expect(p.held_).toBe(true);
    p.spinEnd();
    run(8);
    // (a face: a whole number of half turns, front or back to the camera from where it stands)
    expect(Math.abs(Math.sin(p.angle))).toBeLessThan(1e-6);
    expect(Math.abs(p.panel.N.z)).toBeGreaterThan(0.99);
    expect(p.turn.busy).toBe(false);
    // the other way
    const a0 = p.angle;
    p.spin(-1); run(1.5);
    expect(p.angle).toBeLessThan(a0 - 1);
  });

  it('turned by one finger it stays at the angle it was left, turns no more by itself while in the hands, then goes to its nearest face and roams on', () => {
    const x = setup(undefined), { p } = x, run = runner(x);
    p.on = true;
    run(1);
    // a finger drawn half the panel's half width across it: an eighth of a turn
    expect(p.turnOf(p.panel.hw)).toBeCloseTo(Math.PI / 2, 6);
    const whole = p.turnOf(p.panel.hw / 2);
    for (let i = 0; i < 15; i++) { p.turnBy(whole / 15); run(1 / 30); }
    expect(p.cause).toBe('hand');
    run(0.3);
    p.letGo();
    run(1);
    expect(p.angle).toBeCloseTo(Math.PI / 4, 3);
    expect(p.handled).toBe(true);
    // not placed: it still follows its person
    expect(p.held_).toBe(false);
    // well past a dwell, it has not turned
    run(PORTAL_TUNE.idle - 2);
    expect(p.angle).toBeCloseTo(Math.PI / 4, 3);
    // left alone, it turns back to the camera (the front it was nearer), then its dwell turns it again
    run(1.2 + PORTAL_TUNE.aimBack + 0.8);
    expect(p.handled).toBe(false);
    expect(p.angle).toBeCloseTo(0, 6);
    run(PORTAL_TUNE.dwell + TURN_TUNE.flip + 0.3);
    expect(p.angle).toBeCloseTo(Math.PI, 6);
    expect(p.cause).toBe('dwell');
  });

  it('aimed by one finger it faces as it was left, across and up; a flick spins it round its tipped upright and lands on that facing; left alone it turns back to the camera, upright', () => {
    const x = setup(undefined), { p } = x, run = runner(x);
    p.on = true;
    run(1);
    const square = () => {
      const P = p.panel;
      expect(Math.abs(P.N.dot(P.U))).toBeLessThan(1e-6); expect(Math.abs(P.N.dot(P.V))).toBeLessThan(1e-6); expect(Math.abs(P.U.dot(P.V))).toBeLessThan(1e-6);
      expect(P.N.length()).toBeCloseTo(1, 6);
    };
    // a finger drawn a quarter of its width to the right and as far up: an eighth of a turn each way
    const q = p.turnOf(p.panel.hw / 2);
    for (let i = 0; i < 15; i++) { p.aim(q / 15, q / 15); run(1 / 30); square(); }
    run(0.3);
    p.letGo();
    run(1);
    expect(p.yaw).toBeCloseTo(Math.PI / 4, 3);
    expect(p.pitch).toBeCloseTo(Math.PI / 4, 3);
    // its front has gone to the camera's right and up (outer ring: tipped; inner: round the tipped upright)
    const N = p.panel.N, V = p.panel.V;
    expect(N.x).toBeCloseTo(Math.SQRT1_2, 1); expect(N.y).toBeCloseTo(0.5, 1); expect(N.z).toBeCloseTo(0.5, 1);
    expect(V.y).toBeCloseTo(Math.SQRT1_2, 1); expect(V.z).toBeCloseTo(-Math.SQRT1_2, 1);
    // it stays, and makes no turn of its own, while in the hands (not placed, it still floats where it stands, and
    // faces from there: a degree or two)
    const facing = N.clone(), upright = V.clone();
    run(PORTAL_TUNE.idle - 3);
    expect(p.panel.N.dot(facing)).toBeGreaterThan(0.999);
    expect(p.yaw).toBeCloseTo(Math.PI / 4, 6); expect(p.pitch).toBeCloseTo(Math.PI / 4, 6);
    // a flick across it: it spins on round its upright, tipped as it is, and comes to rest on the facing it had, or
    // its back; what the flick's own drag turned it by went with the spin
    for (let i = 0; i < 3; i++) { p.aim(0.12, 0); run(1 / 30); }
    p.letGo(false, 8);
    let off = 0, turned = 0, prev = p.angle;
    run(8, () => { off = Math.max(off, 1 - p.panel.V.dot(upright)); turned += Math.abs(p.angle - prev); prev = p.angle; square(); });
    expect(turned).toBeGreaterThan(Math.PI * 0.9);
    // (it banks a little as it spins: the axis leans by TURN_TUNE.lean at most)
    expect(off).toBeLessThan(1 - Math.cos(TURN_TUNE.lean + 0.05));
    expect(p.turn.busy).toBe(false);
    expect(Math.abs(p.panel.N.dot(facing))).toBeGreaterThan(0.999);
    expect(p.panel.V.dot(upright)).toBeGreaterThan(0.999);
    expect(Math.abs(Math.sin(p.turn.theta))).toBeLessThan(1e-9);
    expect(p.yaw).toBeCloseTo(Math.PI / 4, 3);
    // tipped no further than its limit, however far the finger goes
    for (let i = 0; i < 30; i++) { p.aim(0, 0.2); run(1 / 30); }
    p.letGo();
    run(0.6);
    expect(p.pitch).toBeCloseTo(PORTAL_TUNE.tilt, 3);
    // left alone: back to the camera, upright, setting off and arriving at rest (no step in its turning)
    run(PORTAL_TUNE.idle - 1.5);
    let step = 0, last = p.panel.N.clone(), jerk = 0, lastStep = 0;
    run(1.5 + PORTAL_TUNE.aimBack + 1, () => { const d = p.panel.N.angleTo(last); jerk = Math.max(jerk, Math.abs(d - lastStep)); step = Math.max(step, d); lastStep = d; last = p.panel.N.clone(); square(); });
    expect(p.yaw).toBeCloseTo(0, 5); expect(p.pitch).toBeCloseTo(0, 5);
    expect(Math.abs(p.panel.N.z)).toBeGreaterThan(0.99);
    expect(p.panel.V.y).toBeGreaterThan(0.999);
    expect(Math.abs(Math.sin(p.angle))).toBeLessThan(1e-5);
    // (a frame's turn never changes by more than a few thousandths of a radian from the frame before: no jolt)
    expect(step).toBeGreaterThan(0.01);
    expect(jerk).toBeLessThan(0.012);
  });

  it('knows where a ray meets it: on its frame, beside it, and on which side', () => {
    const x = setup(undefined), { p } = x, run = runner(x);
    p.on = true;
    run(1);
    const P = p.panel, ray = (q: THREE.Vector3) => q.clone().multiplyScalar(1 / -q.z);
    expect(p.hit(ray(P.O))!.out).toBeLessThan(0);
    const beside = P.O.clone().addScaledVector(P.U, P.hw + P.band + 0.2);
    expect(p.hit(ray(beside))!.out).toBeGreaterThan(0.1);
    expect(p.sideOf(beside)).toBe(1);
    expect(p.sideOf(P.O.clone().addScaledVector(P.U, -0.5))).toBe(-1);
  });

  it('a hand reached out to the camera is nearer than the panel; a hand down by the side is behind it', () => {
    const at = (dir: Parameters<typeof synthPerson>[0]['dir'], j: number) => {
      const { ground, p, grid, t } = setup(dir);
      p.on = true;
      for (let i = 0; i < 20; i++) p.update({ subject: t, people: [t], ground, K, dt: 1 / 30, t: i / 30, beat: 0, grid, room: null });
      const im = t.image[j]!;
      const d = new THREE.Vector3((im.x * K.w - K.cx) / K.f, -(im.y * K.h - K.cy) / K.f, -1);
      return behindPanel(p.panel, d, p.depthAt(im.x, im.y).person);
    };
    expect(at({ armR: [-0.15, -0.1, 1], forearmR: [0, 0, 1] }, L.wrR)).toBe(0);
    expect(at(undefined, L.wrR)).toBe(1);
  });

  it('the room is the floor where the ray meets it, else far (or the depth model, nearer)', () => {
    const { ground, p, grid, t } = setup(undefined);
    p.on = true;
    for (let i = 0; i < 20; i++) p.update({ subject: t, people: [t], ground, K, dt: 1 / 30, t: i / 30, beat: 0, grid, room: null });
    expect(p.depthAt(0.5, 0.02).room).toBeGreaterThanOrEqual(PORTAL_TUNE.far - 0.01);
    // the bottom row: the floor plane n·x = h met by that row's ray (the grid's cell centre)
    const v = (Math.floor(0.98 * grid.h) + 0.5) / grid.h, u = (Math.floor(0.5 * grid.w) + 0.5) / grid.w;
    const d = new THREE.Vector3((u * K.w - K.cx) / K.f, -(v * K.h - K.cy) / K.f, -1);
    expect(p.depthAt(0.5, 0.98).room).toBeCloseTo(ground.h / ground.n.dot(d), 2);
    // the depth model's metres where it says nearer
    p.update({ subject: t, people: [t], ground, K, dt: 1 / 30, t: 1, beat: 0, grid, room: () => 1.2 });
    expect(p.depthAt(0.5, 0.02).room).toBeCloseTo(1.2, 2);
  });
});
