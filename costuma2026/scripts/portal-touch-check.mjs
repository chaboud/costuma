// The Take On Me portal by hand (ui/portal-touch.ts; founder, 2026-12-10: "touch (including multi finger) to move the
// frame, to 'zoom' (move in and out), and tap to flip. If idle long enough it can [roam]", then "We could do one finger
// for spin and two for both position and zoom"): headless Chromium as a phone with touch, the synthetic dancers,
// party mode on the portal; touches sent through the debugger (real touch points, so the page sees touch pointers).
// Checks that
//  - a tap turns it half round, and does not change the party's effect;
//  - a still press beside it spins it on and on (past a whole turn) the way that side was pushed, and let go it coasts
//    onto a face; a still press on it catches it and does not spin it;
//  - two fingers spread bring it nearer and their middle moves it, twisting them does not turn it, and the finger
//    left when one lifts does nothing;
//  - one finger dragged across it turns it by the finger's move (its half width a quarter turn), without moving it,
//    and let go slowly it stays at that angle;
//  - a flick (the same drag in 80 ms) spins it on, and it lands on a face;
//  - left alone past the idle time it is out of the hands, on a face, roaming again.
// Exit 1 on a failure.   npm run build && node scripts/portal-touch-check.mjs     (IDLE=s to wait, default 12; EVENTS=1 logs every pointer and touch event)
import { createRequire } from 'node:module';
import { serveBuild } from './serve.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const server = await serveBuild();
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
const page = await ctx.newPage();
page.on('pageerror', (e) => console.log('pageerror', e.message));
// (a finger let go without its release says so, and why)
page.on('console', (m) => { if (/^portal:/.test(m.text())) console.log('     page:', m.text()); });
let fails = 0;
const ok = (c, what) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${what}`); if (!c) fails++; };
// (the drawing small: software GL takes seconds over it at its real size, and the panel's idle time is real time)
await page.goto(`${server.url}index.html?test=1&synth=2&c=skeleton&pencilpx=${process.env.PENCILPX ?? 240}`);
await page.waitForFunction(() => window.__costuma?.started && window.__costuma.frame > 8, null, { timeout: 240000 });
await page.evaluate(() => { const c = window.__costuma; c.setScene('party'); c.chooseEffect('portal'); });
await page.waitForFunction(() => window.__costuma.portal.level > 0.9, null, { timeout: 240000, polling: 500 });
// the idle time is real time, and how long the steps below take is this machine's: until the step that is about
// being left alone, the panel is never left alone (run beside another check on software GL, a flick's spin took over
// ten seconds, the panel went back to its person before the next step, and that step failed for it)
const idle = await page.evaluate(() => { const T = window.__costuma.PORTAL_TUNE, was = T.idle; T.idle = 1e6; return was; });
// EVENTS=1: every pointer and touch event the picture gets, and what the handler holds after it
if (process.env.EVENTS) {
  page.on('console', (m) => { if (/^ev /.test(m.text())) console.log('     ' + m.text()); });
  await page.evaluate(() => {
    const el = document.querySelector('#stage'), c = window.__costuma;
    for (const t of ['pointerdown', 'pointerup', 'pointercancel']) el.addEventListener(t, (e) => console.log(`ev ${t} id ${e.pointerId} primary ${e.isPrimary} at ${e.clientX.toFixed(0)},${e.clientY.toFixed(0)} held ${c.portalHands.fingers} inHand ${c.portal.turn.inHand} holding ${c.portal.turn.holding}`));
    for (const t of ['touchstart', 'touchend', 'touchcancel']) window.addEventListener(t, (e) => console.log(`ev ${t} touches ${e.touches.length} held ${c.portalHands.fingers}`));
  });
}
const cdp = await ctx.newCDPSession(page);
const touch = (type, points, timestamp) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y, id], i) => ({ x, y, id: id ?? i })), ...(timestamp ? { timestamp } : {}) });
// (a point is [x, y] or [x, y, id]; on a touchEnd the points are the fingers lifted, none meaning all of them)
const frames = async (n) => { const f0 = await page.evaluate(() => window.__costuma.frame); await page.waitForFunction((f) => window.__costuma.frame > f, f0 + n - 1, { timeout: 120000, polling: 100 }); };
const state = () => page.evaluate(() => { const p = window.__costuma.portal, P = p.panel; return { O: P.O.toArray(), angle: p.angle, yaw: p.yaw, pitch: p.pitch, N: P.N.toArray(), lost: window.__costuma.portalHands.lost, fingers: window.__costuma.portalHands.fingers, held: p.held_, handled: p.handled, effect: window.__costuma.settings.effect, cause: p.cause, theta: p.turn.theta, shown: p.turn.shown, omega: p.turn.omega, holding: p.turn.holding, inHand: p.turn.inHand, busy: p.turn.busy, hw: P.hw }; });
// a point of the room `dx` metres to the camera's right of the panel's centre, on the screen (CSS px), and whether the
// camera's ray through it meets the panel's frame (the page's own rule: portal.hit)
const beside = (dx) => page.evaluate((dx) => {
  const c = window.__costuma, K = c.intrinsics(), cv = c.stage.cover, P = c.portal.panel, O = P.O;
  const q = O.clone(); q.x += dx;
  const vx = K.cx + (K.f * q.x) / -q.z, vy = K.cy - (K.f * q.y) / -q.z;
  let x = (vx - cv.ox) * cv.s; if (cv.mirror) x = cv.cw - x;
  const h = c.portal.hit(q.clone().multiplyScalar(1 / -q.z));
  return { x, y: (vy - cv.oy) * cv.s, out: h ? h.out : Infinity, reach: P.hw + P.band, w: cv.cw };
}, dx);
// where the panel's centre is on the screen (CSS px): project it as the page does (stage.cover, the camera)
const screenOfPanel = () => page.evaluate(() => {
  const c = window.__costuma, K = c.intrinsics(), cv = c.stage.cover, O = c.portal.panel.O;
  const vx = K.cx + (K.f * O.x) / -O.z, vy = K.cy - (K.f * O.y) / -O.z;
  let x = (vx - cv.ox) * cv.s; if (cv.mirror) x = cv.cw - x;
  return [x, (vy - cv.oy) * cv.s];
});

// a tap: half round
let s0 = await state();
let [px, py] = await screenOfPanel();
// (both halves sent at once: the debugger waits for each to be handled, and a headless frame takes a second, so
// awaited one by one a tap lasted 1.8 s)
await Promise.all([touch('touchStart', [[px, py]]), touch('touchEnd', [])]);
await frames(1);
const cause = (await state()).cause;
await frames(2);
await page.waitForTimeout(2500);
await frames(2);
let s1 = await state();
ok(Math.abs(Math.cos(s1.angle - s0.angle) + 1) < 0.05 || Math.abs(s1.angle - s0.angle - Math.PI) < 0.3, `a tap turns it half round (${s0.angle.toFixed(2)} → ${s1.angle.toFixed(2)} rad)`);
ok(cause === 'tap', `the turn was the tap's (${cause || 'none'})`);
ok(s1.effect === 'portal', `a tap does not change the party's effect (${s1.effect})`);

// a still press beside it (its right, off the frame): it spins on, that way, past a whole turn; let go, it lands on a face
{
  const r = (await beside(0)).reach;
  const b = await beside(r + 0.25);
  ok(b.out > 0 && b.x > 4 && b.x < b.w - 4, `a point ${(r + 0.25).toFixed(2)} m to its right is beside its frame (${b.out.toFixed(2)} m outside) and on the screen (${b.x.toFixed(0)} of ${b.w} px)`);
  await touch('touchStart', [[b.x, b.y]]);
  await page.waitForFunction(() => window.__costuma.portal.turn.holding, null, { timeout: 60000, polling: 50 }).catch(() => {});
  const h0 = await state();
  ok(h0.holding && h0.cause === 'hold', `held still past a tap's time, it is spinning (${h0.cause || 'none'})`);
  let back = false, last = h0.theta, fastest = 0;
  for (let i = 0; i < 40 && last - h0.theta < 2.2 * Math.PI; i++) {
    await frames(1);
    const s = await state();
    if (s.theta < last - 1e-6) back = true;
    last = s.theta; fastest = Math.max(fastest, s.omega);
  }
  ok(last - h0.theta > 2 * Math.PI && !back, `it turned on and on while held: ${((last - h0.theta) / (2 * Math.PI)).toFixed(2)} turns, never back, up to ${fastest.toFixed(1)} rad/s`);
  await touch('touchEnd', []);
  await page.waitForFunction(() => !window.__costuma.portal.turn.busy, null, { timeout: 240000, polling: 200 }).catch(() => {});
  const h1 = await state();
  ok(!h1.busy && Math.abs(Math.sin(h1.theta)) < 1e-6 && h1.theta >= last, `let go, it coasted on and came to rest on a face (${(h1.theta / Math.PI).toFixed(3)} half turns)`);
  // a still press on it: it is caught (in the hand), not spun
  [px, py] = await screenOfPanel();
  await touch('touchStart', [[px, py]]);
  await page.waitForTimeout(900);
  await frames(1);
  const h2 = await state();
  await touch('touchEnd', []);
  ok(!h2.holding && h2.inHand, `a still press on it catches it and does not spin it (${h2.holding ? 'spinning' : h2.inHand ? 'in the hand' : 'untouched'})`);
  await frames(2);
  const h3 = await state();
  ok(!h3.inHand && Math.abs(h3.theta - h2.theta) < 1e-6, `let go, it stays as it was (${(h3.theta / Math.PI).toFixed(3)} half turns)`);
}

// two fingers drawn across the picture, their spread wobbling as a hand's does (80 px, ±12): it goes with them, and
// its depth is left alone (founder: "I'm getting pinch zoom ... on two finger drag"). (Dragged right: the synthetic
// dancer stands at the picture's left, and a panel sent further left put the next gesture's first finger off the screen)
[px, py] = await screenOfPanel();
s0 = await state();
await touch('touchStart', [[px - 40, py], [px + 40, py]]);
for (let i = 1; i <= 6; i++) { const d = 40 + (i % 2 ? 6 : -5), mx = px + i * 9, my = py - i * 5; await touch('touchMove', [[mx - d, my + (i % 3)], [mx + d, my - (i % 2) * 3]]); await frames(1); }
await touch('touchEnd', []);
await frames(3);
s1 = await state();
{
  const [qx, qy] = await screenOfPanel();
  ok(Math.abs(s1.O[2] - s0.O[2]) < 0.01 * -s0.O[2], `two fingers dragged 54 px right and 30 up, their spread wobbling 70–92 px: its depth stays (${(-s0.O[2]).toFixed(3)} → ${(-s1.O[2]).toFixed(3)} m)`);
  ok(Math.abs(qx - px - 54) < 14 && Math.abs(qy - py + 30) < 14, `and it went with them (${(qx - px).toFixed(0)}, ${(qy - py).toFixed(0)} px on screen)`);
  ok(Math.abs(s1.angle - s0.angle) < 1e-6, `and did not turn (${(s1.angle - s0.angle).toFixed(4)} rad)`);
}

// two fingers: spread, nearer; their middle moved, it moves; twisted, it does not turn
[px, py] = await screenOfPanel();
s0 = await state();
await touch('touchStart', [[px - 40, py], [px + 40, py]]);
for (let i = 1; i <= 6; i++) { const d = 40 + i * 12, a = i * 0.06, mx = px + i * 8; await touch('touchMove', [[mx - d * Math.cos(a), py - d * Math.sin(a)], [mx + d * Math.cos(a), py + d * Math.sin(a)]]); await frames(1); }
await frames(3);
s1 = await state();
ok(-s1.O[2] < -s0.O[2] * 0.8, `two fingers spread from 80 to 224 px: nearer (${(-s0.O[2]).toFixed(2)} → ${(-s1.O[2]).toFixed(2)} m; a pinch from where the spread passed a drag's wobble)`);
{
  const [qx] = await screenOfPanel();
  ok(qx > px + 30 && qx < px + 66, `their middle moved 48 px right: it went with it (${(qx - px).toFixed(0)} px on screen)`);
}
ok(Math.abs(s1.angle - s0.angle) < 1e-6 && !s1.inHand, `twisted 0.36 rad: it did not turn (${(s0.angle / Math.PI).toFixed(3)} → ${(s1.angle / Math.PI).toFixed(3)} half turns)`);
ok(s1.held, 'and it is in the hands (it stays where it was put)');
// one of the two lifts: the one left does nothing more
{
  const mx = px + 48, d = 112, a = 0.36;
  const left = [mx - d * Math.cos(a), py - d * Math.sin(a), 0], right = [mx + d * Math.cos(a), py + d * Math.sin(a)];
  await touch('touchEnd', [left]);
  for (let i = 1; i <= 4; i++) { await touch('touchMove', [[right[0] - i * 25, right[1] - i * 6, 1]]); await frames(1); }
  await touch('touchEnd', [[right[0] - 100, right[1] - 24, 1]]);
  const down = await page.evaluate(() => window.__costuma.portal.turn.inHand);
  ok(!down, 'and no finger is left on it');
  await frames(3);
  const s2 = await state();
  const moved = Math.hypot(s2.O[0] - s1.O[0], s2.O[1] - s1.O[1], s2.O[2] - s1.O[2]);
  ok(moved < 0.03 && Math.abs(s2.angle - s1.angle) < 1e-6 && Math.abs(s2.pitch - s1.pitch) < 1e-6 && !s2.inHand, `the finger left when one lifts, dragged 100 px, neither moves nor turns it (${moved.toFixed(3)} m, ${(s2.angle - s1.angle).toFixed(3)} rad)`);
}

// what a move of `dx` px across the screen turns it by, by the page's own rule (the panel's depth and half width)
const turnOfPx = (dx) => page.evaluate((dx) => {
  const c = window.__costuma, K = c.intrinsics(), cv = c.stage.cover, p = c.portal;
  return p.turnOf(((cv.mirror ? -dx : dx) / cv.s / K.f) * -p.panel.O.z);
}, dx);

// one finger dragged right across it, and a little down: it turns (the synthetic picture is not mirrored: its near
// side goes right) and tips by as much as the finger went down, does not move, and let go slowly stays facing so
[px, py] = await screenOfPanel();
s0 = await state();
{
  const step = 14, n = 6;
  await touch('touchStart', [[px - 40, py]]);
  for (let i = 1; i <= n; i++) { await touch('touchMove', [[px - 40 + i * step, py + i * 3]]); await frames(1); }
  // (the move past a tap's wobble takes it in the hand, from where the finger came down: all its travel is the turn)
  const want = await turnOfPx(step * n);
  await frames(2);
  const mid = await state();
  ok(mid.inHand && mid.cause === 'hand', `one finger dragged across it has it in the hand (${mid.cause || 'none'})`);
  await page.waitForTimeout(300);
  await touch('touchEnd', []);
  await frames(4);
  s1 = await state();
  ok(Math.abs(s1.angle - s0.angle - want) < 0.02 && want > 0.3, `dragged ${step * n} px right: it turned ${(s1.angle - s0.angle).toFixed(2)} rad (${want.toFixed(2)} by its rule: half its width, a quarter turn)`);
  const tip = -(await turnOfPx(3 * n));
  ok(Math.abs(s1.pitch - s0.pitch - tip) < 0.02, `and ${3 * n} px down: it tipped ${(s1.pitch - s0.pitch).toFixed(2)} rad (${tip.toFixed(2)} by the same rule)`);
  ok(!s1.busy && Math.abs(s1.yaw - s0.yaw - want) < 0.02 && Math.abs(Math.sin(s1.theta)) < 1e-6, `let go slowly, it stays facing so: the facing is ${s1.yaw.toFixed(2)} rad round, the turn itself on a face (${(s1.theta / Math.PI).toFixed(3)} half turns)`);
  const moved = Math.hypot(s1.O[0] - s0.O[0], s1.O[1] - s0.O[1], s1.O[2] - s0.O[2]);
  ok(moved < 0.03, `and it did not move (${moved.toFixed(3)} m)`);
}

// one finger dragged up it: the face toward the camera tips up (the gimbal's outer ring: whichever of its sides is
// showing, the near one goes with the finger), by the same rule, and it turns no way round
{
  // (the near face's normal: its front's, or with its back to the camera the other way)
  const nearUp = (s) => (s.N[2] >= 0 ? 1 : -1) * s.N[1];
  [px, py] = await screenOfPanel();
  s0 = await state();
  const step = 12, n = 6;
  await touch('touchStart', [[px + 20, py + 40]]);
  for (let i = 1; i <= n; i++) { await touch('touchMove', [[px + 20, py + 40 - i * step]]); await frames(1); }
  const want = await turnOfPx(step * n);
  await page.waitForTimeout(300);
  await touch('touchEnd', []);
  await frames(4);
  s1 = await state();
  ok(Math.abs(s1.pitch - s0.pitch - want) < 0.02 && want > 0.25, `dragged ${step * n} px up: it tipped ${(s1.pitch - s0.pitch).toFixed(2)} rad (${want.toFixed(2)} by its rule), the face toward the camera ${nearUp(s1) > nearUp(s0) ? 'higher' : 'no higher'} (its normal's y ${nearUp(s0).toFixed(2)} → ${nearUp(s1).toFixed(2)}, its ${s1.N[2] >= 0 ? 'front' : 'back'} showing)`);
  ok(nearUp(s1) > nearUp(s0) + 0.1 && Math.abs(s1.yaw - s0.yaw) < 0.01, `and it turned no way round (${(s1.yaw - s0.yaw).toFixed(3)} rad)`);
  const moved = Math.hypot(s1.O[0] - s0.O[0], s1.O[1] - s0.O[1], s1.O[2] - s0.O[2]);
  ok(moved < 0.03 && !s1.busy, `and it did not move (${moved.toFixed(3)} m)`);
}

// a flick: the same drag in 80 ms, the finger lifted as it moves (the debugger's own event times, so the page's
// measure of the finger's speed is of these)
{
  [px, py] = await screenOfPanel();
  s0 = await state();
  const t0 = Date.now() / 1000 + 0.05, step = 16, n = 5;
  const sends = [touch('touchStart', [[px - 40, py]], t0)];
  for (let i = 1; i <= n; i++) sends.push(touch('touchMove', [[px - 40 + i * step, py]], t0 + i * 0.016));
  sends.push(touch('touchEnd', [], t0 + n * 0.016 + 0.004));
  const want = await turnOfPx(step * n);
  await Promise.all(sends);
  await frames(1);
  const f1 = await state();
  ok(f1.cause === 'hand' && !f1.inHand && f1.busy, `a flick (${step * n} px in ${n * 16} ms) leaves it turning (${f1.busy ? 'turning' : 'at rest'}, ${f1.omega.toFixed(1)} rad/s now; the finger's ${(want / (n * 0.016 + 0.004)).toFixed(1)} rad/s)`);
  await page.waitForFunction(() => !window.__costuma.portal.turn.busy, null, { timeout: 240000, polling: 200 }).catch(() => {});
  const f2 = await state();
  ok(!f2.busy && Math.abs(Math.sin(f2.theta)) < 1e-6 && f2.theta > s0.theta + want + 0.3, `it spun on and came to rest on a face (${(s0.theta / Math.PI).toFixed(3)} → ${(f2.theta / Math.PI).toFixed(3)} half turns)`);
  ok(Math.abs(f2.yaw - s0.yaw) < 0.02 && Math.abs(f2.pitch - s0.pitch) < 0.05, `on the facing it had: a flick spins it, it does not aim it (facing ${s0.yaw.toFixed(2)} → ${f2.yaw.toFixed(2)} rad round, tipped ${s0.pitch.toFixed(2)} → ${f2.pitch.toFixed(2)})`);
}

// a finger whose release never reaches the page (an iPhone's lost pointerup): it must not stand in the count. A first
// touch after it is one finger, not the second of two: it aims, and does not pinch against a finger that is not there
{
  [px, py] = await screenOfPanel();
  s0 = await state();
  await page.evaluate(([x, y]) => document.querySelector('#stage').dispatchEvent(new PointerEvent('pointerdown', { pointerId: 77, pointerType: 'touch', isPrimary: false, clientX: x + 90, clientY: y - 60, bubbles: true })), [px, py]);
  const ghost = await state();
  await touch('touchStart', [[px - 30, py]]);
  for (let i = 1; i <= 5; i++) { await touch('touchMove', [[px - 30 + i * 12, py]]); await frames(1); }
  const want = await turnOfPx(60);
  await page.waitForTimeout(300);
  await touch('touchEnd', []);
  await frames(4);
  s1 = await state();
  ok(ghost.fingers === 1 && s1.lost === s0.lost + 1 && s1.fingers === 0, `a touch that never lifted was held (${ghost.fingers} finger), and let go at the next first touch (${s1.lost - s0.lost} lost, ${s1.fingers} held now)`);
  ok(Math.abs(s1.angle - s0.angle - want) < 0.02 && Math.abs(s1.O[2] - s0.O[2]) < 0.01 * -s0.O[2], `so one finger still aims it (${(s1.angle - s0.angle).toFixed(2)} rad of ${want.toFixed(2)}) and nothing pinches (depth ${(-s0.O[2]).toFixed(2)} → ${(-s1.O[2]).toFixed(2)} m)`);
  // and the touch events' own count: two held here, none on the page
  await page.evaluate(([x, y]) => {
    const el = document.querySelector('#stage');
    for (const id of [78, 79]) el.dispatchEvent(new PointerEvent('pointerdown', { pointerId: id, pointerType: 'touch', isPrimary: false, clientX: x + (id - 78) * 80, clientY: y, bubbles: true }));
    const e = new Event('touchend'); Object.defineProperty(e, 'touches', { value: [] });
    window.dispatchEvent(e);
  }, [px, py]);
  // (counted a moment after the event, TOUCH_TUNE.settleMs, on a timer: wait for the count itself, not a time. A
  // fixed 400 ms failed here once, with this check and the pencil's running at once on software GL: the fingers
  // were let go, the log said so, after the state had been read)
  await page.waitForFunction((n) => window.__costuma.portalHands.lost >= n, s1.lost + 2, { timeout: 30000, polling: 50 }).catch(() => {});
  const s2 = await state();
  ok(s2.fingers === 0 && s2.lost === s1.lost + 2 && !s2.inHand && !s2.holding, `two held with no touch left on the page are let go by the touch events' count (${s2.lost - s1.lost} lost, ${s2.fingers} held)`);
}

// turned off a face again and left alone: it goes out of the hands, to its nearest face, and roams
await page.evaluate((v) => { window.__costuma.PORTAL_TUNE.idle = v; }, idle);
{
  [px, py] = await screenOfPanel();
  await touch('touchStart', [[px - 30, py]]);
  for (let i = 1; i <= 4; i++) { await touch('touchMove', [[px - 30 + i * 12, py]]); await frames(1); }
  await page.waitForTimeout(300);
  await touch('touchEnd', []);
  await frames(2);
  const a = await state();
  ok(a.handled && Math.abs(Math.sin(a.yaw)) > 0.1, `aimed off the camera (${a.yaw.toFixed(2)} rad round, tipped ${a.pitch.toFixed(2)}), it waits in the hands`);
}
await page.waitForTimeout(Number(process.env.IDLE ?? idle + 2) * 1000);
await frames(3);
await page.waitForFunction(() => { const p = window.__costuma.portal; return !p.turn.busy && Math.abs(p.yaw) < 1e-4 && Math.abs(p.pitch) < 1e-4; }, null, { timeout: 240000, polling: 200 }).catch(() => {});
s1 = await state();
ok(!s1.held && !s1.handled, 'left alone past the idle time, it is out of the hands (it roams and turns by itself again)');
ok(Math.abs(s1.yaw) < 1e-3 && Math.abs(s1.pitch) < 1e-3 && Math.abs(Math.sin(s1.theta)) < 1e-6, `and it has turned back to the camera, upright, on a face (facing ${s1.yaw.toFixed(4)} round, tipped ${s1.pitch.toFixed(4)}; ${(s1.theta / Math.PI).toFixed(3)} half turns)`);
console.log(fails ? `${fails} failed` : 'all ok');
await browser.close();
await server.close();
process.exit(fails ? 1 : 0);
