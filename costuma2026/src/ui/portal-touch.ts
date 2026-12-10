// The Take On Me portal by hand (render/portal.ts; founder, 2026-12-10: "touch (including multi finger) to move the
// frame, to 'zoom' (move in and out), and tap to flip", and later the same day: "We could do one finger for spin and
// two for both position and zoom. Now that I think about it. Probably more natural."). On the picture, while the
// portal is the party's mode:
//  - one finger aims it (founder, later: "We also need window rotation [on] the gimbal in x and y for a facing
//    direction.... and then spin around Y"): dragged over the picture, the side of it nearest the camera goes with
//    the finger, across and up and down (its half width is a quarter turn either way: a finger drawn from one edge to
//    the other turns it over; up and down it tips no further than PORTAL_TUNE.tilt). Let go slowly it stays facing
//    as it was left; let go with a flick across it spins on round its own upright, slows and lands on the facing it
//    had, or its back (render/turn.ts);
//  - two fingers place it: their middle moves it, at its depth. Their pinch brings it nearer (spread) or sends it
//    further (close), but only once their spread has changed by more than a drag's wobble (TOUCH_TUNE.pinchPx,
//    pinchShare; founder: "I'm getting pinch zoom and facing lock on two finger drag that I can't remedy"): two
//    fingers drawn across the picture move it and leave its depth alone. They do not turn it;
//  - a tap (short, still) turns it half round;
//  - a still press on it (held past a tap's time) catches it: whatever turn it was making stops there;
//  - a still press beside it (off its frame) winds it up: it spins for as long as it is held, faster the longer, the
//    way that side was pushed; let go, it coasts down onto a face (founder: "swooping continuous rotation.... Static
//    hold off frame could do that (sort of a logical extension of tap flip)"). The finger slid across to its other
//    side pushes the other way: the spin slows and turns back.
// With a mouse: a drag aims it, a drag with shift held moves it, the wheel brings it nearer or sends it further.
// A finger whose release never reaches the page (an iPhone does not always deliver one; Strollzilla's stick met the
// same) would stand in the count for good: every touch after it a second finger, so a pinch against a finger that is
// not there, and no turning. So a finger is let go by more than its own release: a first touch (a primary pointer)
// means no other finger is down; the touch events' own list of touches says how many are; and the page hidden or
// left drops them all. Each one let go that way is counted (`lost`).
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
  /** a pinch: the two fingers' spread changed by more than this (CSS px) and by more than this share of itself;
   *  under it they only move it (two fingers drawn across a screen never keep their spread) */
  pinchPx: 28, pinchShare: 0.14,
  /** ms after a touch event before the fingers held are counted against the touches it listed */
  settleMs: 60,
};

interface Finger { x: number; y: number; x0: number; y0: number; t0: number; moved: boolean; spent: boolean; shift: boolean; touch: boolean }

/** what the picture's pointers hold (the debug readout, the touch check) */
export interface PortalHands { readonly fingers: number; readonly lost: number }

/**
 * Wire the picture's pointers to the portal. `rayAt` turns a point of the page (CSS px) into the camera's ray through it
 * (camera space, z = −1), null off the picture; `active` says whether the portal is the mode now.
 */
export function portalTouch(el: HTMLElement, portal: Portal, rayAt: (x: number, y: number) => THREE.Vector3 | null, active: () => boolean): PortalHands {
  const fingers = new Map<number, Finger>();
  let lost = 0;
  /** one finger aiming it: where its ray last met the panel's depth, metres across (the camera's right) and up, and
   *  the turn round its upright it has given so far at each of its moves (for the speed it lifts with) */
  let turnX: { x: number; y: number } | null = null;
  let trail: { t: number; a: number }[] = [];
  /** a mouse with shift held, moving it: the offset from the pointer's ray to the panel's centre, at its depth */
  let grab: { off: THREE.Vector3; z: number } | null = null;
  let pinch: { d0: number; z0: number; off: THREE.Vector3; zoom: boolean } | null = null;
  let wasPinch = false;
  /** the still press: its timer while it may yet be a tap or a drag, and whether it is winding the panel up now */
  let press = 0, spinning = false;
  const pts = () => [...fingers.values()];
  /** a point of the page at the panel's depth, metres across and up (camera space), null off the picture */
  const acrossAt = (x: number, y: number): { x: number; y: number } | null => {
    const r = rayAt(x, y);
    return r ? { x: r.x * -portal.panel.O.z, y: r.y * -portal.panel.O.z } : null;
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
    pinch = { d0: Math.max(10, Math.hypot(b.x - a.x, b.y - a.y)), z0, off: O.clone().sub(r.multiplyScalar(z0)), zoom: false };
  };
  const drop = () => { endSpin(); endTurn(true); fingers.clear(); grab = null; pinch = null; };
  /** a finger that is no longer there, its release never delivered: out of the hands, as a cancel */
  const lose = (id: number, why: string) => {
    if (!fingers.delete(id)) return;
    lost++;
    console.info(`portal: a finger let go without its release (${why})`);
    endSpin(); endTurn(true);
    if (fingers.size < 2) pinch = null;
    if (fingers.size === 0) grab = null;
  };
  el.addEventListener('pointerdown', (e) => {
    if (!active() || (e.pointerType === 'mouse' && e.button !== 0)) return;
    // a first touch: no other finger is down, whatever the count says
    if (e.pointerType === 'touch' && e.isPrimary) for (const [id, g] of [...fingers]) if (g.touch) lose(id, 'a first touch came down');
    const f: Finger = { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t0: e.timeStamp, moved: false, spent: false, shift: e.pointerType === 'mouse' && e.shiftKey, touch: e.pointerType === 'touch' };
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
      // a pinch once the spread has changed past a drag's wobble, counted from there (no step in its depth)
      if (!pinch.zoom && Math.abs(d - pinch.d0) > Math.max(TOUCH_TUNE.pinchPx, TOUCH_TUNE.pinchShare * pinch.d0)) { pinch.zoom = true; pinch.d0 = d; }
      // spread: nearer (bigger on the screen); the panel keeps under the fingers' middle, its offset scaled with depth
      const z = pinch.zoom ? pinch.z0 * (pinch.d0 / d) : pinch.z0;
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
      // across: round its upright; up and down: tipped (the same gearing both ways)
      const d = portal.turnOf(x.x - turnX.x);
      portal.aim(d, portal.turnOf(x.y - turnX.y));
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
  window.addEventListener('blur', drop);
  // the touch events' own count of what is down: more fingers held here than touches on the page are fingers that
  // have gone. Kept: for each touch, the finger nearest it. Counted a moment after the event, and only if no touch
  // event has come since: whether a browser sends a touch's pointer event before its touch event or after, by then
  // both have been handled (counted at once, a lift whose touch event came first would be let go here as lost, and
  // its tap or flick with it)
  let seen = 0;
  const reconcile = (e: TouchEvent) => {
    const at = ++seen, live = Array.from(e.touches, (t) => ({ x: t.clientX, y: t.clientY })), type = e.type;
    window.setTimeout(() => {
      if (at !== seen) return;
      const mine = [...fingers].filter(([, f]) => f.touch);
      if (mine.length <= live.length) return;
      const keep = new Set<number>();
      for (const t of live) {
        let best = -1, bd = Infinity;
        for (const [id, f] of mine) {
          const d = Math.hypot(f.x - t.x, f.y - t.y);
          if (!keep.has(id) && d < bd) { bd = d; best = id; }
        }
        if (best >= 0) keep.add(best);
      }
      for (const [id] of mine) if (!keep.has(id)) lose(id, `${type}: ${live.length} on the page, ${mine.length} held`);
    }, TOUCH_TUNE.settleMs);
  };
  for (const type of ['touchstart', 'touchend', 'touchcancel'] as const) window.addEventListener(type, reconcile, { passive: true, capture: true });
  // Safari's own pinch (it zooms the page despite user-scalable=no) is not wanted while the picture is the portal's:
  // a page zoomed under a picture that takes every pinch could not be zoomed back
  document.addEventListener('gesturestart', (e) => { if (active()) e.preventDefault(); });
  return { get fingers() { return fingers.size; }, get lost() { return lost; } };
}
