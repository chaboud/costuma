// The Take On Me portal by hand (render/portal.ts; founder, 2026-12-10: "touch (including multi finger) to move the
// frame, to 'zoom' (move in and out), and tap to flip"). On the picture, while the portal is the party's mode:
//  - one finger drags it: it stays under the finger at its depth (the finger's ray, the panel's distance);
//  - two fingers pinch it nearer (spread) or further (close), move it by their middle, and turn it by their twist;
//  - a tap (short, still) turns it half round;
//  - a still press beside it (off its frame, held past a tap's time) spins it for as long as it is held, faster the
//    longer, the way that side was pushed; let go, it coasts down onto a face (founder, the same day: "swooping
//    continuous rotation.... Static hold off frame could do that (sort of a logical extension of tap flip)"). The
//    finger slid across to its other side pushes the other way: the spin slows and turns back.
// The panel then stays where it was put, in the room, until it has been left alone for a while (render/portal.ts
// PORTAL_TUNE.idle), when it goes back to roaming.
import * as THREE from 'three';
import type { Portal } from '../render/portal';

export const TOUCH_TUNE = {
  /** a tap: shorter than this (ms) and moving less than this (CSS px); a still press past it, off the frame, spins */
  tapMs: 320, tapPx: 10,
};

interface Finger { x: number; y: number; x0: number; y0: number; t0: number; moved: boolean }

/**
 * Wire the picture's pointers to the portal. `rayAt` turns a point of the page (CSS px) into the camera's ray through it
 * (camera space, z = −1), null off the picture; `active` says whether the portal is the mode now; `mirrored` whether
 * the picture is shown mirrored (a twist turns the other way).
 */
export function portalTouch(el: HTMLElement, portal: Portal, rayAt: (x: number, y: number) => THREE.Vector3 | null, active: () => boolean, mirrored: () => boolean): void {
  const fingers = new Map<number, Finger>();
  let grab: { off: THREE.Vector3; z: number } | null = null;
  let pinch: { d0: number; a0: number; z0: number; off: THREE.Vector3; twist0: number } | null = null;
  let wasPinch = false;
  /** the still press: its timer while it may yet be a tap or a drag, and whether it is spinning the panel now */
  let press = 0, spinning = false;
  const pts = () => [...fingers.values()];
  /** which way a press at a point of the page pushes it: the side of the panel the finger is on, at its depth */
  const pushAt = (x: number, y: number): number => {
    const r = rayAt(x, y);
    return r ? portal.sideOf(r.multiplyScalar(-portal.panel.O.z)) : 1;
  };
  const endSpin = () => {
    window.clearTimeout(press); press = 0;
    if (spinning) { spinning = false; portal.spinEnd(); }
  };
  /** one finger: the offset from the finger's ray to the panel's centre, at its depth */
  const startDrag = (f: Finger) => {
    const r = rayAt(f.x, f.y);
    if (!r) { grab = null; return; }
    const O = portal.panel.O, z = -O.z;
    grab = { off: O.clone().sub(r.multiplyScalar(z)), z };
  };
  const startPinch = () => {
    const [a, b] = pts() as [Finger, Finger];
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, r = rayAt(mx, my);
    if (!r) { pinch = null; return; }
    const O = portal.panel.O, z0 = -O.z;
    pinch = { d0: Math.max(10, Math.hypot(b.x - a.x, b.y - a.y)), a0: Math.atan2(b.y - a.y, b.x - a.x), z0, off: O.clone().sub(r.multiplyScalar(z0)), twist0: portal.twisted };
    grab = null;
  };
  el.addEventListener('pointerdown', (e) => {
    if (!active()) return;
    const f: Finger = { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t0: e.timeStamp, moved: false };
    fingers.set(e.pointerId, f);
    try { el.setPointerCapture(e.pointerId); } catch { /* a synthetic pointer */ }
    endSpin();
    if (fingers.size === 1) {
      wasPinch = false; startDrag(f);
      // beside the panel (its frame's outside, or where the finger's ray never meets its plane): held still past a
      // tap's time, the press spins it. A press on it waits to be dragged, as before.
      const r = rayAt(f.x, f.y), h = r && portal.hit(r);
      if (r && (!h || h.out > 0)) {
        press = window.setTimeout(() => {
          press = 0;
          if (!active() || fingers.size !== 1 || fingers.get(e.pointerId) !== f || f.moved) return;
          spinning = true; grab = null;
          portal.spin(pushAt(f.x, f.y));
        }, TOUCH_TUNE.tapMs);
      }
    } else if (fingers.size === 2) { wasPinch = true; startPinch(); }
  });
  el.addEventListener('pointermove', (e) => {
    const f = fingers.get(e.pointerId);
    if (!f || !active()) return;
    f.x = e.clientX; f.y = e.clientY;
    if (spinning) {
      // the finger's side of the panel is the way it is pushed: slid across, the spin slows and turns back
      portal.spin(pushAt(f.x, f.y));
    } else if (fingers.size === 1 && grab) {
      // not until it has moved like a drag: a tap's wobble does not nudge the panel
      if (!f.moved && Math.hypot(f.x - f.x0, f.y - f.y0) < TOUCH_TUNE.tapPx) return;
      f.moved = true;
      window.clearTimeout(press); press = 0;
      const r = rayAt(f.x, f.y);
      if (r) portal.place(r.multiplyScalar(grab.z).add(grab.off));
    } else if (fingers.size >= 2 && pinch) {
      const [a, b] = pts() as [Finger, Finger];
      const d = Math.max(10, Math.hypot(b.x - a.x, b.y - a.y)), ang = Math.atan2(b.y - a.y, b.x - a.x);
      // spread: nearer (bigger on the screen); the panel keeps under the fingers' middle, its offset scaled with depth
      const z = pinch.z0 * (pinch.d0 / d);
      const r = rayAt((a.x + b.x) / 2, (a.y + b.y) / 2);
      if (r) portal.place(r.multiplyScalar(z).add(pinch.off.clone().multiplyScalar(z / pinch.z0)));
      let da = ang - pinch.a0;
      if (da > Math.PI) da -= 2 * Math.PI; else if (da < -Math.PI) da += 2 * Math.PI;
      portal.twist(pinch.twist0 - da * (mirrored() ? -1 : 1));
    }
  });
  const up = (e: PointerEvent) => {
    const f = fingers.get(e.pointerId);
    if (!f) return;
    fingers.delete(e.pointerId);
    const spun = spinning;
    endSpin();
    // (timed by the events' own stamps: a slow frame between the two handlers is not a long press)
    const tap = e.type === 'pointerup' && !wasPinch && fingers.size === 0 && e.timeStamp - f.t0 < TOUCH_TUNE.tapMs
      && Math.hypot(f.x - f.x0, f.y - f.y0) < TOUCH_TUNE.tapPx;
    if (tap && active()) portal.flip();
    // one finger left after a pinch: it drags on from where it is
    if (fingers.size === 1 && !spun) { const g = pts()[0]!; g.x0 = g.x; g.y0 = g.y; g.t0 = 0; g.moved = true; startDrag(g); pinch = null; }
    if (fingers.size === 0) { grab = null; pinch = null; }
  };
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
  // a press whose release never comes (the page hidden, the window left) must not leave it spinning
  document.addEventListener('visibilitychange', () => { if (document.hidden) { endSpin(); fingers.clear(); grab = null; pinch = null; } });
  window.addEventListener('blur', endSpin);
  // Safari's own pinch (it zooms the page despite user-scalable=no) is not wanted on the picture
  el.addEventListener('gesturestart', (e) => { if (active()) e.preventDefault(); });
}
