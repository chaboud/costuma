// The Take On Me portal (party mode; founder, 2026-12-07: "listening to take on me.... let's do the 'real vs sketched'
// spinning portal as a mode in party mode, complete with depth/plane estimation so people can put a hand through the
// portal"). A comic panel stands in the room between the camera and the nearest person, upright on the floor's up
// (pose/ground.ts), and every few seconds turns half round. Its plane parts two worlds: in front of it the room as the
// camera sees it, behind it the same room in pencil — the a-ha video's comic. What is seen through the panel and lies
// behind its plane is drawn in the other world; so the person behind it is a drawing, and a hand pushed out through it
// comes out real (and, turned round, a drawn room with the real one inside the frame). That needs each pixel's depth:
//  - a tracked person's: their skeleton in camera space (the pose solve's T and 3D landmarks), each pixel of their
//    cut-out given the depth of the nearest bone, along it (a hand reaching forward is nearer than the chest);
//  - the floor's: the ray met with the floor's plane (pose/ground.ts);
//  - the rest of the room's: the depth model's reading in metres where it is loaded (render/occlusion.ts, People +
//    things), else far (behind the panel).
// Costumes drawn in 3D take their wearer's depth (on them) or the room's (dancing behind): the pass works on the
// finished frame (copied from the screen, so its look is exactly the frame's), not on the 3D depth.
//
// It is drawn last, over the whole frame (stage.ts post): the copy sketched where the other world shows, the panel's
// frame over it where nothing stands in front of the frame. A pure function (`behindPanel`) says which side a point
// is seen on; the shader does the same per pixel, and a test holds the two to each other's cases.
import * as THREE from 'three';
import type { Track } from '../pose/tracker';
import type { Ground } from '../pose/ground';
import type { Intrinsics } from '../pose/solve';
import { L } from '../pose/landmarks';

export const PORTAL_TUNE = {
  /** metres the panel stands in front of the chest, toward the camera (a hand reaches through; the body stays behind) */
  gap: 0.32,
  /** the panel's inside, against the person's torso length; and its bounds in metres */
  width: 1.6, height: 2.1, minW: 0.5, maxW: 1.15,
  /** the frame's band and the corners' radius, metres */
  band: 0.055, radius: 0.07,
  /** seconds the panel takes to follow its person (a reach or a lean goes through it; walking away, it comes along) */
  follow: 1.1,
  /** seconds facing one way, then a half turn; a strong beat turns it sooner (from half the dwell) */
  dwell: 4.2, turn: 1.15, beatTurn: 0.65,
  /** seconds to fade in or out (the mode chosen, or left) */
  fade: 0.45,
  /** metres: the room where nothing nearer is known */
  far: 9,
};

/** the panel as the shader and the tests see it: centre, front normal (toward the real world), across, up (camera
 *  space); half width and height of its inside; corner radius; frame band */
export interface Panel { O: THREE.Vector3; N: THREE.Vector3; U: THREE.Vector3; V: THREE.Vector3; hw: number; hh: number; r: number; band: number }

/** a rounded rectangle's signed distance (metres; negative inside) */
export function roundRect(x: number, y: number, hw: number, hh: number, r: number): number {
  const qx = Math.abs(x) - hw + r, qy = Math.abs(y) - hh + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

/**
 * Which world a point is drawn in: the camera's ray `d` (camera space, d.z = −1) to a point `depth` metres away.
 * Returns 1 for the pencil world, 0 for the real one: the camera's own world (real while it stands on the panel's front,
 * pencil once the panel has turned it round) unless the point lies behind the panel's plane and is seen through its
 * inside, which shows the other.
 */
export function behindPanel(p: Panel, d: THREE.Vector3, depth: number): number {
  const camFront = -p.N.dot(p.O) > 0;
  const nd = p.N.dot(d);
  let through = false;
  if (Math.abs(nd) > 1e-6) {
    const t = p.N.dot(p.O) / nd;
    if (t > 0 && depth > t) {
      const H = d.clone().multiplyScalar(t).sub(p.O);
      through = roundRect(H.dot(p.U), H.dot(p.V), p.hw, p.hh, p.r) < 0;
    }
  }
  return (camFront ? 0 : 1) ^ (through ? 1 : 0);
}

/** the skeleton's bones for depth (a hand from the wrist to its index, the head from the nose to the shoulders' middle) */
const BONES: [number, number][] = [
  [L.shL, L.shR], [L.hipL, L.hipR], [L.shL, L.hipL], [L.shR, L.hipR], [L.shL, L.hipR], [L.shR, L.hipL],
  [L.shL, L.elL], [L.elL, L.wrL], [L.wrL, L.indexL], [L.wrL, L.pinkyL], [L.shR, L.elR], [L.elR, L.wrR], [L.wrR, L.indexR], [L.wrR, L.pinkyR],
  [L.hipL, L.knL], [L.knL, L.anL], [L.hipR, L.knR], [L.knR, L.anR], [L.nose, L.earL], [L.nose, L.earR], [L.earL, L.shL], [L.earR, L.shR],
];

const QUAD_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const FRAG = /* glsl */ `
  precision highp float;
  varying vec2 vUv;
  uniform sampler2D uFrame, uMask, uDepth;
  uniform vec4 uOn, uCrop, uK; // uK: f, cx, cy (video px), and the video's width
  uniform float uMirror, uVH, uTime, uDpr, uLevel, uFrameOn;
  uniform vec2 uRes;
  uniform vec3 uO, uN, uU, uV;
  uniform vec4 uSize; // half width, half height, radius, band
  float hash(vec2 p) { p = fract(p * vec2(443.897, 441.423)); p += dot(p, p.yx + 19.19); return fract((p.x + p.y) * p.x); }
  float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y); }
  float luma(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
  float roundRect(vec2 p, vec2 h, float r) { vec2 q = abs(p) - h + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
  float lum(vec2 uv) { return luma(texture2D(uFrame, uv).rgb); }
  // a stroke of width w (pixels) at distance s (pixels) from its line, antialiased
  float stroke(float s, float w) { return 1.0 - smoothstep(w * 0.5 - 0.6, w * 0.5 + 0.6, abs(s)); }
  // the frame in pencil: the a-ha video's look (rotoscoped graphite on paper): its outlines, hatching by tone, paper,
  // the lines boiling at twelve drawings a second
  vec3 pencil(vec2 uv) {
    vec2 px = 1.0 / uRes, sp = uv * uRes / uDpr;
    float boil = floor(uTime * 12.0);
    vec2 wob = (vec2(noise(sp / 18.0 + boil * 3.7), noise(sp / 18.0 + boil * 5.3 + 11.0)) - 0.5) * 1.6 * px * uDpr;
    vec2 q = uv + wob, o = px * uDpr * 1.2;
    float tl = lum(q + vec2(-o.x, o.y)), tc = lum(q + vec2(0.0, o.y)), tr = lum(q + o);
    float ml = lum(q - vec2(o.x, 0.0)), mr = lum(q + vec2(o.x, 0.0));
    float bl = lum(q - o), bc = lum(q - vec2(0.0, o.y)), br = lum(q + vec2(o.x, -o.y));
    float gx = (tr + 2.0 * mr + br) - (tl + 2.0 * ml + bl), gy = (tl + 2.0 * tc + tr) - (bl + 2.0 * bc + br);
    // the video's drawings are mostly line on white: outlines first, a soft graphite shade in the shadows, strokes
    // only in the real darks (crosshatched mid tones turned a dim room to grey felt)
    float ink = smoothstep(0.07, 0.3, length(vec2(gx, gy)));
    float tone = 1.0 - smoothstep(0.04, 0.6, lum(q));
    float shade = smoothstep(0.35, 1.0, tone) * 0.28;
    float jit = noise(sp / 26.0 + boil) * 1.5;
    float h1 = stroke(mod(sp.x + sp.y + jit, 6.0) - 3.0, 0.8 + 0.9 * tone) * smoothstep(0.62, 0.78, tone);
    float h2 = stroke(mod(sp.x - sp.y + jit, 6.0) - 3.0, 0.8 + 0.8 * tone) * smoothstep(0.84, 0.95, tone);
    float hatch = max(h1, h2) * (0.45 + 0.4 * noise(sp / 9.0 + boil * 1.3));
    vec3 paper = vec3(0.96, 0.945, 0.9) * (0.975 + 0.025 * noise(sp * 0.45 + boil * 0.1));
    vec3 lead = vec3(0.14, 0.14, 0.17);
    float dark = clamp(max(ink * 0.92, max(hatch * 0.6, shade)), 0.0, 1.0);
    return mix(paper, lead, dark);
  }
  void main() {
    vec2 uv = vUv;
    vec3 real = texture2D(uFrame, uv).rgb;
    // where this pixel is on the camera's picture (its crop and mirror, as the background quad has them)
    float sx = uMirror > 0.5 ? 1.0 - uv.x : uv.x;
    vec2 vv = vec2(uCrop.x + sx * uCrop.z, uCrop.y + uv.y * uCrop.w);
    vec2 muv = vec2(vv.x, 1.0 - vv.y);
    // its ray in camera space (three's axes, z toward the camera), at depth 1 along it
    vec3 d = vec3((vv.x * uK.w - uK.y) / uK.x, -((1.0 - vv.y) * uVH - uK.z) / uK.x, -1.0);
    vec4 m = smoothstep(0.3, 0.7, texture2D(uMask, muv)) * uOn;
    float person = max(max(m.r, m.g), max(m.b, m.a));
    vec2 dep = texture2D(uDepth, muv).rg; // a person's depth (from the nearest bone), the room's
    // the panel: where the ray meets its plane, and how far inside it that is
    float nd = dot(uN, d), t = abs(nd) > 1e-5 ? dot(uN, uO) / nd : -1.0;
    vec3 H = d * t - uO;
    vec2 pl = vec2(dot(H, uU), dot(H, uV));
    float sd = roundRect(pl, uSize.xy, uSize.z);
    float aa = max(fwidth(sd), 1e-4);
    float inside = t > 0.0 ? 1.0 - smoothstep(-aa, aa, sd) : 0.0;
    // through the panel: behind its plane (by a curve over a few centimetres: no flicker at the plane) and inside it
    float thrP = smoothstep(-0.03, 0.03, dep.r - t), thrR = smoothstep(-0.03, 0.03, dep.g - t);
    float through = inside * mix(thrR, thrP, person);
    float camBack = step(0.0, dot(uN, uO)); // the camera behind the panel's front: its world is the drawn one
    float drawn = mix(through, 1.0 - through, camBack) * uLevel;
    vec3 c = drawn > 0.001 ? mix(real, pencil(uv), drawn) : real;
    // the panel's frame: paper with an inked edge each side, where nothing stands in front of it
    if (t > 0.0 && uFrameOn > 0.5) {
      float band = uSize.w;
      float inFrame = (1.0 - smoothstep(-aa, aa, -sd)) * (1.0 - smoothstep(band - aa, band + aa, sd));
      float front = mix(smoothstep(-0.04, 0.0, dep.g - t), smoothstep(-0.04, 0.0, dep.r - t), person);
      float a = inFrame * front * uLevel;
      if (a > 0.001) {
        float boil = floor(uTime * 12.0);
        float wob = (noise(pl * 9.0 + boil) - 0.5) * aa * 2.2;
        float e1 = 1.0 - smoothstep(aa * 1.2, aa * 2.4, abs(sd + wob));
        float e2 = 1.0 - smoothstep(aa * 1.2, aa * 2.4, abs(sd - band + wob));
        float e3 = (1.0 - smoothstep(aa * 0.6, aa * 1.4, abs(sd - band * 0.82 - wob))) * 0.45;
        vec3 paper = vec3(0.97, 0.955, 0.9), lead = vec3(0.1, 0.1, 0.12);
        vec3 fr = mix(paper, lead, clamp(max(e1, max(e2, e3)), 0.0, 1.0));
        c = mix(c, fr, a);
      }
    }
    gl_FragColor = vec4(c, 1.0);
  }`;

export class Portal {
  /** 0..1: how much of it is drawn (it fades in and out: never a cut) */
  level = 0;
  /** asked for (party mode, the portal chosen) */
  on = false;
  readonly panel: Panel = { O: new THREE.Vector3(0, -0.1, -2.2), N: new THREE.Vector3(0, 0, 1), U: new THREE.Vector3(1, 0, 0), V: new THREE.Vector3(0, 1, 0), hw: 0.4, hh: 0.55, r: PORTAL_TUNE.radius, band: PORTAL_TUNE.band };
  /** the turn: radians round up, and the time since the last one ended; `hold` pins it (review shots: ?portal=deg) */
  angle = 0;
  hold: number | null = null;
  private side = 0;
  private held = 0;
  private turning = -1;
  private placed = false;
  private readonly front = new THREE.Vector3(0, 0, 1);
  private depthData = new Uint16Array(4);
  private depthTex: THREE.DataTexture;
  private dw = 0;
  private dh = 0;
  private copy: THREE.FramebufferTexture | null = null;
  readonly material: THREE.ShaderMaterial;
  private readonly quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  private readonly quadScene = new THREE.Scene();
  private readonly cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  constructor(shared: { uCrop: THREE.IUniform; uMirror: THREE.IUniform }, mask: { uMask: THREE.IUniform; uOn: THREE.IUniform }) {
    this.depthTex = new THREE.DataTexture(this.depthData, 1, 1, THREE.RGFormat, THREE.HalfFloatType);
    this.material = new THREE.ShaderMaterial({
      vertexShader: QUAD_VERT, fragmentShader: FRAG, depthTest: false, depthWrite: false, toneMapped: false,
      uniforms: {
        uFrame: { value: null }, uMask: mask.uMask, uOn: mask.uOn, uDepth: { value: this.depthTex },
        uCrop: shared.uCrop, uMirror: shared.uMirror, uK: { value: new THREE.Vector4(1, 0, 0, 1) }, uVH: { value: 1 },
        uTime: { value: 0 }, uDpr: { value: 1 }, uLevel: { value: 0 }, uFrameOn: { value: 1 }, uRes: { value: new THREE.Vector2(1, 1) },
        uO: { value: this.panel.O }, uN: { value: this.panel.N }, uU: { value: this.panel.U }, uV: { value: this.panel.V },
        uSize: { value: new THREE.Vector4() },
      },
    });
    this.quad.material = this.material;
    this.quad.frustumCulled = false;
    this.quadScene.add(this.quad);
  }

  /**
   * Place and turn the panel, and lay out each pixel's depth on the party's grid (`grid`: its size and the subjects'
   * union, which says where people are). `subject`: the person it stands before (the nearest), `people` every subject
   * (their depths), `room`: the depth model's metres where loaded.
   */
  update(a: {
    subject: Track | undefined; people: Track[]; ground: Ground; K: Intrinsics; dt: number; t: number; beat: number;
    grid: { w: number; h: number; union: Float32Array } | null;
    room: ((u: number, v: number) => number) | null;
  }): void {
    const T = PORTAL_TUNE, dt = Math.min(0.25, Math.max(0, a.dt));
    this.level += ((this.on ? 1 : 0) - this.level) * (1 - Math.exp(-dt / (T.fade / 3)));
    if (this.level < 1e-3 && !this.on) { this.level = 0; this.placed = false; return; }
    const up = a.ground.n.clone().normalize();
    // where it stands: the chest of its person, toward the camera, or (no one) a little off in the middle of the room
    let O: THREE.Vector3, hw = 0.42, hh = 0.56;
    const s = a.subject;
    if (s) {
      const w = s.world, P = (i: number) => new THREE.Vector3(s.T.x + w[i]!.x, s.T.y + w[i]!.y, s.T.z + w[i]!.z);
      const sh = P(L.shL).add(P(L.shR)).multiplyScalar(0.5), hip = P(L.hipL).add(P(L.hipR)).multiplyScalar(0.5);
      const chest = hip.clone().lerp(sh, 0.62);
      const toCam = chest.clone().negate();
      const fwd = toCam.addScaledVector(up, -toCam.dot(up));
      if (fwd.lengthSq() > 1e-6) this.front.copy(fwd.normalize());
      O = chest.addScaledVector(this.front, T.gap);
      const torso = Math.max(0.3, s.len.torso);
      hw = Math.min(T.maxW, Math.max(T.minW, torso * T.width)) / 2;
      hh = hw * (T.height / T.width);
    } else {
      O = new THREE.Vector3(0, a.ground.h + 1.35, -2.4);
      this.front.set(0, 0, 1);
    }
    const k = this.placed ? 1 - Math.exp(-dt / T.follow) : 1;
    this.panel.O.lerp(O, k);
    this.panel.hw += (hw - this.panel.hw) * k; this.panel.hh += (hh - this.panel.hh) * k;
    this.placed = true;
    // the turn: a dwell, then half round (eased, never a cut); a strong beat turns it sooner
    this.held += dt;
    if (this.turning < 0 && (this.held > T.dwell || (this.held > T.dwell / 2 && a.beat > T.beatTurn))) this.turning = 0;
    if (this.turning >= 0) {
      this.turning += dt / T.turn;
      if (this.turning >= 1) { this.turning = -1; this.side = 1 - this.side; this.held = 0; }
    }
    const e = this.turning < 0 ? 0 : this.turning * this.turning * this.turning * (this.turning * (this.turning * 6 - 15) + 10);
    this.angle = this.hold ?? (this.side + e) * Math.PI;
    const N = this.front.clone().applyAxisAngle(up, this.angle);
    this.panel.N.copy(N);
    this.panel.V.copy(up);
    this.panel.U.crossVectors(up, N).normalize();
    const u = this.material.uniforms;
    (u.uSize!.value as THREE.Vector4).set(this.panel.hw, this.panel.hh, this.panel.r, this.panel.band);
    (u.uK!.value as THREE.Vector4).set(a.K.f, a.K.cx, a.K.cy, a.K.w);
    u.uVH!.value = a.K.h;
    u.uTime!.value = a.t;
    u.uLevel!.value = this.level;
    if (a.grid) this.lay(a.grid, a.people, a.ground, a.K, a.room);
  }

  /** each grid cell's depth: a person's from the nearest bone (near people), the room's (floor, depth model, far) */
  private lay(grid: { w: number; h: number; union: Float32Array }, people: Track[], ground: Ground, K: Intrinsics, room: ((u: number, v: number) => number) | null): void {
    const W = grid.w, Hh = grid.h;
    if (W !== this.dw || Hh !== this.dh) {
      this.dw = W; this.dh = Hh;
      this.depthTex.dispose();
      this.depthData = new Uint16Array(W * Hh * 2);
      this.depthTex = new THREE.DataTexture(this.depthData, W, Hh, THREE.RGFormat, THREE.HalfFloatType);
      this.depthTex.magFilter = THREE.LinearFilter; this.depthTex.minFilter = THREE.LinearFilter;
      this.material.uniforms.uDepth!.value = this.depthTex;
    }
    const T = PORTAL_TUNE, aspect = K.w / K.h, n = ground.n, half = THREE.DataUtils.toHalfFloat;
    // every subject's bones: picture ends (aspect-true) and depths
    const segs: number[] = [];
    for (const p of people) {
      for (const [i, j] of BONES) {
        const a = p.image[i]!, b = p.image[j]!, wa = p.world[i]!, wb = p.world[j]!;
        segs.push(a.x * aspect, a.y, b.x * aspect, b.y, -(p.T.z + wa.z), -(p.T.z + wb.z));
      }
    }
    const far = Math.max(T.far, -this.panel.O.z + 2);
    // a person's depth is wanted where people are, and a little round them (the mask is finer than this grid)
    const near = new Uint8Array(W * Hh);
    for (let y = 0; y < Hh; y++) for (let x = 0; x < W; x++) if (grid.union[y * W + x]! > 0.02) {
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        const xx = x + dx, yy = y + dy;
        if (xx >= 0 && yy >= 0 && xx < W && yy < Hh) near[yy * W + xx] = 1;
      }
    }
    for (let y = 0; y < Hh; y++) {
      const v = (y + 0.5) / Hh;
      for (let x = 0; x < W; x++) {
        const u = (x + 0.5) / W, i = y * W + x;
        // the room: the floor where the ray meets it, the depth model nearer if it says so, else far
        const dx = (u * K.w - K.cx) / K.f, dy = -(v * K.h - K.cy) / K.f;
        const nd = n.x * dx + n.y * dy - n.z;
        const tf = nd < -1e-4 ? ground.h / nd : Infinity;
        let rz = tf > 0.2 ? Math.min(far, tf) : far;
        if (room) { const m = room(u, v); if (m > 0.2 && m < rz) rz = m; }
        // a person: the nearest bone's depth along it
        let pz = rz;
        if (near[i] && segs.length) {
          const px = u * aspect, py = v;
          let best = Infinity;
          for (let s = 0; s < segs.length; s += 6) {
            const ax = segs[s]!, ay = segs[s + 1]!, bx = segs[s + 2]!, by = segs[s + 3]!;
            const ex = bx - ax, ey = by - ay, l2 = ex * ex + ey * ey;
            const tt = l2 > 1e-9 ? Math.min(1, Math.max(0, ((px - ax) * ex + (py - ay) * ey) / l2)) : 0;
            const qx = ax + ex * tt - px, qy = ay + ey * tt - py, d2 = qx * qx + qy * qy;
            if (d2 < best) { best = d2; pz = segs[s + 4]! + (segs[s + 5]! - segs[s + 4]!) * tt; }
          }
        }
        this.depthData[i * 2] = half(pz);
        this.depthData[i * 2 + 1] = half(rz);
      }
    }
    this.depthTex.needsUpdate = true;
  }

  /** the laid-out depths at a point of the picture (0..1, y down): a person's, the room's (tests, the debug view) */
  depthAt(u: number, v: number): { person: number; room: number } {
    const x = Math.min(this.dw - 1, Math.max(0, Math.floor(u * this.dw))), y = Math.min(this.dh - 1, Math.max(0, Math.floor(v * this.dh)));
    const i = (y * this.dw + x) * 2, f = THREE.DataUtils.fromHalfFloat;
    return { person: f(this.depthData[i]!), room: f(this.depthData[i + 1]!) };
  }

  /** after the frame is drawn: copy it, and draw it again with the other world through the panel */
  post(renderer: THREE.WebGLRenderer): void {
    if (this.level < 1e-3) return;
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    if (!this.copy || this.copy.image.width !== size.x || this.copy.image.height !== size.y) {
      this.copy?.dispose();
      this.copy = new THREE.FramebufferTexture(size.x, size.y);
      this.copy.minFilter = THREE.LinearFilter; this.copy.magFilter = THREE.LinearFilter;
      this.material.uniforms.uFrame!.value = this.copy;
    }
    renderer.copyFramebufferToTexture(this.copy);
    const u = this.material.uniforms;
    (u.uRes!.value as THREE.Vector2).copy(size);
    u.uDpr!.value = renderer.getPixelRatio();
    const auto = renderer.autoClear;
    renderer.autoClear = false;
    renderer.setRenderTarget(null);
    renderer.render(this.quadScene, this.cam);
    renderer.autoClear = auto;
  }
}
