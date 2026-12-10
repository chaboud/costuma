// The Take On Me portal by hand (ui/portal-touch.ts; founder, 2026-12-10: "touch (including multi finger) to move the
// frame, to 'zoom' (move in and out), and tap to flip. If idle long enough it can [roam]"): headless Chromium as a
// phone with touch, the synthetic dancers, party mode on the portal; touches sent through the debugger (real touch
// points, so the page sees touch pointers). Checks that
//  - a tap turns it half round, and does not change the party's effect;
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
const state = () => page.evaluate(() => { const p = window.__costuma.portal, P = p.panel; return { O: P.O.toArray(), angle: p.angle, held: p.held_, effect: window.__costuma.settings.effect, twist: p.twisted, cause: p.cause }; });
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
