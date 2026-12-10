// The Take On Me portal by hand (ui/portal-touch.ts; founder, 2026-12-10: "touch (including multi finger) to move the
// frame, to 'zoom' (move in and out), and tap to flip. If idle long enough it can [roam]"): headless Chromium as a
// phone with touch, the synthetic dancers, party mode on the portal; touches sent through the debugger (real touch
// points, so the page sees touch pointers). Checks that
//  - a tap turns it half round, and does not change the party's effect;
//  - a still press beside it spins it on and on (past a whole turn) the way that side was pushed, and let go it coasts
//    onto a face; a still press on it does not spin it ("swooping continuous rotation.... Static hold off frame could
//    do that (sort of a logical extension of tap flip)");
//  - one finger dragged right moves it right, and it stays where it was put;
//  - two fingers spread bring it nearer, and twisting turns it;
//  - left alone past the idle time it roams again (out of the hands, turning by itself).
// Exit 1 on a failure.   npm run build && node scripts/portal-touch-check.mjs     (IDLE=s to wait, default 12)
import { createRequire } from 'node:module';
import { serveBuild } from './serve.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const server = await serveBuild();
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
const page = await ctx.newPage();
page.on('pageerror', (e) => console.log('pageerror', e.message));
let fails = 0;
const ok = (c, what) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${what}`); if (!c) fails++; };
await page.goto(`${server.url}index.html?test=1&synth=2&c=skeleton`);
await page.waitForFunction(() => window.__costuma?.started && window.__costuma.frame > 8, null, { timeout: 240000 });
await page.evaluate(() => { const c = window.__costuma; c.setScene('party'); c.chooseEffect('portal'); });
await page.waitForFunction(() => window.__costuma.portal.level > 0.9, null, { timeout: 240000, polling: 500 });
const cdp = await ctx.newCDPSession(page);
const touch = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
const frames = async (n) => { const f0 = await page.evaluate(() => window.__costuma.frame); await page.waitForFunction((f) => window.__costuma.frame > f, f0 + n - 1, { timeout: 120000, polling: 100 }); };
const state = () => page.evaluate(() => { const p = window.__costuma.portal, P = p.panel; return { O: P.O.toArray(), angle: p.angle, held: p.held_, effect: window.__costuma.settings.effect, twist: p.twisted, cause: p.cause, theta: p.turn.theta, omega: p.turn.omega, holding: p.turn.holding, busy: p.turn.busy }; });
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
  // a still press on it: no spin (it waits to be dragged)
  [px, py] = await screenOfPanel();
  await touch('touchStart', [[px, py]]);
  await page.waitForTimeout(900);
  await frames(1);
  const h2 = await state();
  await touch('touchEnd', []);
  ok(!h2.holding, `a still press on it does not spin it (${h2.holding ? 'spinning' : 'still'})`);
  await frames(1);
}

// one finger dragged right: it moves right (the synthetic picture is not mirrored), and stays
[px, py] = await screenOfPanel();
s0 = await state();
await touch('touchStart', [[px, py]]);
for (let i = 1; i <= 6; i++) { await touch('touchMove', [[px + i * 20, py + i * 5]]); await frames(1); }
await touch('touchEnd', []);
await frames(4);
s1 = await state();
const [qx] = await screenOfPanel();
ok(s1.O[0] > s0.O[0] + 0.1 && qx > px + 80, `dragged right 120 px: it moved ${(s1.O[0] - s0.O[0]).toFixed(2)} m, ${(qx - px).toFixed(0)} px on screen`);
ok(s1.held, 'and it is in the hands (it stays where it was put)');

// two fingers spread: nearer; turned: it turns
[px, py] = await screenOfPanel();
s0 = await state();
await touch('touchStart', [[px - 40, py], [px + 40, py]]);
for (let i = 1; i <= 6; i++) { const d = 40 + i * 12, a = i * 0.06; await touch('touchMove', [[px - d * Math.cos(a), py - d * Math.sin(a)], [px + d * Math.cos(a), py + d * Math.sin(a)]]); await frames(1); }
await touch('touchEnd', []);
await frames(4);
s1 = await state();
ok(-s1.O[2] < -s0.O[2] * 0.8, `fingers spread from 80 to 224 px: nearer (${(-s0.O[2]).toFixed(2)} → ${(-s1.O[2]).toFixed(2)} m)`);
ok(Math.abs(s1.twist - s0.twist) > 0.2, `and twisted 0.36 rad: it turned (${s0.twist.toFixed(2)} → ${s1.twist.toFixed(2)})`);

// left alone: it roams again
await page.waitForTimeout(Number(process.env.IDLE ?? 12) * 1000);
await frames(3);
s1 = await state();
ok(!s1.held, 'left alone past the idle time, it is out of the hands (it roams and turns by itself again)');
console.log(fails ? `${fails} failed` : 'all ok');
await browser.close();
await server.close();
process.exit(fails ? 1 : 0);
