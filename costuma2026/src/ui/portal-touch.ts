// The Take On Me portal by hand (render/portal.ts; founder, 2026-12-10: "touch (including multi finger) to move the
// frame, to 'zoom' (move in and out), and tap to flip", and later the same day: "We could do one finger for spin and
// two for both position and zoom. Now that I think about it. Probably more natural."). On the picture, while the
// portal is the party's mode:
//  - one finger turns it: dragged across the picture, the side of it nearest the camera goes with the finger (its half
//    width is a quarter turn, so a finger drawn from one edge to the other turns it over). Let go slowly it stays at
//    the angle it was left; let go with a flick it spins on, slows and lands on a face (render/turn.ts);
//  - two fingers place it: their middle moves it, at its depth, and their pinch brings it nearer (spread) or sends it
//    further (close). They do not turn it;
//  - a tap (short, still) turns it half round;
//  - a still press on it (held past a tap's time) catches it: whatever turn it was making stops there;
//  - a still press beside it (off its frame) winds it up: it spins for as long as it is held, faster the longer, the
//    way that side was pushed; let go, it coasts down onto a face (founder: "swooping continuous rotation.... Static
//    hold off frame could do that (sort of a logical extension of tap flip)"). The finger slid across to its other
//    side pushes the other way: the spin slows and turns back.
// With a mouse: a drag turns it, a drag with shift held moves it, the wheel brings it nearer or sends it further.
// The panel then stays as it was put, in the room, until it has been left alone for a while (render/portal.ts
// PORTAL_TUNE.idle), when it goes back to roaming.
import * as THREE from 'three';
import type { Portal } from '../render/portal';

export const TOUCH_TUNE = {
  /** a tap: shorter than this (ms) and moving less than this (CSS px); a still press past it catches or winds up */
  tapMs: 320, tapPx: 10,
  /** the wheel: the share of its depth one notch (100 px of scroll) moves it */
  wheel: 0.12,
  /** a flick: the finger's speed as it lifts is its turn over this long before (ms) */
  flickMs: 100,
};

interface Finger { x: number; y: number; x0: number; y0: number; t0: number; moved: boolean; spent: boolean; shift: boolean }

/**
 * Wire the picture's pointers to the portal. `rayAt` turns a point of the page (CSS px) into the camera's ray through it
 * (camera space, z = −1), null off the picture; `active` says whether the portal is the mode now.
 */
export function portalTouch(el: HTMLElement, portal: Portal, rayAt: (x: number, y: number) => THREE.Vector3 | null, active: () => boolean): void {
  const fingers = new Map<number, Finger>();
  /** one finger turning it: where its ray last met the panel's depth, metres across (the camera's right), and the
   *  turn it has given so far at each of its moves (for the speed it lifts with) */
  let turnX: number | null = null;
  let trail: { t: number; a: number }[] = [];
  /** a mouse with shift held, moving it: the offset from the pointer's ray to the panel's centre, at its depth */
  let grab: { off: THREE.Vector3; z: number } | null = null;
  let pinch: { d0: number; z0: number; off: THREE.Vector3 } | null = null;
  let wasPinch = false;
  /** the still press: its timer while it may yet be a tap or a drag, and whether it is winding the panel up now */
  let press = 0, spinning = false;
  const pts = () => [...fingers.values()];
  /** a point of the page at the panel's depth, metres across (camera space x), null off the picture */
  const acrossAt = (x: number, y: number): number | null => {
    const r = rayAt(x, y);
    return r ? r.x * -portal.panel.O.z : null;
  };
  /** which way a press at a point of the page pushes it: the side of the panel the finger is on, at its depth */
  const pushAt = (x: number, y: number): number => {
    const r = rayAt(x, y);
    return r ? portal.sideOf(r.multiplyScalar(-portal.panel.O.z)) : 1;
  };
  const endSpin = () => {
    window.clearTimeout(press); press = 0;
    if (spinning) { spinning = false; portal.spinEnd(); }
  };
  /** the finger's turning speed as it lifts at `now` (rad/s): its turn over the last moments (since the last move
   *  before them: a quick flick may be one move in all). A finger that had stopped before lifting has none */
  const flick = (now: number): number => {
    const from = now - TOUCH_TUNE.flickMs;
    let base = trail[0];
    for (const s of trail) { if (s.t <= from) base = s; else break; }
    const last = trail[trail.length - 1];
    if (!base || !last) return 0;
    return (last.a - base.a) / Math.max(0.016, (now - Math.max(base.t, from)) / 1000);
  };
  const endTurn = (still = false, now = 0) => {
    if (turnX === null) return;
    turnX = null;
    portal.letGo(still, still ? 0 : flick(now));
    trail = [];
  };
  /** taken in the hand, at `now`, the finger then at (x, y) of the page */
  const startTurn = (x: number, y: number, now: number) => {
    turnX = acrossAt(x, y);
    if (turnX !== null) { portal.grab(); trail = [{ t: now, a: 0 }]; }
  };
  const startMove = (f: Finger) => {
    const r = rayAt(f.x, f.y);
    if (!r) { grab = null; return; }
    const O = portal.panel.O, z = -O.z;
    grab = { off: O.clone().sub(r.multiplyScalar(z)), z };
  };
  const startPinch = () => {
    const [a, b] = pts() as [Finger, Finger];
    const r = rayAt((a.x + b.x) / 2, (a.y + b.y) / 2);
    if (!r) { pinch = null; return; }
    const O = portal.panel.O, z0 = -O.z;
    pinch = { d0: Math.max(10, Math.hypot(b.x - a.x, b.y - a.y)), z0, off: O.clone().sub(r.multiplyScalar(z0)) };
  };
  const drop = () => { endSpin(); endTurn(true); fingers.clear(); grab = null; pinch = null; };
  el.addEventListener('pointerdown', (e) => {
    if (!active() || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const f: Finger = { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t0: e.timeStamp, moved: false, spent: false, shift: e.pointerType === 'mouse' && e.shiftKey };
    fingers.set(e.pointerId, f);
    try { el.setPointerCapture(e.pointerId); } catch { /* a synthetic pointer */ }
    endSpin();
    if (fingers.size === 1) {
      wasPinch = false;
      if (f.shift) { startMove(f); return; }
      // held still past a tap's time: on the panel, the press catches it; beside it (its frame's outside, or where
      // the finger's ray never meets its plane), it winds it up
      const r = rayAt(f.x, f.y), h = r && portal.hit(r);
      if (r) press = window.setTimeout(() => {
        press = 0;
        if (!active() || fingers.size !== 1 || fingers.get(e.pointerId) !== f || f.moved) return;
        if (!h || h.out > 0) { spinning = true; portal.spin(pushAt(f.x, f.y)); } else startTurn(f.x, f.y, performance.now());
      }, TOUCH_TUNE.tapMs);
    } else {
      // a second finger: the first stops turning it (it stays as it is) and the two place it. Neither, nor any
      // finger after them, turns it again before it lifts
      wasPinch = true; endTurn(true); grab = null;
      for (const g of fingers.values()) g.spent = true;
      if (fingers.size === 2) startPinch();
    }
  });
  el.addEventListener('pointermove', (e) => {
    const f = fingers.get(e.pointerId);
    if (!f || !active()) return;
    f.x = e.clientX; f.y = e.clientY;
    if (spinning) {
      // the finger's side of the panel is the way it is pushed: slid across, the spin slows and turns back
      portal.spin(pushAt(f.x, f.y));
    } else if (fingers.size >= 2 && pinch) {
      const [a, b] = pts() as [Finger, Finger];
      const d = Math.max(10, Math.hypot(b.x - a.x, b.y - a.y));
      // spread: nearer (bigger on the screen); the panel keeps under the fingers' middle, its offset scaled with depth
      const z = pinch.z0 * (pinch.d0 / d);
      const r = rayAt((a.x + b.x) / 2, (a.y + b.y) / 2);
      if (r) portal.place(r.multiplyScalar(z).add(pinch.off.clone().multiplyScalar(z / pinch.z0)));
    } else if (f.spent) portal.keep();
    else if (fingers.size === 1) {
      // not until it has moved like a drag: a tap's wobble does not nudge the panel
      if (!f.moved && Math.hypot(f.x - f.x0, f.y - f.y0) < TOUCH_TUNE.tapPx) return;
      if (!f.moved) { f.moved = true; window.clearTimeout(press); press = 0; }
      if (f.shift) {
        const r = grab && rayAt(f.x, f.y);
        if (r && grab) portal.place(r.multiplyScalar(grab.z).add(grab.off));
        return;
      }
      // (taken from where the finger came down, when: all of a quick flick's travel is its turn, though the events
      // that brought it were one or two; what is drawn glides up to it, render/turn.ts)
      if (turnX === null) { startTurn(f.x0, f.y0, f.t0); if (turnX === null) return; }
      const x = acrossAt(f.x, f.y);
      if (x === null) return;
      const d = portal.turnOf(x - turnX);
      portal.turnBy(d);
      turnX = x;
      trail.push({ t: e.timeStamp, a: trail[trail.length - 1]!.a + d });
      if (trail.length > 64) trail.splice(0, 32);
    }
  });
  const up = (e: PointerEvent) => {
    const f = fingers.get(e.pointerId);
    if (!f) return;
    fingers.delete(e.pointerId);
    endSpin();
    endTurn(e.type !== 'pointerup', e.timeStamp);
    // (timed by the events' own stamps: a slow frame between the two handlers is not a long press)
    const tap = e.type === 'pointerup' && !wasPinch && fingers.size === 0 && e.timeStamp - f.t0 < TOUCH_TUNE.tapMs
      && Math.hypot(f.x - f.x0, f.y - f.y0) < TOUCH_TUNE.tapPx;
    if (tap && active()) portal.flip();
    // one finger left after two: it does nothing more until it lifts (the panel is where the two put it)
    if (fingers.size < 2) pinch = null;
    if (fingers.size === 0) grab = null;
  };
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
  // the wheel: nearer (up) and further (down), along the line from the camera through it
  el.addEventListener('wheel', (e) => {
    if (!active()) return;
    e.preventDefault();
    // (a wheel that counts in lines: about 33 px a line)
    const dy = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
    portal.place(portal.panel.O.clone().multiplyScalar(Math.exp((dy / 100) * TOUCH_TUNE.wheel)));
  }, { passive: false });
  // a press whose release never comes (the page hidden, the window left) must not leave it spinning or in the hand
  document.addEventListener('visibilitychange', () => { if (document.hidden) drop(); });
  window.addEventListener('blur', () => { endSpin(); endTurn(true); });
  // Safari's own pinch (it zooms the page despite user-scalable=no) is not wanted on the picture
  el.addEventListener('gesturestart', (e) => { if (active()) e.preventDefault(); });
}
