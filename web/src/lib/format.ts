export function clock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const ss = String(sec).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

export function hours(totalSeconds: number): string {
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  return h > 0 ? `${h} h ${m} min` : `${m} min`;
}

export function bytes(n: number): string {
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  while (n >= 1024 && i < units.length - 1) {
    n /= 1024;
    i++;
  }
  return `${n.toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

export function date(ts: number): string {
  return new Date(ts).toLocaleString('pl-PL', { dateStyle: 'medium', timeStyle: 'short' });
}

export function quality(t: { lossless: boolean | null; sampleRate: number | null; bitDepth: number | null; bitrate: number | null; format: string }): string {
  if (t.lossless) {
    const sr = t.sampleRate ? `${+(t.sampleRate / 1000).toFixed(1)}` : '';
    return t.bitDepth ? `${t.bitDepth}/${sr} kHz` : `${sr} kHz`;
  }
  return t.bitrate ? `${Math.round(t.bitrate / 1000)} kbps` : t.format;
}

export function plural(n: number, one: string, few: string, many: string): string {
  if (n === 1) return one;
  const d = n % 10;
  const dd = n % 100;
  return d >= 2 && d <= 4 && (dd < 12 || dd > 14) ? few : many;
}
