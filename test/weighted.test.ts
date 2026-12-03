import { describe, expect, it } from 'vitest';
import { RECENT_WINDOW_MS, weightOf, weightedSample, type Candidate } from '../server/queue/weighted.ts';

const c = (id: number, stars: number | null, favorite = false, lastPlayed: number | null = null): Candidate => ({
  id,
  stars,
  favorite,
  lastPlayed,
});

describe('weightOf', () => {
  const now = Date.now();
  it('ranks by stars with unrated as neutral', () => {
    expect(weightOf(c(1, 5), now)).toBeGreaterThan(weightOf(c(2, 4), now));
    expect(weightOf(c(2, 4), now)).toBeGreaterThan(weightOf(c(3, null), now));
    expect(weightOf(c(3, null), now)).toBe(weightOf(c(4, 3), now));
    expect(weightOf(c(5, 1), now)).toBeLessThan(0.1);
  });
  it('boosts favorites and penalises recently played tracks', () => {
    expect(weightOf(c(1, 3, true), now)).toBeGreaterThan(weightOf(c(1, 3), now));
    expect(weightOf(c(1, 3, false, now - 1000), now)).toBeLessThan(weightOf(c(1, 3), now));
    expect(weightOf(c(1, 3, false, now - RECENT_WINDOW_MS - 1), now)).toBe(weightOf(c(1, 3), now));
  });
});

describe('weightedSample', () => {
  it('returns unique items, at most k', () => {
    const items = Array.from({ length: 50 }, (_, i) => c(i, (i % 5) + 1));
    const picked = weightedSample(items, 20);
    expect(picked).toHaveLength(20);
    expect(new Set(picked.map((p) => p.id)).size).toBe(20);
    expect(weightedSample(items, 500)).toHaveLength(50);
    expect(weightedSample([], 5)).toEqual([]);
  });

  it('picks loved tracks first far more often than disliked ones', () => {
    const items = [c(1, 5), c(2, 1), c(3, null)];
    const firsts = { 1: 0, 2: 0, 3: 0 } as Record<number, number>;
    for (let i = 0; i < 4000; i++) firsts[weightedSample(items, 1)[0].id]++;
    // Expected shares ≈ 4 : 0.05 : 1 → ~79% / ~1% / ~20%
    expect(firsts[1] / 4000).toBeGreaterThan(0.7);
    expect(firsts[2] / 4000).toBeLessThan(0.03);
    expect(firsts[3] / 4000).toBeGreaterThan(0.12);
  });
});
