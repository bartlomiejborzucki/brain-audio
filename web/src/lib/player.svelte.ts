import { api } from './api';
import { toasts } from './toast.svelte';
import type { Track } from './types';

export interface PlaySource {
  /** Queue source understood by /api/queue, e.g. "list:3", "groupfav:1", "favorites", "tag:4". */
  key: string;
  label: string;
  sublabel?: string;
  listId: number | null;
  iconSvg?: string | null;
  gradient?: string | null;
  bgImage?: string | null;
  seed: number;
}

export type TimerMode = 'infinite' | number; // number = minutes

const FADE_SECONDS = 10;
const PRELOAD_BEFORE_END = 30;
const QUEUE_BATCH = 30;
const MIN_REPORT_SECONDS = 5;

/** MIME type incl. codec, so canPlayType answers precisely (audio/mp4 alone says "maybe" for ALAC too). */
export function playableType(t: Track): string {
  const codec = (t.codec ?? '').toLowerCase();
  if (t.mime === 'audio/mp4') {
    if (codec.includes('alac')) return 'audio/mp4; codecs="alac"';
    if (codec.includes('flac')) return 'audio/mp4; codecs="flac"';
    if (codec.includes('opus')) return 'audio/mp4; codecs="opus"';
    if (codec.includes('ac-3') || codec.includes('ac3')) return 'audio/mp4; codecs="ac-3"';
    return 'audio/mp4; codecs="mp4a.40.2"';
  }
  if (t.mime === 'audio/ogg') {
    if (codec.includes('opus')) return 'audio/ogg; codecs="opus"';
    if (codec.includes('flac')) return 'audio/ogg; codecs="flac"';
    return 'audio/ogg; codecs="vorbis"';
  }
  if (t.mime === 'audio/webm') return codec.includes('vorbis') ? 'audio/webm; codecs="vorbis"' : 'audio/webm; codecs="opus"';
  if (t.mime === 'audio/wav') return codec.includes('pcm') || !codec ? 'audio/wav; codecs="1"' : 'audio/wav';
  return t.mime;
}

function load<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(`ba:${key}`);
    return v === null ? fallback : (JSON.parse(v) as T);
  } catch {
    return fallback;
  }
}
function save(key: string, value: unknown) {
  try {
    localStorage.setItem(`ba:${key}`, JSON.stringify(value));
  } catch {
    /* storage unavailable */
  }
}

/**
 * Playback engine: two <audio> elements (current + preloaded next) for near-gapless
 * transitions, a rating-weighted queue fetched from the server, a session timer
 * (count-up "infinite" or countdown with fade-out) and Media Session integration.
 */
class Player {
  queue = $state<Track[]>([]);
  index = $state(-1);
  source = $state<PlaySource | null>(null);
  sourceTotal = $state(0);
  playing = $state(false);
  buffering = $state(false);
  position = $state(0);
  duration = $state(0);
  volume = $state(load('volume', 0.8));
  muted = $state(false);
  repeatOne = $state(false);
  expanded = $state(false);

  mode = $state<TimerMode>(load<TimerMode>('mode', 'infinite'));
  sessionElapsed = $state(0);
  sessionFinished = $state(false);

  current = $derived(this.index >= 0 ? (this.queue[this.index] ?? null) : null);
  remaining = $derived(this.mode === 'infinite' ? null : Math.max(0, this.mode * 60 - this.sessionElapsed));

  private els: [HTMLAudioElement, HTMLAudioElement] | null = null;
  private active = 0;
  private preloadedId: number | null = null;
  private listened = 0;
  private lastTick = 0;
  private ticker: number | null = null;
  private fading = false;
  private errorStreak = 0;
  private fetching = false;
  private reportedFor: number | null = null;
  /** Bumped on every start(); async results from an older session are dropped. */
  private generation = 0;
  private playable = new Map<string, boolean>();
  private warnedFormats = new Set<string>();

  private get audio(): HTMLAudioElement {
    return this.ensure()[this.active];
  }
  private get spare(): HTMLAudioElement {
    return this.ensure()[1 - this.active];
  }

  private ensure(): [HTMLAudioElement, HTMLAudioElement] {
    if (this.els) return this.els;
    const make = (idx: number) => {
      const a = new Audio();
      a.preload = 'auto';
      a.addEventListener('timeupdate', () => idx === this.active && this.onTime());
      a.addEventListener('durationchange', () => {
        if (idx === this.active && Number.isFinite(a.duration)) this.duration = a.duration;
      });
      a.addEventListener('playing', () => {
        if (idx !== this.active) return;
        this.playing = true;
        this.buffering = false;
        this.errorStreak = 0;
        this.startTicker();
      });
      a.addEventListener('pause', () => {
        if (idx !== this.active) return;
        this.playing = false;
        this.stopTicker();
      });
      a.addEventListener('waiting', () => idx === this.active && (this.buffering = true));
      a.addEventListener('ended', () => idx === this.active && this.onEnded());
      a.addEventListener('error', () => {
        if (idx === this.active && a.src) this.onError();
        if (idx !== this.active) this.preloadedId = null;
      });
      return a;
    };
    this.els = [make(0), make(1)];
    this.applyVolume();
    this.setupMediaSession();
    return this.els;
  }

  // ---------- public API ----------

  /** Starts a new session from a source (list tile, favorites...). */
  async start(source: PlaySource, first?: Track) {
    this.ensure();
    this.reportListened();
    const gen = ++this.generation;
    this.source = source;
    this.sessionFinished = false;
    this.queue = first ? [first] : [];
    this.index = first ? 0 : -1;
    if (first) void this.loadCurrent(true);
    try {
      const r = await api.queue(source.key, QUEUE_BATCH, first ? [first.id] : []);
      if (gen !== this.generation) return;
      this.sourceTotal = r.total;
      const extra = this.playableOnly(first ? r.tracks.filter((t) => t.id !== first.id) : r.tracks);
      this.queue = [...this.queue, ...extra];
      if (!first) {
        if (this.queue.length === 0) {
          toasts.show(r.total ? 'Brak utworów w formacie obsługiwanym przez tę przeglądarkę' : 'Ta lista nie ma jeszcze utworów');
          return;
        }
        this.index = 0;
        await this.loadCurrent(true);
      }
    } catch (err) {
      toasts.error(err);
    }
  }

  toggle() {
    if (!this.current) return;
    if (this.audio.paused) this.resume();
    else this.audio.pause();
  }

  resume() {
    if (!this.current) return;
    if (this.sessionFinished) {
      this.sessionFinished = false;
      this.sessionElapsed = 0;
    }
    if (!this.audio.src) {
      void this.loadCurrent(true);
      return;
    }
    this.audio.play().catch((err) => {
      if (err?.name !== 'AbortError') toasts.error(err);
    });
  }

  pause() {
    this.audio.pause();
  }

  async next(auto = false) {
    if (!this.queue.length) return;
    this.reportListened();
    if (this.index + 1 >= this.queue.length) await this.refill();
    if (this.index + 1 >= this.queue.length) {
      if (!auto) toasts.show('Koniec kolejki');
      this.audio.pause();
      return;
    }
    this.index++;
    await this.loadCurrent(true);
    void this.maybeRefill();
  }

  async prev() {
    if (this.audio.currentTime > 3 || this.index <= 0) {
      this.seek(0);
      return;
    }
    this.reportListened();
    this.index--;
    await this.loadCurrent(true);
  }

  async jump(i: number) {
    if (i < 0 || i >= this.queue.length) return;
    this.reportListened();
    this.index = i;
    await this.loadCurrent(true);
    void this.maybeRefill();
  }

  seek(seconds: number) {
    if (!this.current) return;
    this.audio.currentTime = Math.max(0, Math.min(seconds, this.duration || seconds));
    this.position = this.audio.currentTime;
  }

  setVolume(v: number) {
    this.volume = Math.max(0, Math.min(1, v));
    this.muted = false;
    save('volume', this.volume);
    this.applyVolume();
  }

  toggleMute() {
    this.muted = !this.muted;
    this.applyVolume();
  }

  setMode(mode: TimerMode) {
    this.mode = mode;
    save('mode', mode);
    this.sessionElapsed = 0;
    this.sessionFinished = false;
    this.fading = false;
    this.applyVolume();
  }

  resetSession() {
    this.sessionElapsed = 0;
    this.sessionFinished = false;
  }

  // ---------- internals ----------

  private applyVolume(factor = 1) {
    if (!this.els) return;
    const v = this.muted ? 0 : this.volume * factor;
    // Perceptual curve: squared volume feels linear to the ear.
    for (const a of this.els) a.volume = Math.max(0, Math.min(1, v * v));
  }

  private async loadCurrent(autoplay: boolean) {
    const t = this.current;
    if (!t) return;
    if (!this.canPlay(t)) {
      this.playableOnly([t]);
      setTimeout(() => void this.next(true), 100);
      return;
    }
    this.listened = 0;
    this.reportedFor = null;
    this.position = 0;
    this.duration = t.duration ?? 0;
    const old = this.audio;
    if (this.preloadedId === t.id) {
      this.active = 1 - this.active;
      old.pause();
      old.removeAttribute('src');
      old.load();
    } else {
      old.src = `/api/tracks/${t.id}/stream`;
    }
    this.preloadedId = null;
    this.applyVolume();
    this.updateMediaSession();
    if (autoplay) {
      this.buffering = true;
      try {
        await this.audio.play();
      } catch (err) {
        this.buffering = false;
        const name = (err as Error)?.name;
        if (name === 'NotAllowedError') this.playing = false;
        else if (name !== 'AbortError') this.onError();
      }
    }
  }

  canPlay(t: Track): boolean {
    const type = playableType(t);
    let ok = this.playable.get(type);
    if (ok === undefined) {
      ok = this.ensure()[0].canPlayType(type) !== '';
      this.playable.set(type, ok);
    }
    return ok;
  }

  /** Drops tracks the browser cannot decode (e.g. ALAC/AIFF outside Safari), reporting each format once. */
  private playableOnly(tracks: Track[]): Track[] {
    const ok = tracks.filter((t) => this.canPlay(t));
    for (const t of tracks) {
      if (ok.includes(t)) continue;
      const key = `${t.format}/${t.codec}`;
      if (!this.warnedFormats.has(key)) {
        this.warnedFormats.add(key);
        toasts.show(`Ta przeglądarka nie odtwarza ${t.codec ?? t.format} (${t.format}) — takie utwory są pomijane`, 'error', 6000);
      }
    }
    return ok;
  }

  private onTime() {
    const a = this.audio;
    this.position = a.currentTime;
    if (Number.isFinite(a.duration)) this.duration = a.duration;
    // Preload next track shortly before the end for a seamless transition.
    const next = this.queue[this.index + 1];
    if (next && this.preloadedId !== next.id && this.duration && this.duration - a.currentTime < PRELOAD_BEFORE_END && this.canPlay(next)) {
      this.preloadedId = next.id;
      this.spare.src = `/api/tracks/${next.id}/stream`;
      this.spare.load();
    }
    if ('mediaSession' in navigator && this.duration && Number.isFinite(this.duration)) {
      try {
        navigator.mediaSession.setPositionState({ duration: this.duration, position: Math.min(a.currentTime, this.duration), playbackRate: 1 });
      } catch {
        /* ignore */
      }
    }
  }

  private onEnded() {
    this.errorStreak = 0;
    if (this.repeatOne) {
      this.reportListened();
      this.listened = 0;
      this.audio.currentTime = 0;
      void this.audio.play();
      return;
    }
    void this.next(true);
  }

  private onError() {
    this.buffering = false;
    this.errorStreak++;
    if (this.errorStreak > 5) {
      toasts.show('Nie udało się odtworzyć kilku utworów z rzędu — zatrzymuję', 'error');
      this.playing = false;
      return;
    }
    toasts.show(`Nie można odtworzyć: ${this.current?.title ?? ''}`, 'error');
    setTimeout(() => void this.next(true), 800);
  }

  private startTicker() {
    if (this.ticker !== null) return;
    this.lastTick = performance.now();
    this.ticker = window.setInterval(() => this.tick(), 250);
  }

  private stopTicker() {
    if (this.ticker !== null) clearInterval(this.ticker);
    this.ticker = null;
  }

  private tick() {
    const now = performance.now();
    const dt = (now - this.lastTick) / 1000;
    this.lastTick = now;
    if (!this.playing || dt > 5) return;
    this.sessionElapsed += dt;
    this.listened += dt;
    if (this.listened >= 30 && this.reportedFor !== this.current?.id) {
      // Count as played early so the anti-repeat logic sees it even if the tab dies.
      this.reportListened(false);
    }
    const rem = this.remaining;
    if (rem === null) return;
    if (rem <= FADE_SECONDS && rem > 0) {
      this.fading = true;
      this.applyVolume(rem / FADE_SECONDS);
    } else if (rem <= 0) {
      this.audio.pause();
      this.fading = false;
      this.sessionFinished = true;
      this.applyVolume();
      toasts.show('Sesja zakończona');
    }
  }

  private reportListened(final = true) {
    const t = this.current;
    if (!t) return;
    const seconds = Math.round(this.listened);
    if (this.reportedFor === t.id) {
      if (final) this.listened = 0;
      return;
    }
    if (seconds >= MIN_REPORT_SECONDS) {
      this.reportedFor = t.id;
      api.play(t.id, this.source?.listId ?? null, seconds).catch(() => {});
    }
    if (final) this.listened = 0;
  }

  private async maybeRefill() {
    if (this.queue.length - this.index <= 5) await this.refill();
  }

  private async refill() {
    if (!this.source || this.fetching) return;
    this.fetching = true;
    const gen = this.generation;
    try {
      const r = await api.queue(this.source.key, QUEUE_BATCH, this.queue.map((t) => t.id));
      if (gen !== this.generation) return;
      this.sourceTotal = r.total;
      // Cap memory: keep a window of history behind the current track.
      const drop = Math.max(0, this.index - 100);
      this.queue = [...this.queue.slice(drop), ...this.playableOnly(r.tracks)];
      this.index -= drop;
    } catch {
      /* offline: keep current queue */
    } finally {
      this.fetching = false;
    }
  }

  private setupMediaSession() {
    if (!('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    const handlers: [MediaSessionAction, MediaSessionActionHandler][] = [
      ['play', () => this.resume()],
      ['pause', () => this.pause()],
      ['nexttrack', () => void this.next()],
      ['previoustrack', () => void this.prev()],
      ['seekto', (d) => d.seekTime !== undefined && this.seek(d.seekTime)],
      ['seekforward', (d) => this.seek(this.position + (d.seekOffset ?? 15))],
      ['seekbackward', (d) => this.seek(this.position - (d.seekOffset ?? 15))],
    ];
    for (const [action, fn] of handlers) {
      try {
        ms.setActionHandler(action, fn);
      } catch {
        /* unsupported action */
      }
    }
  }

  private updateMediaSession() {
    const t = this.current;
    if (!t || !('mediaSession' in navigator)) return;
    navigator.mediaSession.metadata = new MediaMetadata({
      title: t.title,
      artist: t.artist ?? '',
      album: this.source?.label ?? t.album ?? '',
      artwork: [{ src: t.cover, sizes: '512x512' }],
    });
  }
}

export const player = new Player();
