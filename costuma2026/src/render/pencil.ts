// The drawn world's drawings (the Take On Me portal's other side, render/portal.ts). Founder, 2026-12-10: "Go do a
// deeper analysis of the pencil sketch style to get the more swooping lines and stylized shading variation of the a
// ha music video. Also, it can run at a lower frame rate... the 80s music video wasn't full rate, if memory serves."
//
// What the video's drawn frames are made of, measured on two of its stills at 720 lines (the numbers and how they
// were taken: README, Take On Me):
//  - nine tenths of the page is bare paper, and the paper is cool (a pale lavender), the pencil a dark slate blue;
//  - outlines are few, long and sure, 3–5 px wide where they are strong and thinning out to nothing: a line of
//    varying weight on the dark side of an edge, not a scratchy halo round everything;
//  - shade is kept for the darkest masses: bold parallel strokes leaning like "/" (62° from level), one every 7 px
//    and half as wide as their spacing, or strokes that run along the form (a lapel, hair), with a soft smudge of
//    graphite under them; skin is paper with a smudge in the hollows;
//  - the room behind is drawn fainter than the people, in thin lines and a few short level dashes.
// So each drawing is made the way line-drawing filters make coherent lines, in five small passes on a page about
// the size of the screen in CSS pixels (soft, as graphite is):
//  1. prep: the frame's value (its luma, with warm colours lifted and cool ones lowered: skin against a blue wall or
//     sky is an edge an eye sees and luma alone does not), and the direction and strength of its gradient (as a
//     doubled angle, so that opposite gradients agree when averaged); each drawing traced a little off the last
//     (the rotoscope's shake); and, a quarter the size, the frame's luma as the tone, with its smaller copies as the
//     tone round about and of the whole page;
//  2, 3. the gradient's field blurred (the page's flow: which way an edge runs);
//  4. a difference of Gaussians taken across the flow: dark where a line belongs;
//  5. that gathered along the flow (lines that run on and swoop, their weight following the edge's strength), and
//     the shade laid over it stroke by stroke: every stroke a unit with its own length, lean, bend and pressure,
//     tapering at both ends, laid in patches that share a direction: the way the work's lines run there (the flow
//     taken broad; four patches in five, wherever anything in the patch runs one way), bending with those lines
//     across the patch, else the hand's own lean. A stroke is there or not by the tone at its middle (darker shade is
//     more strokes, pressed harder), and is cut short where it runs out past its shade. The tone is judged by the
//     page's own levels (its mean luma and spread), so a dim, flat picture is shaded like a bright one.
// Founder, later the same day: "We need slightly stronger stroking and image contrast (like someone shaded a
// sketch), and it would be nice if the pencil stroking followed the lines of the work more (valleys of edge
// detection or smoothed gradient probably does it, but play around)": the levels, the pressure, the following.
// Founder, 2026-12-13: "Texture for take on me can't just be depth edges. We need to see faces. Maybe a simple edge
// filter as input to stroke generation?": a sixth pass, the fine marks (what is small and dark against what lies
// right round it: an eye, a mouth), which the gathering of step 5 averages away; and, of a first try that marked the
// room too, "Probably just do body cutout for detail boost": they are drawn inside people's cut-outs only.
// It is drawn PENCIL_TUNE.fps times a second, not every frame: the drawn world moves on held drawings while the
// real one moves at the camera's rate, and the passes cost a fraction of a frame.
import * as THREE from 'three';

export const PENCIL_TUNE = {
  /** drawings a second (no source gives the video's own rate; twelve is film animation "on twos") */
  fps: 12,
  /** the strokes of the shade are laid out anew every so many drawings (the lines shake every drawing) */
  hatchHold: 2,
  /** the drawing's longer side, px (never more than the screen's) */
  long: 1100,
  /** all lengths below are px of a 960 × 720 page (the stills they were measured on), scaled to the drawing */
  /** how far a drawing is traced off the frame */
  shake: 1.3,
  /** how much warm against cool (red less blue) counts beside luma in what lines are found in */
  warm: 0.3,
  /** the flow: the blur of the gradient's direction (sigma) */
  flow: 4.5,
  /** a line: the narrower Gaussian's sigma (its width is about twice that), how far it is gathered along the flow
   *  (a step, nine each way: about 20 px; a mark shorter than that is texture and averages away), and the edge response where it starts and where it is full, as shares of the page's
   *  mean gradient (measured on three pictures: a tenth of a page responds over 0.04–0.06 of it, a twentieth over
   *  0.08–0.15; so a dim or soft picture is drawn with as many lines as a crisp one) */
  sigma: 2.0, run: 2.1, line0: 0.04, line1: 0.1,
  /** the room's lines and shade against a person's */
  room: 0.6,
  /** fine marks (founder, 2026-12-13: "Texture for take on me can't just be depth edges. We need to see faces.
   *  Maybe a simple edge filter as input to stroke generation?"; and of the first try, which marked the room too:
   *  "Probably just do body cutout for detail boost"): what is small and darker than what lies right round it (an
   *  eye, a brow, a nostril, the line of a mouth, a pair of glasses), which a line gathered 20 px along the flow
   *  averages away: at dancing distance a face is 70 px of the page and was left bare. Drawn inside people's
   *  cut-outs only (`fineRoom`: the room's marks against a person's, none); with no cut-out there are none. Two
   *  bands, each the value's difference of two Gaussians taken level and upright and summed (a mark of any direction
   *  answers): the narrower Gaussian's sigma of each. A mark is judged as an eye judges one, by how much darker it
   *  is as a share of the brightness round it (where it starts, where it is full), less what the picture's noise
   *  alone would answer (`fineNoise`, per band, times the gradient of the page's quietest place). Measured offline on two
   *  photographs in three framings at a phone's page, clean and made dim (README, Take On Me): the darkest 3 % of a
   *  face answers 0.13–0.16 (0.05–0.10 dim), a fleece coat 0.07, noise alone 0.015–0.024; the thresholds are lower
   *  than those numbers ask, by eye, because the app's own picture answered weaker (why: not found).
   *  `fineInk`: how dark a full mark is */
  fine: 1.1, fineMid: 2.4, fine0: 0.02, fine1: 0.06, fineNoise: [0.1, 0.08] as [number, number], fineRoom: 0, fineInk: 0.95,
  /** shade: how much darker than its surroundings a tone is before a smudge starts, before strokes start, and where
   *  they are full; how much of the surroundings is the page's mean (the rest: the tone round about) */
  smudge0: 0.14, hatch0: 0.3, hatch1: 0.6, cross0: 1.25, page: 0.5,
  /** the hand's strokes: lean (radians from level, "/"), spacing, length, width; a patch's size and how far its
   *  lean strays; how far a stroke bends over its length (the wrist's arc) */
  lean: 1.08, gap: 7.5, len: 72, wide: 5.0, patch: 130, stray: 0.24, bend: 20,
  /** the shade goes the way the work's lines go (founder, 2026-12-10: "it would be nice if the pencil stroking
   *  followed the lines of the work more (valleys of edge detection or smoothed gradient probably does it)"): the
   *  share of a layer's patches that take the way the lines near them run, where they run one way, in place of the
   *  hand's lean; and how far (radians) a patch's strokes may turn with those lines from one end of it to the other */
  follow: 0.8, sway: 0.8,
  /** how dark a full stroke is, and the smudge under the strokes at its darkest (shares of the way to the lead) */
  ink: 0.92, wash: 0.3,
  /** the page's levels, for the tone the shade is judged by (founder, 2026-12-10: "slightly stronger stroking and
   *  image contrast (like someone shaded a sketch)"): what stands for paper is lighter than the page's mean luma by
   *  this many of its spreads (its standard deviation), and the darkest shade is this many spreads below paper (no
   *  fewer than `flat` of luma: a picture with no contrast is not shaded as if it had). Measured on a frame of the
   *  video's live action: mean 0.34, a face 0.37, dark hair 0.23, the room behind 0.20–0.25: judged against the mean
   *  alone, as it was, nothing there was dark enough to shade */
  light: 0.4, span: 1.6, flat: 0.1,
  /** how much of a stroke that runs out past its shade is cut off there (0: drawn whole, as far as it goes; 1: cut
   *  where the tone under it has gone): long strokes across a thin limb left it bristling */
  trim: 0.85,
  /** how broad a look (a mip of the tone, itself a quarter size) decides a cross-hatch stroke: a mass, not a limb */
  mass: 2.6,
  /** review: 1 draws the tone the shade is judged by (white: none; black: 1 and over), 2 the way the work's lines
   *  run (the hue) and how sure (the brightness), 3 who is a person, 4 the drawing with its shade alone (no lines),
   *  5 its fine marks alone, 6 the fine marks (red) and who is a person (green), for the check */
  debug: 0,
  /** paper and lead */
  paper: [0.8, 0.825, 0.945] as [number, number, number], lead: [0.21, 0.24, 0.36] as [number, number, number],
};

/** which drawing shows at time t (seconds): a drawing is held until the next is due */
export const drawingAt = (t: number, fps: number): number => Math.floor(t * fps + 1e-6);

const VERT = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const COMMON = /* glsl */ `
  precision highp float;
  varying vec2 vUv;
  float hash(vec2 p) { p = fract(p * vec2(443.897, 441.423)); p += dot(p, p.yx + 19.19); return fract((p.x + p.y) * p.x); }
  float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y); }`;

// 1. the value lines are found in (b), its gradient as a doubled angle weighted by its strength (rg), its strength (a)
const PREP = COMMON + /* glsl */ `
  uniform sampler2D uFrame;
  uniform vec2 uPx;
  uniform float uS, uSeed, uShake, uWarm;
  // luma, and warm against cool (red less blue): an edge between two colours of one brightness is still an edge
  float lum(vec2 uv) { vec3 c = texture2D(uFrame, uv).rgb; return clamp(0.8 * dot(c, vec3(0.299, 0.587, 0.114)) + uWarm * (c.r - c.b) + 0.1, 0.0, 1.0); }
  void main() {
    vec2 rp = vUv / uPx / uS;
    vec2 q = vUv + (vec2(noise(rp / 37.0 + uSeed * 3.7), noise(rp / 41.0 + uSeed * 5.3 + 11.0)) - 0.5) * 2.0 * uShake * uS * uPx;
    vec2 o = uPx;
    float tl = lum(q + vec2(-o.x, o.y)), tc = lum(q + vec2(0.0, o.y)), tr = lum(q + o);
    float ml = lum(q - vec2(o.x, 0.0)), mc = lum(q), mr = lum(q + vec2(o.x, 0.0));
    float bl = lum(q - o), bc = lum(q - vec2(0.0, o.y)), br = lum(q + vec2(o.x, -o.y));
    vec2 g = vec2((tr + 2.0 * mr + br) - (tl + 2.0 * ml + bl), (tl + 2.0 * tc + tr) - (bl + 2.0 * bc + br));
    float g2 = dot(g, g);
    float m = clamp(sqrt(g2) * 1.2, 0.0, 1.0);
    vec2 dd = g2 > 1e-8 ? vec2(g.x * g.x - g.y * g.y, 2.0 * g.x * g.y) / g2 : vec2(0.0);
    float Y = (4.0 * mc + 2.0 * (tc + bc + ml + mr) + tl + tr + bl + br) / 16.0;
    gl_FragColor = vec4(0.5 + 0.5 * m * dd, Y, m);
  }`;

// the tone: the frame's luma, a quarter the drawing's size (sixteen taps a pixel: the mean of what it covers)
const TONE = COMMON + /* glsl */ `
  uniform sampler2D uFrame;
  uniform vec2 uPx;
  void main() {
    float y = 0.0, y2 = 0.0;
    for (int j = 0; j < 4; j++) for (int i = 0; i < 4; i++) {
      float l = dot(texture2D(uFrame, vUv + (vec2(float(i), float(j)) - 1.5) * uPx).rgb, vec3(0.299, 0.587, 0.114));
      y += l; y2 += l * l;
    }
    // (the mean, and the mean square: its mips then hold the page's spread)
    gl_FragColor = vec4(y / 16.0, y2 / 16.0, 0.0, 1.0);
  }`;

// 2, 3. a Gaussian along one axis (sigma: two steps)
const BLUR = COMMON + /* glsl */ `
  uniform sampler2D uTex;
  uniform vec2 uDir;
  void main() {
    vec4 a = vec4(0.0); float w = 0.0;
    for (int i = -4; i <= 4; i++) { float x = float(i), k = exp(-0.125 * x * x); a += texture2D(uTex, vUv + uDir * x) * k; w += k; }
    gl_FragColor = a / w;
  }`;

// 4. the difference of two Gaussians of the luma, taken across the flow (along the gradient): r, the line's own
// width; a, the same two and a half times as broad (soft, broad edges: a jaw against a neck, a shoulder); with them
// the flow (gb)
const DOG = COMMON + /* glsl */ `
  uniform sampler2D uPrep, uFlow;
  uniform vec2 uPx;
  uniform float uSe;
  void main() {
    vec4 T = texture2D(uFlow, vUv);
    vec2 v2 = T.rg * 2.0 - 1.0;
    float l2 = length(v2);
    float ang = l2 > 1e-4 ? 0.5 * atan(v2.y, v2.x) : 0.0;
    vec2 n = vec2(cos(ang), sin(ang));
    float se = uSe, sr = 1.6 * se, st = sr * 0.5;
    float a = 0.0, b = 0.0, wa = 0.0, wb = 0.0;
    for (int i = -4; i <= 4; i++) {
      float x = float(i) * st;
      float Y = texture2D(uPrep, vUv + n * x * uPx).b;
      float we = exp(-0.5 * x * x / (se * se)), wr = exp(-0.5 * x * x / (sr * sr));
      a += Y * we; wa += we; b += Y * wr; wb += wr;
    }
    float D = a / wa - b / wb;
    se *= 2.5; sr = 1.6 * se; st = sr * 0.5;
    a = 0.0; b = 0.0; wa = 0.0; wb = 0.0;
    for (int i = -4; i <= 4; i++) {
      float x = float(i) * st;
      float Y = texture2D(uPrep, vUv + n * x * uPx).b;
      float we = exp(-0.5 * x * x / (se * se)), wr = exp(-0.5 * x * x / (sr * sr));
      a += Y * we; wa += we; b += Y * wr; wb += wr;
    }
    float D2 = a / wa - b / wb;
    gl_FragColor = vec4(clamp(0.5 + D * 16.0, 0.0, 1.0), T.r, T.g, clamp(0.5 + D2 * 16.0, 0.0, 1.0));
  }`;

// the fine marks' two bands (rg): the value's difference of Gaussians taken level and upright, summed (a second
// derivative each way: their sum answers a mark of any direction)
const FINE = COMMON + /* glsl */ `
  uniform sampler2D uPrep;
  uniform vec2 uPx, uSf;
  float dog(vec2 dir, float se) {
    float sr = 1.6 * se, st = sr * 0.5;
    float a = 0.0, b = 0.0, wa = 0.0, wb = 0.0;
    for (int i = -4; i <= 4; i++) {
      float x = float(i) * st;
      float Y = texture2D(uPrep, vUv + dir * x * uPx).b;
      float we = exp(-0.5 * x * x / (se * se)), wr = exp(-0.5 * x * x / (sr * sr));
      a += Y * we; wa += we; b += Y * wr; wb += wr;
    }
    return a / wa - b / wb;
  }
  void main() {
    float f = dog(vec2(1.0, 0.0), uSf.x) + dog(vec2(0.0, 1.0), uSf.x);
    float g = dog(vec2(1.0, 0.0), uSf.y) + dog(vec2(0.0, 1.0), uSf.y);
    gl_FragColor = vec4(clamp(0.5 + f * 6.0, 0.0, 1.0), clamp(0.5 + g * 6.0, 0.0, 1.0), 0.0, 1.0);
  }`;

// the picture's noise: the gradient of the page's quietest place (its least mean over a block some 30 px across),
// with a little of the page's mean (the quietest place is the least of its noise)
const STAT = COMMON + /* glsl */ `
  uniform sampler2D uFlow;
  void main() {
    float lo = 1.0;
    for (int j = 0; j < 10; j++) for (int i = 0; i < 10; i++) lo = min(lo, textureLod(uFlow, (vec2(float(i), float(j)) + 0.5) / 10.0, 5.0).a);
    gl_FragColor = vec4(mix(lo, textureLod(uFlow, vec2(0.5), 16.0).a, 0.15), 0.0, 0.0, 1.0);
  }`;

// 5. the drawing: lines gathered along the flow, the shade's strokes and smudge, on paper
const DRAW = COMMON + /* glsl */ `
  uniform sampler2D uDog, uFlow, uTone, uMask, uFine, uStat;
  uniform vec4 uOn, uCrop;
  uniform float uMirror, uS, uSeed, uSeedH;
  uniform vec2 uPx;
  uniform vec4 uLine;   // run, line0, line1, room
  uniform vec4 uShade;  // smudge0, hatch0, hatch1, cross0
  uniform vec4 uHand;   // lean, gap, len, wide
  uniform vec4 uPatch;  // patch, stray, bend, page
  uniform vec4 uFollow; // follow, sway, ink, wash
  uniform vec3 uLight;  // light, span, flat
  uniform float uDebug, uTrim, uMass, uFineInk;
  uniform vec4 uFineT;  // fine0, fine1, the room's share
  uniform vec2 uFineN;  // the noise's answer in each band
  // the page's levels (main sets them): what stands for paper, and from there to the darkest shade
  float gRef, gSpan;
  uniform vec3 uPaper, uLead;
  vec2 uvOf(vec2 rp) { return rp * uS * uPx; }
  // how much of a person is here (the party's cut-outs, on the camera's picture)
  float personAt(vec2 uv) {
    float sx = uMirror > 0.5 ? 1.0 - uv.x : uv.x;
    vec2 vv = vec2(uCrop.x + sx * uCrop.z, uCrop.y + uv.y * uCrop.w);
    vec4 m = smoothstep(0.3, 0.7, texture2D(uMask, vec2(vv.x, 1.0 - vv.y))) * uOn;
    return max(max(m.r, m.g), max(m.b, m.a));
  }
  // which way an edge runs here (the flow), from the doubled angle of the gradient
  vec2 along(vec2 v2) { float a = 0.5 * atan(v2.y, v2.x) + 1.5708; return vec2(cos(a), sin(a)); }
  // the line's response (its own width, and broad), gathered along the flow both ways: a line runs on round a
  // curve, and noise does not
  vec2 lineAt(vec2 uv) {
    vec4 c = texture2D(uDog, uv);
    vec2 acc = c.ra; float w = 1.0;
    vec2 t0 = along(c.gb * 2.0 - 1.0);
    for (int s = 0; s < 2; s++) {
      vec2 q = uv, t = s == 0 ? t0 : -t0;
      for (int i = 1; i <= 9; i++) {
        q += t * uLine.x * uS * uPx;
        vec4 d = texture2D(uDog, q);
        vec2 t1 = along(d.gb * 2.0 - 1.0);
        t = dot(t1, t) < 0.0 ? -t1 : t1;
        float k = exp(-float(i * i) / 40.0);
        acc += d.ra * k; w += k;
      }
    }
    return (acc / w - 0.5) / 16.0;
  }
  // how much darker than its surroundings the page is here (0: no darker; 1: as dark as it gets): the tone a hand
  // would shade. The surroundings: the tone round about, and the whole page's.
  float toneAt(vec2 uv, float lod) {
    float Yb = textureLod(uTone, uv, lod).r;
    float Yl = textureLod(uTone, uv, 3.6).r;
    float around = mix(Yl, gRef, uPatch.w);
    return (around - Yb) / gSpan;
  }
  // the way the work's lines run about a point (radians from level) and how sure that is (0: no lines near, or
  // lines every way; 1: one way): the flow taken broad, which is the mean of the gradients round about by their
  // strength. The lines near first; where there are none, those further off (so the middle of a sleeve goes the
  // way its edges go)
  vec2 wayAt(vec2 uv) {
    vec4 F = textureLod(uFlow, uv, 3.0);
    vec2 fv = F.rg * 2.0 - 1.0;
    float l = length(fv);
    if (l < 0.04) { F = textureLod(uFlow, uv, 5.0); fv = F.rg * 2.0 - 1.0; l = length(fv); }
    if (l < 0.04) { F = textureLod(uFlow, uv, 6.5); fv = F.rg * 2.0 - 1.0; l = length(fv); }
    float sure = smoothstep(0.015, 0.05, l) * smoothstep(0.25, 0.6, l / max(F.a, 1e-3));
    return vec2(0.5 * atan(fv.y, fv.x) + 1.5708, sure);
  }
  /**
   * One layer of strokes. The page is laid out in patches (their edges irregular) that each share a direction: the
   * hand's lean, strayed a little, or (follow: that share of the patches, where the work's lines near the patch's
   * middle run one way) the way those lines run, turned by the turn asked (0: along them; a cross-hatch is turned). A
   * patch that goes the work's way also bends with it: its strokes turn as the lines beside them turn. A patch is
   * rows of strokes; each stroke is a unit: its own length, place in its row, lean, pressure, and a taper at both
   * ends; the whole patch bent into an arc (the wrist swings). A stroke is there by the tone at its own middle
   * (lo..hi), so it is drawn whole, overshooting the shade's edge, or not at all; the darker that tone, the harder
   * it is pressed.
   */
  float strokes(vec2 rp, float seed, float lean, float gap, float len, float wide, float follow, float turn, float lo, float hi, float weight, float under, float mass) {
    float P = uPatch.x;
    vec2 cell = floor((rp + (vec2(noise(rp / 61.0 + seed), noise(rp / 53.0 + seed + 5.0)) - 0.5) * P * 0.6) / P);
    vec2 pc = (cell + 0.5) * P;
    float h1 = hash(cell + seed), h2 = hash(cell + seed * 1.7 + 3.0), h3 = hash(cell + seed * 2.3 + 9.0);
    // the shade varies patch by patch: a hand leaves some bare, lays some closer and heavier, and now and then
    // leans the other way
    float h7 = hash(cell + seed * 3.1 + 17.0);
    float bare = smoothstep(0.12, 0.22, h7);
    gap *= 0.85 + 0.55 * hash(cell + seed * 4.3 + 23.0);
    float ang = (h7 > 0.92 ? 3.14159 - lean : lean) + (h1 - 0.5) * uPatch.y;
    // the way the work's lines run in this patch: at its middle, or (none sure there: a thin limb off to one side
    // of a patch as broad as a body) the surest of four places about it
    vec2 way = wayAt(uvOf(pc));
    for (int q = 0; q < 4; q++) {
      if (way.y > 0.8) break;
      vec2 w2 = wayAt(uvOf(pc + vec2(q < 2 ? -0.27 : 0.27, q == 0 || q == 2 ? -0.27 : 0.27) * P));
      if (w2.y > way.y) way = w2;
    }
    // a layer that only ever goes along the form (follow past 1) is not laid where there is no form to go along
    float formed = follow > 1.5 ? smoothstep(0.35, 0.65, way.y) : 1.0;
    if (h3 < follow && way.y > 0.5) {
      ang = way.x + turn + (h1 - 0.5) * uPatch.y * 0.5;
      // within the patch, by the lines here: half the turn of their way from the patch's middle (a curve whose
      // direction has turned by an angle has left its tangent by half of it); a direction is the same half round
      vec2 here = wayAt(uvOf(rp));
      float d = here.x + turn - ang;
      d -= 3.14159 * floor(d / 3.14159 + 0.5);
      ang += here.y * clamp(d, -uFollow.y, uFollow.y) * 0.5;
    }
    float c = cos(ang), s = sin(ang);
    vec2 o = rp - pc;
    vec2 r = vec2(c * o.x + s * o.y, -s * o.x + c * o.y);
    float curve = (h2 - 0.5) * 2.0 * uPatch.z / (P * P * 0.25);
    r.y += curve * r.x * r.x + h1 * gap;
    float row = floor(r.y / gap);
    float hr = hash(vec2(row, seed) + cell * 7.3);
    float L = len * (0.7 + 0.6 * hr), shift = hr * L * 3.1;
    float k = floor((r.x + shift) / L);
    vec2 id = vec2(k, row) + cell * 13.7 + seed;
    float h4 = hash(id), h5 = hash(id + 11.3), h6 = hash(id + 23.9);
    float mx = (k + 0.5) * L - shift, my = (row + 0.5) * gap;
    float hl = L * (0.3 + 0.34 * h4);
    float u = r.x - mx;
    float v = r.y - my - (h5 - 0.5) * gap * 0.55 - u * (h6 - 0.5) * 0.14;
    // the stroke's middle, back on the page (out of the bend and the turn), and the tone there
    float by = my - h1 * gap - curve * mx * mx;
    vec2 mid = pc + vec2(c * mx - s * by, s * mx + c * by);
    float tn = toneAt(uvOf(mid), mass) * weight;
    // each stroke has its own tone to be there by, somewhere from lo to hi: darker shade is more strokes, each one
    // whole (a faint one showed as its middle alone: a scratch)
    float th = mix(lo, hi, h4 * 0.8);
    float there = smoothstep(th - 0.03, th + 0.05, tn);
    float tip = 1.0 - smoothstep(hl * 0.45, hl, abs(u));
    float hard = smoothstep(lo, hi + 0.45, tn);
    float w = wide * (0.7 + 0.5 * h5) * (0.35 + 0.65 * tip) * (0.7 + 0.3 * there) * (0.9 + 0.3 * hard);
    float ink = 1.0 - smoothstep(w * 0.5 - 0.7, w * 0.5 + 0.7, abs(v));
    // where it has run out past its shade (the tone under this point of it gone), it stops, a little further for
    // one stroke than the next
    ink *= mix(1.0, smoothstep(lo * 0.15, lo * 0.6, under * weight + (h5 - 0.5) * 0.08), uTrim);
    return ink * smoothstep(0.0, 0.5, tip) * there * (0.72 + 0.28 * h6) * bare * (0.8 + 0.2 * h2) * (0.82 + 0.3 * hard) * formed;
  }
  void main() {
    vec2 rp = vUv / uPx / uS;
    // the page's levels: its mean luma and its spread (the tone's last mip holds the mean and the mean square)
    vec2 M = textureLod(uTone, vec2(0.5), 16.0).rg;
    float sd = sqrt(max(M.g - M.r * M.r, 0.0));
    gRef = M.r + uLight.x * sd;
    gSpan = max(uLight.z, uLight.y * sd);
    float cut = max(max(uOn.r, uOn.g), max(uOn.b, uOn.a));
    float person = personAt(vUv);
    // a person is drawn in full; the room behind fainter (with no cut-out at all, everything between the two)
    float who = cut > 0.5 ? mix(uLine.w, 1.0, person) : 0.5 + 0.5 * uLine.w;
    // lines: the dark side of an edge, their weight the edge's strength, the pencil's pressure wandering along them.
    // Where the gradients round about do not agree (hair's strands, a pattern, noise) it is texture, not an edge:
    // drawn fainter, so a head of hair is its outline and a few locks, not every strand. A broad, soft edge is a
    // wider, lighter line.
    vec4 Fl = textureLod(uFlow, vUv, 0.0);
    float plain = Fl.a > 2e-3 ? clamp(length(Fl.rg * 2.0 - 1.0) / Fl.a, 0.0, 1.0) : 0.0;
    vec2 e = -lineAt(vUv) * who * mix(0.4, 1.0, smoothstep(0.3, 0.75, plain));
    float press = 0.7 + 0.3 * noise(rp / 23.0 + uSeed * 1.9);
    float gm = max(0.02, textureLod(uFlow, vec2(0.5), 16.0).a);
    float line = max(smoothstep(uLine.y * gm, uLine.z * gm, e.x), 0.7 * smoothstep(uLine.y * gm * 1.5, uLine.z * gm * 2.2, e.y)) * press;
    // shade: a smudge of graphite where it is darker than round about, strokes over it where it is darker still
    float under = toneAt(vUv, 0.6), tone = under * who;
    float smudge = smoothstep(uShade.x, 0.95, tone) * uFollow.w * (0.75 + 0.5 * noise(rp / 11.0 + uSeedH) * noise(rp / 3.0 + uSeedH + 7.0));
    // the hatch, bold and close: along the work's lines where they are plain, else the hand's own lean
    float h = strokes(rp, 1.0 + uSeedH, uHand.x, uHand.y, uHand.z, uHand.w, uFollow.x, 0.0, uShade.y, uShade.z, who, under, 0.6);
    // across it, shorter, where it is darker still and a mass (the tone read broad: no ticks across a thin limb)
    h = max(h, strokes(rp, 7.0 + uSeedH, uHand.x - 1.25, uHand.y * 1.1, uHand.z * 0.7, uHand.w * 0.8, uFollow.x, -1.25, uShade.w, uShade.w + 0.35, who, under, uMass) * 0.85);
    // along the form (cloth, hair): long, thinner strokes, far apart, in the half tones
    h = max(h, strokes(rp, 13.0 + uSeedH, uHand.x + 0.5, uHand.y * 3.0, uHand.z * 1.7, uHand.w * 0.7, 2.0, 0.0, uShade.x + 0.06, uShade.y + 0.1, who * mix(0.6, 1.0, person), under, 0.6) * 0.65 * (1.0 - smoothstep(uShade.y, uShade.z, tone)));
    // the room: a few short level dashes where it is dark (a floor's shadow, a corner)
    h = max(h, strokes(rp, 19.0 + uSeedH, 0.04, uHand.y * 2.8, uHand.z * 0.4, uHand.w * 0.75, 0.0, 0.0, uShade.y, uShade.z, (1.0 - person) * cut * 0.8, under, 0.6) * 0.6);
    // fine marks, inside people's cut-outs: what is small and darker than what lies right round it, as a share of
    // the brightness there, less what noise alone answers
    vec2 fd = -(texture2D(uFine, vUv).rg - 0.5) / 6.0 - uFineN * texture2D(uStat, vec2(0.5)).r;
    float whoF = mix(uFineT.z, 1.0, person);
    vec2 fw = fd * whoF / (textureLod(uTone, vUv, 1.3).r + 0.08);
    float fine = max(smoothstep(uFineT.x, uFineT.y, fw.x), 0.85 * smoothstep(uFineT.x, uFineT.y, fw.y));
    fine *= uFineInk * (0.75 + 0.25 * noise(rp / 9.0 + uSeed * 2.3));
    if (uDebug > 4.5) { line = 0.0; h = 0.0; smudge = 0.0; }
    else if (uDebug > 3.5) { line = 0.0; fine = 0.0; }
    line = max(line, fine);
    float dark = 1.0 - (1.0 - line * 0.88) * (1.0 - h * uFollow.z) * (1.0 - smudge);
    gl_FragColor = vec4(mix(uPaper, uLead, clamp(dark, 0.0, 0.94)), 1.0);
    if (uDebug > 0.5 && uDebug < 3.5) {
      vec2 wy = wayAt(vUv);
      vec3 hue = 0.5 + 0.5 * cos(2.0 * wy.x + vec3(0.0, 2.094, 4.189));
      gl_FragColor.rgb = uDebug < 1.5 ? vec3(1.0 - clamp(tone, 0.0, 1.0)) : uDebug < 2.5 ? hue * (0.25 + 0.75 * wy.y) : vec3(person, cut, who);
    }
    if (uDebug > 5.5) gl_FragColor.rgb = vec3(fine, person, 0.0);
  }`;

export class Pencil {
  /** drawings made (the debug readout, the checks) */
  drawings = 0;
  /** drawings a second (PENCIL_TUNE.fps; ?pencilfps= tries another) */
  fps = PENCIL_TUNE.fps;
  private shown = -1;
  private w = 0;
  private h = 0;
  private prepT: THREE.WebGLRenderTarget | null = null;
  private tmpT: THREE.WebGLRenderTarget | null = null;
  private flowT: THREE.WebGLRenderTarget | null = null;
  private dogT: THREE.WebGLRenderTarget | null = null;
  private toneT: THREE.WebGLRenderTarget | null = null;
  private fineT: THREE.WebGLRenderTarget | null = null;
  private readonly statT: THREE.WebGLRenderTarget;
  private outT: THREE.WebGLRenderTarget | null = null;
  private readonly prep: THREE.ShaderMaterial;
  private readonly blur: THREE.ShaderMaterial;
  private readonly dog: THREE.ShaderMaterial;
  private readonly tone: THREE.ShaderMaterial;
  private readonly fine: THREE.ShaderMaterial;
  private readonly stat: THREE.ShaderMaterial;
  private readonly draw: THREE.ShaderMaterial;
  private readonly quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  private readonly scene = new THREE.Scene();
  private readonly cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  constructor(shared: { uCrop: THREE.IUniform; uMirror: THREE.IUniform }, mask: { uMask: THREE.IUniform; uOn: THREE.IUniform }) {
    const T = PENCIL_TUNE;
    const mat = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>) =>
      new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.NoBlending });
    const px = { value: new THREE.Vector2(1, 1) }, S = { value: 1 }, seed = { value: 0 };
    this.prep = mat(PREP, { uFrame: { value: null }, uPx: px, uS: S, uSeed: seed, uShake: { value: T.shake }, uWarm: { value: T.warm } });
    this.tone = mat(TONE, { uFrame: { value: null }, uPx: { value: new THREE.Vector2() } });
    this.blur = mat(BLUR, { uTex: { value: null }, uDir: { value: new THREE.Vector2() } });
    this.dog = mat(DOG, { uPrep: { value: null }, uFlow: { value: null }, uPx: px, uSe: { value: 1 } });
    this.fine = mat(FINE, { uPrep: { value: null }, uPx: px, uSf: { value: new THREE.Vector2() } });
    this.stat = mat(STAT, { uFlow: { value: null } });
    this.statT = this.target(1, 1);
    this.draw = mat(DRAW, {
      uDog: { value: null }, uFlow: { value: null }, uTone: { value: null }, uFine: { value: null }, uStat: { value: this.statT.texture }, uFineT: { value: new THREE.Vector4() }, uFineN: { value: new THREE.Vector2() }, uFineInk: { value: 0 }, uMask: mask.uMask, uOn: mask.uOn, uCrop: shared.uCrop, uMirror: shared.uMirror,
      uS: S, uSeed: seed, uSeedH: { value: 0 }, uPx: px,
      uLine: { value: new THREE.Vector4() }, uShade: { value: new THREE.Vector4() }, uHand: { value: new THREE.Vector4() }, uPatch: { value: new THREE.Vector4() }, uFollow: { value: new THREE.Vector4() }, uLight: { value: new THREE.Vector3() }, uDebug: { value: 0 }, uTrim: { value: 0 }, uMass: { value: 0 },
      uPaper: { value: new THREE.Vector3() }, uLead: { value: new THREE.Vector3() },
    });
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
  }

  /** the drawing showing now (null before the first) */
  get texture(): THREE.Texture | null { return this.outT?.texture ?? null; }
  /** the drawing's size, px */
  get size(): { w: number; h: number } { return { w: this.w, h: this.h }; }

  private target(w: number, h: number, mips = false): THREE.WebGLRenderTarget {
    const t = new THREE.WebGLRenderTarget(w, h, {
      depthBuffer: false, stencilBuffer: false, type: THREE.UnsignedByteType, format: THREE.RGBAFormat,
      magFilter: THREE.LinearFilter, minFilter: mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter, generateMipmaps: mips,
    });
    t.texture.wrapS = t.texture.wrapT = THREE.ClampToEdgeWrapping;
    return t;
  }

  private resize(bw: number, bh: number): void {
    const k = Math.min(1, PENCIL_TUNE.long / Math.max(bw, bh));
    const w = Math.max(16, Math.round(bw * k)), h = Math.max(16, Math.round(bh * k));
    if (w === this.w && h === this.h) return;
    this.w = w; this.h = h;
    for (const t of [this.prepT, this.tmpT, this.flowT, this.dogT, this.outT, this.toneT, this.fineT]) t?.dispose();
    this.prepT = this.target(w, h); this.tmpT = this.target(w, h); this.flowT = this.target(w, h, true);
    this.dogT = this.target(w, h); this.outT = this.target(w, h); this.fineT = this.target(w, h);
    this.toneT = this.target(Math.max(4, Math.round(w / 4)), Math.max(4, Math.round(h / 4)), true);
    this.shown = -1;
  }

  /**
   * Make the drawing for time `t` (seconds) from the finished frame, if one is due: a drawing is held until the next
   * (PENCIL_TUNE.fps a second). `bw`, `bh`: the screen's buffer, px. Returns whether it drew. The renderer's target
   * is put back as it was.
   */
  update(renderer: THREE.WebGLRenderer, frame: THREE.Texture, t: number, bw: number, bh: number): boolean {
    this.resize(bw, bh);
    const n = drawingAt(t, this.fps);
    if (n === this.shown) return false;
    this.shown = n;
    this.drawings++;
    const T = PENCIL_TUNE, w = this.w, h = this.h;
    // lengths are those of a 960 × 720 page: the same share of the picture on any screen
    const S = Math.sqrt(w * h) / Math.sqrt(960 * 720);
    (this.prep.uniforms.uPx!.value as THREE.Vector2).set(1 / w, 1 / h);
    this.prep.uniforms.uS!.value = S;
    this.prep.uniforms.uSeed!.value = (n % 977) * 0.731;
    this.prep.uniforms.uFrame!.value = frame;
    const d = this.draw.uniforms;
    d.uSeedH!.value = (Math.floor(n / Math.max(1, T.hatchHold)) % 613) * 1.37;
    (d.uLine!.value as THREE.Vector4).set(T.run, T.line0, T.line1, T.room);
    (d.uShade!.value as THREE.Vector4).set(T.smudge0, T.hatch0, T.hatch1, T.cross0);
    (d.uHand!.value as THREE.Vector4).set(T.lean, T.gap, T.len, T.wide);
    (d.uPatch!.value as THREE.Vector4).set(T.patch, T.stray, T.bend, T.page);
    (d.uFollow!.value as THREE.Vector4).set(T.follow, T.sway, T.ink, T.wash);
    (d.uLight!.value as THREE.Vector3).set(T.light, T.span, T.flat);
    (d.uFineT!.value as THREE.Vector4).set(T.fine0, T.fine1, T.fineRoom, 0);
    (d.uFineN!.value as THREE.Vector2).fromArray(T.fineNoise);
    d.uFineInk!.value = T.fineInk;
    d.uDebug!.value = T.debug;
    d.uTrim!.value = T.trim;
    d.uMass!.value = T.mass;
    (d.uPaper!.value as THREE.Vector3).fromArray(T.paper);
    (d.uLead!.value as THREE.Vector3).fromArray(T.lead);
    const before = renderer.getRenderTarget(), auto = renderer.autoClear;
    renderer.autoClear = false;
    const pass = (m: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget) => { this.quad.material = m; renderer.setRenderTarget(to); renderer.render(this.scene, this.cam); };
    pass(this.prep, this.prepT!);
    this.tone.uniforms.uFrame!.value = frame; (this.tone.uniforms.uPx!.value as THREE.Vector2).set(1 / w, 1 / h);
    pass(this.tone, this.toneT!);
    const step = (T.flow * S) / 2;
    this.blur.uniforms.uTex!.value = this.prepT!.texture; (this.blur.uniforms.uDir!.value as THREE.Vector2).set(step / w, 0);
    pass(this.blur, this.tmpT!);
    this.blur.uniforms.uTex!.value = this.tmpT!.texture; (this.blur.uniforms.uDir!.value as THREE.Vector2).set(0, step / h);
    pass(this.blur, this.flowT!);
    this.dog.uniforms.uPrep!.value = this.prepT!.texture; this.dog.uniforms.uFlow!.value = this.flowT!.texture;
    this.dog.uniforms.uSe!.value = Math.max(0.8, T.sigma * S);
    pass(this.dog, this.dogT!);
    this.fine.uniforms.uPrep!.value = this.prepT!.texture;
    (this.fine.uniforms.uSf!.value as THREE.Vector2).set(Math.max(0.7, T.fine * S), Math.max(1.4, T.fineMid * S));
    pass(this.fine, this.fineT!);
    this.stat.uniforms.uFlow!.value = this.flowT!.texture;
    pass(this.stat, this.statT);
    d.uDog!.value = this.dogT!.texture; d.uFlow!.value = this.flowT!.texture; d.uTone!.value = this.toneT!.texture; d.uFine!.value = this.fineT!.texture;
    pass(this.draw, this.outT!);
    renderer.setRenderTarget(before);
    renderer.autoClear = auto;
    return true;
  }
}
