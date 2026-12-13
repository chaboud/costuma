// The Take On Me pencil (render/pencil.ts), in headless Chromium on the synthetic dancers, the whole picture drawn
// (?pencil=all), a phone's size. Checks, against what the video's own stills measured (render/pencil.ts's header):
//  - the paper is lavender and not white, the darkest marks not black (about half the paper's luma);
//  - the marks cover a share of the page in the stills' range (marks: how far a pixel is from the paper toward the
//    darkest, over 0.2 and over 0.4);
//  - a drawing is held: at a slow rate (?pencilfps=0.1, a drawing every ten seconds) frames drawn while one drawing
//    stands are the same picture, the next drawing is another, and no more drawings are made than the time allows;
//  - the shade follows the work: drawn with its shade alone (PENCIL_TUNE.debug 4), the strokes' directions are
//    read off the picture (each mark runs across its gradient). With following off most of the strokes' weight is
//    within 20° of the hand's own lean; with it on, far less. The hand is given a lean of 15° for this: its own 62°
//    is 28° from an upright leg, and strokes along a leg (strayed a little, the leg not quite upright) read as
//    within 20° of both — the first run of this check said 56 % and 44 % and could not tell the two apart.
//  - the fine marks (an eye, a mouth: what is small and dark against what lies round it) are drawn inside people's
//    cut-outs and nowhere else: drawn as data (PENCIL_TUNE.debug 6: the marks red, who is a person green), a share
//    of the people's pixels is marked, almost none of the room's, and with the marks' ink at 0 none at all (the
//    same picture then holds no marks: what was counted was the marks).
// A simpler measure than the one the stills were read with (no local paper estimate: ours is even), so the bounds are
// wide; this machine's GL is software, and what a phone's frame costs is not measured here.
// Exit 1 on a failure.   npm run build && node scripts/pencil-check.mjs [out.png [shade.png [marks.png]]]
import { createRequire } from 'node:module';
import { serveBuild } from './serve.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const server = await serveBuild();
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
// (costumes on and no clones: figures with dark and light in them, something for the shade to be drawn of)
await ctx.addInitScript(() => localStorage.setItem('costuma26.settings', JSON.stringify({ model: 'full', mode: 'one', people: 1, scene: 'party', effect: 'portal', partyCostumes: 'on', pyramid: false, hands: false, faces: false, v: 7 })));
const page = await ctx.newPage();
page.on('pageerror', (e) => console.log('pageerror', e.message));
page.on('console', (m) => { if (m.type() === 'error' || /shader|GLSL/i.test(m.text())) console.log('console', m.text().slice(0, 400)); });
let fails = 0;
const ok = (c, what) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${what}`); if (!c) fails++; };
const FPS = 0.1;
await page.goto(`${server.url}index.html?test=1&synth=2&c=skeleton&pencil=all&pencilfps=${FPS}`);
await page.waitForFunction(() => window.__costuma?.started && window.__costuma.frame > 8, null, { timeout: 240000 });
await page.evaluate(() => { const c = window.__costuma; c.setScene('party'); c.chooseEffect('portal'); });
await page.waitForFunction(() => window.__costuma.portal.level > 0.97 && window.__costuma.portal.pencil.drawings > 0, null, { timeout: 240000, polling: 500 });
const count = () => page.evaluate(() => ({ n: window.__costuma.portal.pencil.drawings, frame: window.__costuma.frame, t: performance.now() / 1000, size: window.__costuma.portal.pencil.size }));
// a frame's own pixels, taken in the page in the frame that drew them (an animation-frame callback asked for between
// frames runs after the app's, while the buffer still holds the frame), with the drawing that frame showed
await page.evaluate(() => {
  window.__grabs = [];
  window.__grab = () => new Promise((done) => requestAnimationFrame(() => {
    const gl = document.querySelector('canvas'), c = window.__costuma;
    const cv = document.createElement('canvas'); cv.width = gl.width; cv.height = gl.height;
    const g = cv.getContext('2d'); g.drawImage(gl, 0, 0);
    window.__grabs.push({ data: g.getImageData(0, 0, cv.width, cv.height), cv });
    done({ i: window.__grabs.length - 1, n: c.portal.pencil.drawings, frame: c.frame });
  }));
});
const shot = () => page.evaluate(() => window.__grab());
// one grab's measures, and the share of pixels that differ from another's
const measure = (a, b) => page.evaluate(([a, b]) => {
  const A = window.__grabs[a].data, n = A.width * A.height, Y = new Float32Array(n), hist = new Uint32Array(256);
  for (let i = 0; i < n; i++) { const y = 0.299 * A.data[4 * i] + 0.587 * A.data[4 * i + 1] + 0.114 * A.data[4 * i + 2]; Y[i] = y; hist[Math.round(y)]++; }
  // the paper: the commonest luma; the darkest: the half per cent darkest pixels' mean
  let mode = 0; for (let v = 1; v < 256; v++) if (hist[v] > hist[mode]) mode = v;
  const paper = [0, 0, 0]; let np = 0;
  for (let i = 0; i < n; i++) if (Math.abs(Y[i] - mode) < 5) { np++; for (let k = 0; k < 3; k++) paper[k] += A.data[4 * i + k]; }
  for (let k = 0; k < 3; k++) paper[k] /= np;
  let acc = 0, cut = 0; while (acc < n * 0.005) acc += hist[cut++];
  let dark = 0, nd = 0; for (let i = 0; i < n; i++) if (Y[i] < cut) { dark += Y[i]; nd++; }
  dark /= Math.max(1, nd);
  const py = 0.299 * paper[0] + 0.587 * paper[1] + 0.114 * paper[2];
  let over2 = 0, over4 = 0;
  for (let i = 0; i < n; i++) { const m = (py - Y[i]) / Math.max(1, py - dark); if (m > 0.2) over2++; if (m > 0.4) over4++; }
  let differ = -1;
  if (b !== null) {
    const B = window.__grabs[b].data; differ = 0;
    for (let i = 0; i < n; i++) if (Math.abs(A.data[4 * i] - B.data[4 * i]) + Math.abs(A.data[4 * i + 1] - B.data[4 * i + 1]) + Math.abs(A.data[4 * i + 2] - B.data[4 * i + 2]) > 24) differ++;
    differ /= n;
  }
  return { w: A.width, h: A.height, paper: paper.map((v) => Math.round(v)), paperY: py / 255, darkest: dark / py, over2: over2 / n, over4: over4 / n, differ };
}, [a, b ?? null]);

// (the drawing that stood while the party came up may be of an empty room: start from the next)
await page.waitForFunction((n) => window.__costuma.portal.pencil.drawings > n, (await count()).n, { timeout: 240000, polling: 200 });
const c0 = await count();
const first = await shot();
// frames go by while this drawing stands: a second shot of it, then the next drawing's
let held = null, next = null;
for (let i = 0; i < 400 && !next; i++) {
  const s = await shot();
  if (s.n === first.n) { if (s.frame > first.frame + 1 && !held) held = s; } else next = s;
}
const c1 = await count();
const m = await measure(first.i);
console.log(`     picture ${m.w}×${m.h}, the drawing ${c0.size ? JSON.stringify(c0.size) : '?'}; paper rgb ${m.paper.join(', ')}`);
ok(m.paper[2] > m.paper[0] + 15 && m.paperY > 0.7 && m.paperY < 0.92, `the paper is lavender, not white (luma ${m.paperY.toFixed(2)}; the stills' 0.55–0.63 on a duller print)`);
ok(m.darkest > 0.25 && m.darkest < 0.62, `the darkest marks are ${m.darkest.toFixed(2)} of the paper (the stills: 0.47), never black`);
ok(m.over2 > 0.02 && m.over2 < 0.3, `marks over 0.2 cover ${(100 * m.over2).toFixed(1)} % of the page (the stills: 8.7 % a drawn frame, 25.8 % a busy one)`);
ok(m.over4 > 0.008 && m.over4 < 0.2, `marks over 0.4 cover ${(100 * m.over4).toFixed(1)} % (the stills: 4.3 %, 16.2 %)`);
ok(!!held, `frames were drawn while one drawing stood (${held ? held.frame - first.frame : 0} frames on, drawing ${first.n})`);
if (held) {
  const d = await measure(first.i, held.i);
  ok(d.differ < 0.004, `and the picture was the same: a drawing is held (${(100 * d.differ).toFixed(2)} % of pixels changed)`);
}
ok(!!next, `then the next drawing came (${next ? next.n : first.n})`);
if (next) {
  const d = await measure(first.i, next.i);
  ok(d.differ > 0.01, `and it is another picture: its lines redrawn, its strokes elsewhere (${(100 * d.differ).toFixed(1)} % of pixels changed)`);
}
const made = c1.n - c0.n, secs = c1.t - c0.t;
ok(made <= Math.ceil(secs * FPS) + 1 && made >= Math.floor(secs * FPS) - 1, `${made} drawings in ${secs.toFixed(0)} s at ${FPS} a second, over ${c1.frame - c0.frame} frames`);
// the shade's strokes alone, with and without following the work's lines: how much of them keeps the hand's lean
const lean = (follow) => page.evaluate(async (follow) => {
  const c = window.__costuma, T = c.PENCIL_TUNE, was = { debug: T.debug, follow: T.follow, lean: T.lean, fps: c.portal.pencil.fps };
  T.debug = 4; T.lean = (15 * Math.PI) / 180; if (follow !== null) T.follow = follow; c.portal.pencil.fps = 1;
  // (two drawings on: the one being made when the tune changed does not count)
  const n0 = c.portal.pencil.drawings;
  await new Promise((done) => { const tick = () => (c.portal.pencil.drawings >= n0 + 2 ? done() : setTimeout(tick, 100)); tick(); });
  const g = await window.__grab(), A = window.__grabs[g.i].data, w = A.width, h = A.height, Y = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) Y[i] = (0.299 * A.data[4 * i] + 0.587 * A.data[4 * i + 1] + 0.114 * A.data[4 * i + 2]) / 255;
  const at = (T.lean * 180) / Math.PI;
  let all = 0, near = 0;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    const gx = (Y[i - w + 1] + 2 * Y[i + 1] + Y[i + w + 1] - Y[i - w - 1] - 2 * Y[i - 1] - Y[i + w - 1]) / 8;
    const gy = (Y[i + w - 1] + 2 * Y[i + w] + Y[i + w + 1] - Y[i - w - 1] - 2 * Y[i - w] - Y[i - w + 1]) / 8;
    const m = Math.hypot(gx, gy);
    if (m < 0.03) continue;
    // a mark runs across its gradient (the picture's y is down: turned so that a "/" is under 90°)
    const ang = (((Math.atan2(-gy, gx) * 180) / Math.PI + 90) % 180 + 180) % 180;
    const d = Math.abs(((ang - at + 90) % 180 + 180) % 180 - 90);
    all += m; if (d < 20) near += m;
  }
  T.debug = was.debug; T.follow = was.follow; T.lean = was.lean; c.portal.pencil.fps = was.fps;
  return { share: near / Math.max(1e-6, all), weight: all, at, i: g.i };
}, follow);
const off = await lean(0), on = await lean(null);
ok(off.weight > 50 && off.share > 0.45, `with following off, ${(100 * off.share).toFixed(0)} % of the shade's strokes are within 20° of the hand's lean (set to ${off.at.toFixed(0)}° for this)`);
ok(on.weight > 50 && on.share < 0.75 * off.share, `with it on, ${(100 * on.share).toFixed(0)} %: the strokes have turned to the work's lines`);
// the fine marks, drawn as data: where they are, and who is a person there (one picture: the dancers move)
const marks = (ink) => page.evaluate(async (ink) => {
  const c = window.__costuma, T = c.PENCIL_TUNE, was = { debug: T.debug, fineInk: T.fineInk, fps: c.portal.pencil.fps };
  T.debug = 6; if (ink !== null) T.fineInk = ink; c.portal.pencil.fps = 1;
  const n0 = c.portal.pencil.drawings;
  await new Promise((done) => { const tick = () => (c.portal.pencil.drawings >= n0 + 2 ? done() : setTimeout(tick, 100)); tick(); });
  const g = await window.__grab(), A = window.__grabs[g.i].data, n = A.width * A.height;
  // (the paper's tooth lightens what it shows by up to a seventh: the bounds leave room for that)
  let inside = 0, outside = 0, mIn = 0, mOut = 0;
  for (let i = 0; i < n; i++) {
    const mark = A.data[4 * i] > 128, who = A.data[4 * i + 1];
    if (who > 153) { inside++; if (mark) mIn++; } else if (who < 64) { outside++; if (mark) mOut++; }
  }
  T.debug = was.debug; T.fineInk = was.fineInk; c.portal.pencil.fps = was.fps;
  return { people: inside / n, room: outside / n, in: mIn / Math.max(1, inside), out: mOut / Math.max(1, outside), i: g.i };
}, ink);
const fm = await marks(null), f0 = await marks(0);
ok(fm.people > 0.02 && fm.room > 0.5, `people are cut out of ${(100 * fm.people).toFixed(1)} % of the page, the room is ${(100 * fm.room).toFixed(1)} %`);
ok(fm.in > 0.01 && fm.in < 0.35, `fine marks cover ${(100 * fm.in).toFixed(1)} % of the people`);
ok(fm.out < 0.0005, `and ${(100 * fm.out).toFixed(3)} % of the room: the detail is the people's alone`);
ok(f0.in < 0.0005 && f0.out < 0.0005, `with the marks' ink at 0 the same picture holds none (${(100 * f0.in).toFixed(3)} % of the people)`);
if (process.argv[4]) { const { writeFileSync } = await import('node:fs'); writeFileSync(process.argv[4], Buffer.from((await page.evaluate((i) => window.__grabs[i].cv.toDataURL('image/png'), fm.i)).split(',')[1], 'base64')); }
if (process.argv[3]) { const { writeFileSync } = await import('node:fs'); writeFileSync(process.argv[3], Buffer.from((await page.evaluate((i) => window.__grabs[i].cv.toDataURL('image/png'), on.i)).split(',')[1], 'base64')); }
if (process.argv[2]) { const { writeFileSync } = await import('node:fs'); writeFileSync(process.argv[2], Buffer.from((await page.evaluate((i) => window.__grabs[i].cv.toDataURL('image/png'), (next ?? first).i)).split(',')[1], 'base64')); }
console.log(fails ? `${fails} failed` : 'all ok');
await browser.close();
await server.close();
process.exit(fails ? 1 : 0);
