export interface Candidate {
  id: number;
  stars: number | null;
  favorite: boolean;
  lastPlayed: number | null;
}

/** Weight per star rating; unrated tracks sit at a neutral 1. */
export const STAR_WEIGHTS: Record<number, number> = { 1: 0.05, 2: 0.4, 3: 1, 4: 2, 5: 4 };
export const UNRATED_WEIGHT = 1;
export const FAVORITE_BOOST = 1.5;
export const RECENT_PENALTY = 0.1;
export const RECENT_WINDOW_MS = 2 * 60 * 60 * 1000;

export function weightOf(c: Candidate, now: number): number {
  let w = c.stars ? (STAR_WEIGHTS[c.stars] ?? UNRATED_WEIGHT) : UNRATED_WEIGHT;
  if (c.favorite) w *= FAVORITE_BOOST;
  if (c.lastPlayed !== null && now - c.lastPlayed < RECENT_WINDOW_MS) w *= RECENT_PENALTY;
  return w;
}

/**
 * Weighted random sampling without replacement (Efraimidis–Spirakis A-Res).
 * Each item gets key = ln(u) / w and the k largest keys win, so the probability
 * of being picked first is proportional to its weight. Log form avoids underflow.
 */
export function weightedSample<T extends Candidate>(
  items: readonly T[],
  k: number,
  now = Date.now(),
  rand: () => number = Math.random,
): T[] {
  if (k <= 0 || items.length === 0) return [];
  const keyed = items.map((item) => {
    const w = weightOf(item, now);
    const u = rand() || Number.MIN_VALUE;
    return { item, key: Math.log(u) / w };
  });
  keyed.sort((a, b) => b.key - a.key);
  return keyed.slice(0, k).map((x) => x.item);
}
