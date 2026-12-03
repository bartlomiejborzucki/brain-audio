import type { Track } from './types';

/**
 * Shared reactive track objects: every API response is merged into one proxy per id,
 * so rating a track in one place updates it everywhere it is displayed.
 */
const store: Record<number, Track> = $state({});

export function intern(t: Partial<Track> & { id: number }): Track {
  const existing = store[t.id];
  if (existing) {
    Object.assign(existing, t);
    return existing;
  }
  store[t.id] = t as Track;
  return store[t.id];
}

export function internAll(list: Track[]): Track[] {
  return list.map(intern);
}
