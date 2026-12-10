// The Take On Me portal (party mode; founder, 2026-12-07: "listening to take on me.... let's do the 'real vs sketched'
// spinning portal as a mode in party mode, complete with depth/plane estimation so people can put a hand through the
// portal"). A comic panel stands in the room between the camera and the nearest person, upright on the floor's up
// (pose/ground.ts), and every few seconds turns: half round, or (every third time) a swoop of one and a half turns or
// two and a half, banking as it goes; held by a still press beside it, it spins (render/turn.ts). Its plane parts two worlds: in front of it the room as the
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
import { Turn, TURN_TUNE } from './turn';
import { Pencil, PENCIL_TUNE } from './pencil';

export const PORTAL_TUNE = {
  /** metres the panel stands in front of the chest, toward the camera (a hand reaches through; the body stays behind) */
  gap: 0.32,
  /** the panel's inside, against the person's torso length; and its bounds in metres */
  width: 1.6, height: 2.1, minW: 0.5, maxW: 1.15,
  /** the frame's band and the corners' radius, metres */
  band: 0.055, radius: 0.07,
  /** seconds the panel takes to follow its person (a reach or a lean goes through it; walking away, it comes along) */
  follow: 1.1,
  /** seconds facing one way, then a turn (render/turn.ts: a half turn, or a swoop); a strong beat turns it sooner
   *  (from half the dwell) */
  dwell: 4.2, beatTurn: 0.65,
  /** a swoop's sweep: metres to the side, toward the camera and up at its middle */
  arcSide: 0.3, arcNear: 0.28, arcUp: 0.1,
  /** seconds to fade in or out (the mode chosen, or left) */
  fade: 0.45,
  /** seconds untouched before it roams again (follows its person and turns by itself), and how closely it keeps under
   *  a finger meanwhile (seconds: a glide, not a lag) */
  idle: 10, hand: 0.05,
  /** by hand, its facing (the gimbal): radians it tips up or down at most; seconds it takes to turn back to the
   *  camera, upright, when it goes back to roaming */
  tilt: 1.2, aimBack: 1.4,
  /** metres: how near and how far the fingers may bring it */
  nearest: 0.45, farthest: 6,
  /** roaming: a slow float round where it would stand (metres; seconds a sway) */
  sway: 0.06, swaySecs: 7,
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
  uniform sampler2D uFrame, uMask, uDepth, uPencil;
  uniform vec3 uPaper;
  uniform float uFps, uAll;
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
  // the frame in pencil: the drawing made of it some moments ago (render/pencil.ts: a drawing is held, as film
  // animation holds one; the drawn world moves at the drawings' rate, the real one at the camera's), with the paper's
  // tooth at the screen's own sharpness: the drawing is softer than the screen, and light marks skip on the tooth
  vec3 pencil(vec2 uv) {
    vec2 sp = uv * uRes / uDpr;
    float boil = floor(uTime * uFps);
    vec3 c = texture2D(uPencil, uv).rgb;
    float mark = clamp(1.0 - luma(c) / luma(uPaper), 0.0, 1.0);
    float tooth = noise(sp * 1.25 + boil * 1.7) * noise(sp * 0.6 + boil * 0.9 + 17.0);
    c = mix(c, uPaper, (1.0 - smoothstep(0.05, 0.45, tooth)) * 0.5 * (1.0 - 0.7 * mark));
    return c * (0.97 + 0.03 * noise(sp * 0.45 + 31.0));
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
    float drawn = max(mix(through, 1.0 - through, camBack), uAll) * uLevel;
    vec3 c = drawn > 0.001 ? mix(real, pencil(uv), drawn) : real;
    // the panel's frame: paper with an inked edge each side, where nothing stands in front of it
    if (t > 0.0 && uFrameOn > 0.5 && uAll < 0.5) {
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
  /** the turn: radians round up; `hold` pins it (review shots: ?portal=deg) */
  angle = 0;
  hold: number | null = null;
  /** how it turns: flips, swoops, a held spin, the coast to a face (render/turn.ts) */
  readonly turn = new Turn();
  /** the drawn world's drawings (render/pencil.ts) */
  readonly pencil: Pencil;
  /** the whole picture drawn, no panel (review shots and the pencil's check: ?pencil=all) */
  all = false;
  /**
   * The player's hands (founder, 2026-12-10: "touch (including multi finger) to move the frame, to 'zoom' (move in and
   * out), and tap to flip. If idle long enough it can [roam]"; then: "one finger for spin and two for both position
   * and zoom"). Where two fingers put it (camera space: it stays there in the room, so someone can walk through it);
   * null while it roams. The way one finger aimed it is its facing (the gimbal, below): left facing some way, it
   * stays so. Both are kept for PORTAL_TUNE.idle seconds after the last touch, then let go: it glides back to its
   * person, turns back to the camera and turns by itself again.
   */
  private user: { O: THREE.Vector3 } | null = null;
  private touchedAt = -Infinity;
  private clock = 0;
  /**
   * Which way it faces, by hand (founder, 2026-12-10: "We also need window rotation [on] the gimbal in x and y for a
   * facing direction.... and then spin around Y"). Two rings: the outer about the level line across the camera's
   * view (pitch: positive tips its front up), the inner about its own upright, which the outer has tipped (yaw:
   * positive turns its front to the camera's right). Its turn (render/turn.ts: flips, spins, the coast onto a face)
   * is about that same tipped upright, counted from the facing: a face is the facing, or its back. `aimTo` is where
   * the hand has it, `aimAt` what is drawn, a glide behind; `back` is its way back to the camera when it roams again
   * (yaw to the nearest face, pitch to none); `dragYaw` is what this hand has turned it by since it took it (a flick
   * takes that with it: a spin, not an aim).
   */
  private readonly aimTo = { yaw: 0, pitch: 0 };
  private readonly aimAt = { yaw: 0, pitch: 0 };
  private back: { y0: number; p0: number; y1: number; p: number } | null = null;
  private dragYaw = 0;
  /** the facing as drawn: radians round its upright from facing the camera, and tipped up */
  get yaw(): number { return this.aimAt.yaw; }
  get pitch(): number { return this.aimAt.pitch; }
  /** what started the last turn (the debug readout, the touch check) */
  get cause(): Turn['cause'] { return this.turn.cause; }
  /** touched lately: its own turns wait */
  get handled(): boolean { return this.clock - this.touchedAt < PORTAL_TUNE.idle; }
  /** put somewhere by the player, and touched lately: it stays there */
  get held_(): boolean { return !!this.user && this.handled; }
  /** put its centre at `O` (camera space; its depth kept within reach) */
  place(O: THREE.Vector3): void {
    const T = PORTAL_TUNE, z = Math.min(T.farthest, Math.max(T.nearest, -O.z));
    const p = O.clone().multiplyScalar(z / Math.max(1e-6, -O.z));
    if (this.user) this.user.O.copy(p); else this.user = { O: p };
    this.touchedAt = this.clock;
  }
  /** a finger still on the picture, doing nothing to it: in the hands, it stays in them */
  keep(): void { if (this.handled) this.touchedAt = this.clock; }
  /** taken in the hand (a still press on it, a drag's start): whatever turn it was making stops where it is, and
   *  where that is becomes its facing (the turn itself rests on a face: nothing is seen of the handing over) */
  grab(): void {
    if (!this.turn.inHand) {
      this.turn.grab();
      const off = this.turn.theta - Math.round(this.turn.theta / Math.PI) * Math.PI;
      this.turn.shift(-off); this.aimTo.yaw += off; this.aimAt.yaw += off;
      this.dragYaw = 0;
    }
    this.back = null;
    this.touchedAt = this.clock;
  }
  /** aimed by the hand: radians since the last call, round its upright (the side nearest the camera goes to the
   *  camera's right) and tipped (its front goes up), no further than PORTAL_TUNE.tilt */
  aim(dyaw: number, dpitch = 0): void {
    this.grab();
    const T = PORTAL_TUNE;
    this.aimTo.yaw += dyaw; this.dragYaw += dyaw;
    this.aimTo.pitch = Math.max(-T.tilt, Math.min(T.tilt, this.aimTo.pitch + dpitch));
  }
  /** turned by the hand, round its upright alone */
  turnBy(d: number): void { this.aim(d, 0); }
  /** out of the hand: it stays facing as it was left; with a flick (`speed`: the finger's, rad/s round its upright)
   *  it spins on and lands, and what this hand turned it by goes with the spin: it lands on the facing it had before,
   *  or its back (a flick is a spin, not an aim). `still`: it stays */
  letGo(still = false, speed = 0): void {
    if (this.turn.inHand && !still && Math.abs(speed) >= TURN_TUNE.flick) {
      this.turn.shift(this.dragYaw); this.aimTo.yaw -= this.dragYaw; this.aimAt.yaw -= this.dragYaw;
    }
    this.dragYaw = 0;
    this.turn.letGo(still, speed);
    this.touchedAt = this.clock;
  }
  /** radians a finger's move of `dx` metres across it, at its depth, turns it: its half width is a quarter turn, so a
   *  finger drawn from one edge to the other turns it over */
  turnOf(dx: number): number { return ((Math.PI / 2) * dx) / Math.max(0.05, this.panel.hw); }
  /** half round, now (a tap); a second while it turns follows the first; during a spin's coast it carries it on */
  flip(): void {
    this.turn.flip('tap');
    if (this.handled) this.touchedAt = this.clock;
  }
  /**
   * A still press beside it (founder, 2026-12-10: "Static hold off frame could do that (sort of a logical extension
   * of tap flip)"): it spins while pressed, faster the longer, the way that side was pushed (`sign` +1: its right
   * edge, as the camera sees it, away); `spinEnd` lets it coast down onto a face.
   */
  spin(sign: number): void {
    this.turn.hold(sign);
    if (this.handled) this.touchedAt = this.clock;
  }
  spinEnd(): void { this.turn.release(); }
  /** which side of it a point of the room is on, as the camera sees it (+1: its right); the way a press there spins it */
  sideOf(p: THREE.Vector3): number {
    return p.clone().sub(this.panel.O).dot(this.across) >= 0 ? 1 : -1;
  }
  /** where the camera's ray `d` (z = −1) meets its plane: metres across and up from its centre, and how far outside
   *  its frame (negative: on it); null where the ray never meets it */
  hit(d: THREE.Vector3): { x: number; y: number; out: number } | null {
    const P = this.panel, den = P.N.dot(d);
    if (Math.abs(den) < 1e-5) return null;
    const t = P.N.dot(P.O) / den;
    if (t <= 0) return null;
    const q = d.clone().multiplyScalar(t).sub(P.O), x = q.dot(P.U), y = q.dot(P.V);
    return { x, y, out: roundRect(x, y, P.hw, P.hh, P.r) - P.band };
  }
  /** seconds since its last turn ended */
  private dwelt = 0;
  private readonly across = new THREE.Vector3(1, 0, 0);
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
    this.pencil = new Pencil(shared, mask);
    this.material = new THREE.ShaderMaterial({
      vertexShader: QUAD_VERT, fragmentShader: FRAG, depthTest: false, depthWrite: false, toneMapped: false,
      uniforms: {
        uFrame: { value: null }, uMask: mask.uMask, uOn: mask.uOn, uDepth: { value: this.depthTex },
        uCrop: shared.uCrop, uMirror: shared.uMirror, uK: { value: new THREE.Vector4(1, 0, 0, 1) }, uVH: { value: 1 },
        uTime: { value: 0 }, uDpr: { value: 1 }, uLevel: { value: 0 }, uFrameOn: { value: 1 }, uRes: { value: new THREE.Vector2(1, 1) },
        uO: { value: this.panel.O }, uN: { value: this.panel.N }, uU: { value: this.panel.U }, uV: { value: this.panel.V },
        uSize: { value: new THREE.Vector4() },
        uPencil: { value: null }, uPaper: { value: new THREE.Vector3().fromArray(PENCIL_TUNE.paper) }, uFps: { value: PENCIL_TUNE.fps }, uAll: { value: 0 },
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
      O = chest.addScaledVector(fwd.lengthSq() > 1e-6 ? fwd.normalize() : this.front, T.gap);
      const torso = Math.max(0.3, s.len.torso);
      hw = Math.min(T.maxW, Math.max(T.minW, torso * T.width)) / 2;
      hh = hw * (T.height / T.width);
    } else {
      // no one: it roams the middle of the room, slowly
      const ph = this.clock / 23;
      O = new THREE.Vector3(0.55 * Math.sin(ph * 2.1), a.ground.h + 1.35 + 0.12 * Math.sin(ph * 3.3), -2.4 + 0.45 * Math.sin(ph * 1.3));
    }
    this.clock = a.t;
    const held = this.held_;
    if (held) O = this.user!.O.clone();
    else {
      // roaming, it floats a little where it stands (a thing hung in the air, not pinned)
      const ph = (this.clock / T.swaySecs) * Math.PI * 2;
      O.addScaledVector(up, T.sway * Math.sin(ph)).addScaledVector(this.across, T.sway * 0.8 * Math.sin(ph * 0.61 + 1));
      // a swoop sweeps it out: to the side it turns toward, nearer the camera and up, and back (the turn's arc is a
      // curve from 0 to 0; the follow below glides after it)
      const arc = this.turn.arc;
      O.addScaledVector(this.across, T.arcSide * arc).addScaledVector(this.front, T.arcNear * Math.abs(arc)).addScaledVector(up, T.arcUp * Math.abs(arc));
      this.user = null;
    }
    const k = this.placed ? 1 - Math.exp(-dt / (held ? T.hand : T.follow)) : 1;
    this.panel.O.lerp(O, k);
    // facing the camera from wherever it stands
    const toCam = this.panel.O.clone().negate();
    const fwd = toCam.addScaledVector(up, -toCam.dot(up));
    if (fwd.lengthSq() > 1e-6) this.front.copy(fwd.normalize());
    this.across.crossVectors(up, this.front).normalize();
    const ks = this.placed ? 1 - Math.exp(-dt / T.follow) : 1;
    this.panel.hw += (hw - this.panel.hw) * ks; this.panel.hh += (hh - this.panel.hh) * ks;
    this.placed = true;
    // the turn (render/turn.ts): a dwell, then half round, and every third time a swoop (one and a half turns, or two
    // and a half on a strong beat and every other time; one way, then the other); a strong beat turns it sooner. In
    // the player's hands it turns only as they turn it (a tap, a flick, a spin) and faces as they aimed it; a finger
    // on it, or a spin held, keeps it in the hands. Left alone, its facing first goes back to the camera.
    const turn = this.turn;
    if (turn.inHand || (turn.holding && this.handled)) this.touchedAt = this.clock;
    const handled = this.handled;
    if (handled) this.back = null;
    else if (this.hold === null) {
      turn.settle();
      // left alone, its facing goes back to the camera, upright (to whichever of its faces is nearer), setting off
      // and arriving at rest
      if (!this.back && !turn.busy && (Math.abs(this.aimTo.yaw) > 1e-4 || Math.abs(this.aimTo.pitch) > 1e-4))
        this.back = { y0: this.aimTo.yaw, p0: this.aimTo.pitch, y1: Math.round(this.aimTo.yaw / Math.PI) * Math.PI, p: 0 };
    }
    if (this.back) {
      const b = this.back;
      b.p = Math.min(1, b.p + dt / T.aimBack);
      const e = b.p * b.p * b.p * (b.p * (6 * b.p - 15) + 10);
      this.aimTo.yaw = b.y0 + (b.y1 - b.y0) * e; this.aimTo.pitch = b.p0 * (1 - e);
      // there: the half turns it went by are the turn's own (the same axis: nothing is seen)
      if (b.p >= 1) { turn.shift(b.y1); this.aimTo.yaw = 0; this.aimAt.yaw -= b.y1; this.back = null; }
    }
    const kg = 1 - Math.exp(-dt / T.hand);
    this.aimAt.yaw += (this.aimTo.yaw - this.aimAt.yaw) * kg; this.aimAt.pitch += (this.aimTo.pitch - this.aimAt.pitch) * kg;
    if (turn.busy || this.back) this.dwelt = 0; else this.dwelt += dt;
    if (!handled && !turn.busy && !this.back && this.hold === null && (this.dwelt > T.dwell || (this.dwelt > T.dwell / 2 && a.beat > T.beatTurn))) {
      turn.made++;
      if (turn.made % TURN_TUNE.swoopEvery === 0) {
        const nth = turn.made / TURN_TUNE.swoopEvery;
        turn.swoop(nth % 2 ? 1 : -1, a.beat > T.beatTurn || nth % 2 === 0);
      } else turn.flip(this.dwelt > T.dwell ? 'dwell' : 'beat');
    }
    turn.step(dt);
    this.angle = this.hold ?? turn.shown + this.aimAt.yaw;
    // it banks as it spins: the axis it turns about leans over, about the line to the camera (up stays square to
    // that line, so across, up and front stay square to each other whatever the lean). Then the gimbal's outer ring:
    // that axis and the line to the camera both tipped about the level line across the view; the turn and the
    // facing's yaw are round the tipped axis
    const axis = (this.hold === null ? up.clone().applyAxisAngle(this.front, turn.lean) : up.clone()).applyAxisAngle(this.across, -this.aimAt.pitch);
    const N = this.front.clone().applyAxisAngle(this.across, -this.aimAt.pitch).applyAxisAngle(axis, this.angle);
    this.panel.N.copy(N);
    this.panel.V.copy(axis);
    this.panel.U.crossVectors(axis, N).normalize();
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
    // the drawing of this frame, if one is due (a few a second: between them the last is held)
    this.pencil.update(renderer, this.copy, this.clock, size.x, size.y);
    u.uPencil!.value = this.pencil.texture;
    u.uFps!.value = this.pencil.fps;
    u.uAll!.value = this.all ? 1 : 0;
    (u.uRes!.value as THREE.Vector2).copy(size);
    u.uDpr!.value = renderer.getPixelRatio();
    const auto = renderer.autoClear;
    renderer.autoClear = false;
    renderer.setRenderTarget(null);
    renderer.render(this.quadScene, this.cam);
    renderer.autoClear = auto;
  }
}
