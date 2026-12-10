// How the Take On Me panel turns (render/portal.ts). Founder, 2026-12-10: "I think the key in the music video is
// eventually rotation. Like, swooping continuous rotation.... so some injection of that would be cool. Static hold off
// frame could do that (sort of a logical extension of tap flip)". So the turn is an angle with a speed, not steps:
//  - a flip (a tap, or a dwell while it roams) goes to the next face ahead (a face: a multiple of π, front or back);
//  - a swoop (every third turn it makes by itself) goes one and a half or two and a half turns, banking and sweeping
//    out to the side as it goes;
//  - held (a still press off the frame), it spins up, faster the longer it is held;
//  - let go, it coasts, slowing, and lands on the next face ahead.
// Every move starts at the speed it is at (a cubic Hermite from the current angle and speed to a face, at rest there):
// no jolt anywhere, a tap during a spin carries it on, and nothing swaps in a frame ("no booleans in motion"). How
// far it banks follows its speed. Pure numbers: tests/turn.test.ts.

export const TURN_TUNE = {
  /** seconds: a half turn; a swoop of one and a half turns, of two and a half */
  flip: 1.15, swoop: 3.3, swoopLong: 4.4,
  /** every so many turns it makes by itself, a swoop */
  swoopEvery: 3,
  /** held: rad/s² it spins up by, rad/s at most (the two worlds change places twice a turn: faster is a strobe) */
  accel: 5, maxSpin: 10,
  /** let go: seconds its spin takes to fall by e; under this speed (rad/s) it lands on a face */
  coast: 1.5, land: 3.2,
  /** radians it banks at most (a swoop's middle, a full spin) */
  lean: 0.3,
};

type Tween = { from: number; to: number; m0: number; dur: number; p: number; swoop: number };

export class Turn {
  /** radians round up; rad/s */
  theta = 0;
  omega = 0;
  /** radians the axis it turns about leans over (it banks: about the line to the camera), and a swoop's sweep to the
   *  side (−1..1, 0 at both ends) */
  lean = 0;
  arc = 0;
  /** what set it going last */
  cause: 'tap' | 'dwell' | 'beat' | 'swoop' | 'hold' | '' = '';
  /** turns it has made by itself (every TURN_TUNE.swoopEvery-th is a swoop) */
  made = 0;
  private tw: Tween | null = null;
  private held = 0;
  private queued = false;

  /** turning now (a move under way, held or coasting) */
  get busy(): boolean { return !!this.tw || this.held !== 0 || Math.abs(this.omega) > 1e-3; }

  /** the next face (a multiple of π) ahead of `th` going `dir`, at least `gap` radians off */
  static face(th: number, dir: number, gap = 1e-3): number {
    return dir >= 0 ? Math.ceil((th + gap) / Math.PI) * Math.PI : Math.floor((th - gap) / Math.PI) * Math.PI;
  }

  /** a move from where it is, at its speed, to `to`, at rest there, over `dur` seconds */
  private go(to: number, dur: number, swoop = 0): void {
    this.tw = { from: this.theta, to, m0: this.omega * dur, dur, p: 0, swoop };
  }

  /** half round to the next face (a tap, or its own dwell); during a move, the next after it */
  flip(cause: 'tap' | 'dwell' | 'beat' = 'tap'): void {
    if (this.held) return;
    if (this.tw) { this.queued = true; return; }
    const dir = this.omega !== 0 ? Math.sign(this.omega) : 1;
    // moving, at least the face after the one it is coasting into (a tap adds a turn)
    this.go(Turn.face(this.theta, dir, this.omega !== 0 ? 0.6 : 1e-3), TURN_TUNE.flip);
    this.cause = cause;
  }

  /** one and a half turns (or two and a half), leaning; `dir` ±1 */
  swoop(dir: number, long = false): void {
    if (this.held || this.tw) return;
    const k = long ? 5 : 3;
    this.go(Turn.face(this.theta, dir) + Math.sign(dir) * (k - 1) * Math.PI, long ? TURN_TUNE.swoopLong : TURN_TUNE.swoop, Math.sign(dir));
    this.cause = 'swoop';
  }

  /** a still press: spin up, `sign` ±1 the way */
  hold(sign: number): void {
    this.held = sign >= 0 ? 1 : -1;
    this.tw = null; this.queued = false;
    this.cause = 'hold';
  }
  /** the press let go: it coasts and lands */
  release(): void { this.held = 0; }
  get holding(): boolean { return this.held !== 0; }

  step(dt: number): void {
    const T = TURN_TUNE;
    let swoopLean = 0, arc = 0;
    if (this.held) {
      this.omega = Math.max(-T.maxSpin, Math.min(T.maxSpin, this.omega + this.held * T.accel * dt));
      this.theta += this.omega * dt;
    } else if (this.tw) {
      const w = this.tw;
      w.p = Math.min(1, w.p + dt / w.dur);
      const s = w.p, s2 = s * s, s3 = s2 * s;
      // cubic Hermite: from (from, m0) to (to, 0)
      const d = w.to - w.from;
      this.theta = w.from + (s3 - 2 * s2 + s) * w.m0 + (3 * s2 - 2 * s3) * d;
      this.omega = ((3 * s2 - 4 * s + 1) * w.m0 + (6 * s - 6 * s2) * d) / w.dur;
      if (w.swoop) { swoopLean = Math.sin(Math.PI * s) * w.swoop; arc = Math.sin(Math.PI * s) * w.swoop; }
      if (w.p >= 1) {
        this.theta = w.to; this.omega = 0; this.tw = null;
        if (this.queued) { this.queued = false; this.flip(this.cause === 'tap' ? 'tap' : 'dwell'); }
      }
    } else if (this.omega !== 0) {
      // coasting: it slows; under the landing speed it goes to the next face ahead, from its speed (a Hermite that
      // never turns back: its time at least the distance over the speed, at most three times)
      this.omega *= Math.exp(-dt / T.coast);
      this.theta += this.omega * dt;
      const sp = Math.abs(this.omega);
      if (sp < T.land) {
        const dir = Math.sign(this.omega);
        let to = Turn.face(this.theta, dir);
        if (Math.abs(to - this.theta) < sp * 0.12) to += dir * Math.PI;
        const dist = Math.abs(to - this.theta);
        this.go(to, Math.min(2.4, Math.max(0.25, (2 * dist) / Math.max(sp, 1e-3))));
      }
    }
    // the lean follows the speed (and a swoop's middle); the sweep, a swoop's
    const spin = Math.tanh(this.omega / 6);
    const want = T.lean * (swoopLean !== 0 ? swoopLean * 0.7 + spin * 0.3 : spin);
    const k = 1 - Math.exp(-dt / 0.25);
    this.lean += (want - this.lean) * k;
    this.arc += (arc - this.arc) * k;
  }
}
