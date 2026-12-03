/** Preset palettes for tiles; keys are stored in the DB (no arbitrary CSS from users). */
export interface Palette {
  label: string;
  colors: [string, string, string];
  bg: string;
}

export const PALETTES: Record<string, Palette> = {
  aurora: { label: 'Zorza', colors: ['#ff4fa3', '#9b5cff', '#3a1c71'], bg: '#160b2a' },
  ocean: { label: 'Ocean', colors: ['#5ec8ff', '#2d6bff', '#0b2a8a'], bg: '#06123a' },
  sunset: { label: 'Zachód', colors: ['#ffb347', '#ff5e62', '#7a1f5c'], bg: '#1d0b16' },
  forest: { label: 'Las', colors: ['#7cf2c0', '#2aa88a', '#123d3a'], bg: '#061614' },
  violet: { label: 'Fiolet', colors: ['#d38cff', '#8a3cff', '#3b1470'], bg: '#130827' },
  ember: { label: 'Żar', colors: ['#ffd36e', '#ff7a3d', '#8c1d1d'], bg: '#1a0a06' },
  midnight: { label: 'Północ', colors: ['#7aa2ff', '#4b3cff', '#1a1446'], bg: '#090a1f' },
  rose: { label: 'Róża', colors: ['#ffc2d9', '#ff6aa2', '#7d1747'], bg: '#1c0812' },
  teal: { label: 'Turkus', colors: ['#7ff6ff', '#21b8c8', '#0d4552'], bg: '#04161b' },
  gold: { label: 'Złoto', colors: ['#fff0a8', '#e0b54a', '#6b4a12'], bg: '#171006' },
  mint: { label: 'Mięta', colors: ['#d8ffd1', '#6fdc8c', '#1d5a3a'], bg: '#08170e' },
  slate: { label: 'Grafit', colors: ['#d7dbe8', '#7b84a3', '#2b3145'], bg: '#0e1017' },
};

export const PALETTE_KEYS = Object.keys(PALETTES);

/** Deterministic palette for items without one (by id). */
export function paletteFor(key: string | null | undefined, seed: number): Palette {
  if (key && PALETTES[key]) return PALETTES[key];
  return PALETTES[PALETTE_KEYS[seed % PALETTE_KEYS.length]];
}
