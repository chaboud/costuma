import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { Portal, PORTAL_TUNE, behindPanel, roundRect, type Panel } from '../src/render/portal';
import { Ground } from '../src/pose/ground';
import { guessIntrinsics } from '../src/pose/solve';
import { synthPerson } from '../src/pose/synth';
import { Tracker } from '../src/pose/tracker';
import { L } from '../src/pose/landmarks';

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

  it('turns half round after its dwell, and back after the next', () => {
    const { ground, p, grid, t } = setup(undefined);
    p.on = true;
    let time = 0;
    const run = (s: number) => { for (let i = 0; i < s * 30; i++) p.update({ subject: t, people: [t], ground, K, dt: 1 / 30, t: (time += 1 / 30), beat: 0, grid, room: null }); };
    run(PORTAL_TUNE.dwell - 0.5);
    expect(p.angle).toBeCloseTo(0, 6);
    run(0.5 + PORTAL_TUNE.turn + 0.2);
    expect(p.angle).toBeCloseTo(Math.PI, 3);
    expect(p.panel.N.z).toBeLessThan(-0.9);
    run(PORTAL_TUNE.dwell + PORTAL_TUNE.turn + 0.2);
    expect(Math.cos(p.angle)).toBeCloseTo(1, 3);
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
