import { describe, expect, it } from 'vitest';
import { drawingAt, PENCIL_TUNE } from '../src/render/pencil';

describe('the pencil\'s drawings', () => {
  it('a second holds as many drawings as its rate, each held as long as the next', () => {
    for (const [fps, shown] of [[12, 60], [8, 60], [12, 30], [24, 60]] as const) {
      const per = new Map<number, number>();
      for (let i = 0; i < shown; i++) { const n = drawingAt(i / shown, fps); per.set(n, (per.get(n) ?? 0) + 1); }
      expect(per.size).toBe(Math.min(fps, shown));
      // (8 a second into 60 frames: 7 or 8 frames each, never a drawing skipped or one held twice as long)
      const even = shown / Math.min(fps, shown);
      for (const held of per.values()) { expect(held).toBeGreaterThanOrEqual(Math.floor(even)); expect(held).toBeLessThanOrEqual(Math.ceil(even)); }
    }
  });
  it('never goes back, and a frame late is the same drawing', () => {
    let prev = -1;
    for (let i = 0; i < 600; i++) {
      const t = i / 60 + (i % 7) * 0.0009, n = drawingAt(t, PENCIL_TUNE.fps);
      expect(n).toBeGreaterThanOrEqual(prev);
      expect(n - prev).toBeLessThanOrEqual(1);
      prev = n;
    }
  });
  it('its marks sit inside what the video\'s stills measured: paper not white, lead not black', () => {
    const luma = (c: number[]) => 0.299 * c[0]! + 0.587 * c[1]! + 0.114 * c[2]!;
    const paper = luma(PENCIL_TUNE.paper), lead = luma(PENCIL_TUNE.lead);
    // (the stills: the darkest marks 0.47 of the paper; a mark here is at most 0.94 of the way to the lead)
    const darkest = (paper + (lead - paper) * 0.94) / paper;
    expect(paper).toBeLessThan(0.9);
    expect(darkest).toBeGreaterThan(0.25);
    expect(darkest).toBeLessThan(0.5);
    // lavender: the paper bluer than it is red
    expect(PENCIL_TUNE.paper[2]!).toBeGreaterThan(PENCIL_TUNE.paper[0]! + 0.08);
  });
});
