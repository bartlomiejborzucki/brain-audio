<script lang="ts">
  import {
    ChevronDown, Heart, ListMusic, Pause, Play, Repeat1, Repeat, RotateCcw, SkipBack, SkipForward, Volume1, Volume2, VolumeX, X,
  } from '@lucide/svelte';
  import { api } from '../lib/api';
  import { clock, quality } from '../lib/format';
  import { player } from '../lib/player.svelte';
  import { router } from '../lib/router.svelte';
  import { toasts } from '../lib/toast.svelte';
  import type { Track } from '../lib/types';
  import Cover from './Cover.svelte';
  import Seek from './Seek.svelte';
  import Stars from './Stars.svelte';
  import SvgIcon from './SvgIcon.svelte';
  import TagChips from './TagChips.svelte';
  import TileArt from './TileArt.svelte';
  import TimerSelect from './TimerSelect.svelte';

  let { ondetails }: { ondetails: (t: Track) => void } = $props();
  let showQueue = $state(false);

  const t = $derived(player.current);
  const src = $derived(player.source);
  const bigClock = $derived(player.remaining !== null ? clock(player.remaining) : clock(player.sessionElapsed));
  const status = $derived(
    player.sessionFinished
      ? 'Sesja zakończona'
      : player.buffering
        ? 'Wczytywanie…'
        : player.playing
          ? player.mode === 'infinite'
            ? `Słuchasz · ${src?.label ?? ''}`
            : 'Do końca sesji'
          : 'Wstrzymano',
  );

  function close() {
    router.popOverlay();
    player.expanded = false;
  }

  const rate = (stars: number | null) => t && api.rate(t.id, { stars }).catch(toasts.error.bind(toasts));
  const fav = () => t && api.rate(t.id, { favorite: !t.favorite }).catch(toasts.error.bind(toasts));

  function onKey(e: KeyboardEvent) {
    if ((e.target as HTMLElement)?.closest('input, select, textarea, dialog')) return;
    if (e.code === 'Space') {
      e.preventDefault();
      player.toggle();
    } else if (e.code === 'ArrowRight' && e.shiftKey) player.next();
    else if (e.code === 'ArrowLeft' && e.shiftKey) player.prev();
    else if (e.code === 'ArrowRight') player.seek(player.position + 10);
    else if (e.code === 'ArrowLeft') player.seek(player.position - 10);
    else if (e.code === 'Escape' && !showQueue) close();
  }
</script>

<svelte:window onkeydown={onKey} />

<div class="player" role="dialog" aria-label="Odtwarzacz">
  <div class="bg">
    {#if src}<TileArt bgImage={src.bgImage} gradient={src.gradient} seed={src.seed} />{/if}
    <div class="shade"></div>
  </div>

  <header>
    <button type="button" class="icon-btn" aria-label="Zwiń odtwarzacz" onclick={close}><ChevronDown size={28} /></button>
    {#if src}
      <div class="source">
        <SvgIcon svg={src.iconSvg} size={20} />
        <span>{src.label}</span>
        {#if src.sublabel}<span class="muted">· {src.sublabel}</span>{/if}
      </div>
    {/if}
    <div class="spacer"></div>
    <button type="button" class="icon-btn" class:active={showQueue} aria-label="Kolejka" onclick={() => (showQueue = !showQueue)}>
      <ListMusic size={24} />
    </button>
  </header>

  <main>
    <div class="status">{status}</div>
    <div class="clock" class:dim={!player.playing}>{bigClock}</div>
    <div class="mode">
      <TimerSelect />
      {#if player.sessionElapsed > 0}
        <button type="button" class="icon-btn ghost" aria-label="Zeruj licznik" title="Zeruj licznik" onclick={() => player.resetSession()}>
          <RotateCcw size={18} />
        </button>
      {/if}
    </div>
  </main>

  <footer>
    <div class="track">
      {#if t}
        <Cover track={t} size={112} radius={12} />
        <div class="meta">
          <div class="title">{t.title}</div>
          <div class="artist">{[t.artist, t.album].filter(Boolean).join(' — ') || t.format}</div>
          <div class="chips">
            <span class="q" class:hq={t.lossless}>{t.lossless ? 'BEZSTRATNY' : t.format} · {quality(t)}</span>
            <TagChips tags={t.tags} max={2} />
            <button type="button" class="details" onclick={() => ondetails(t)}>+ SZCZEGÓŁY</button>
          </div>
          <div class="rate">
            <Stars value={t.stars} onchange={rate} size={20} />
            <button type="button" class="icon-btn" class:fav={t.favorite} aria-label="Ulubione" aria-pressed={t.favorite} onclick={fav}>
              <Heart size={24} fill={t.favorite ? 'currentColor' : 'none'} />
            </button>
          </div>
        </div>
      {/if}
    </div>

    <div class="controls">
      <div class="buttons">
        <button type="button" class="icon-btn" class:active={player.repeatOne} aria-label="Powtarzaj utwór" aria-pressed={player.repeatOne}
          onclick={() => (player.repeatOne = !player.repeatOne)}>
          {#if player.repeatOne}<Repeat1 size={22} />{:else}<Repeat size={22} />{/if}
        </button>
        <button type="button" class="icon-btn" aria-label="Poprzedni" onclick={() => player.prev()}><SkipBack size={30} fill="currentColor" /></button>
        <button type="button" class="play" aria-label={player.playing ? 'Pauza' : 'Odtwarzaj'} onclick={() => player.toggle()}>
          {#if player.playing}<Pause size={34} fill="currentColor" />{:else}<Play size={34} fill="currentColor" />{/if}
        </button>
        <button type="button" class="icon-btn" aria-label="Następny" onclick={() => player.next()}><SkipForward size={30} fill="currentColor" /></button>
        <span class="placeholder"></span>
      </div>
      <Seek />
    </div>

    <div class="volume">
      <button type="button" class="icon-btn" aria-label="Wycisz" onclick={() => player.toggleMute()}>
        {#if player.muted || player.volume === 0}<VolumeX size={22} />{:else if player.volume < 0.5}<Volume1 size={22} />{:else}<Volume2 size={22} />{/if}
      </button>
      <input type="range" min="0" max="1" step="0.01" value={player.muted ? 0 : player.volume} aria-label="Głośność"
        style:--p="{(player.muted ? 0 : player.volume) * 100}%"
        oninput={(e) => player.setVolume(Number(e.currentTarget.value))} />
    </div>
  </footer>

  {#if showQueue}
    <aside class="queue">
      <header>
        <h3>Kolejka</h3>
        <span class="muted">{player.sourceTotal} w źródle</span>
        <button type="button" class="icon-btn" aria-label="Zamknij kolejkę" onclick={() => (showQueue = false)}><X size={20} /></button>
      </header>
      <ol>
        {#each player.queue as q, i (q.id + ':' + i)}
          {#if i >= player.index - 3}
            <li class:now={i === player.index} class:past={i < player.index}>
              <button type="button" onclick={() => player.jump(i)}>
                <Cover track={q} size={40} radius={6} />
                <span class="qt"><b>{q.title}</b><small>{q.artist ?? q.genre ?? ''}</small></span>
                <span class="qs">{q.stars ? '★'.repeat(q.stars) : ''}</span>
              </button>
            </li>
          {/if}
        {/each}
      </ol>
    </aside>
  {/if}
</div>

<style>
  .player {
    position: fixed;
    inset: 0;
    z-index: 100;
    display: grid;
    grid-template-rows: auto 1fr auto;
    color: #fff;
    overflow: hidden;
    animation: rise 0.22s ease-out;
  }
  @keyframes rise {
    from {
      transform: translateY(24px);
      opacity: 0;
    }
  }
  .bg {
    position: absolute;
    inset: 0;
    z-index: -1;
    background: #0b0812;
  }
  .shade {
    position: absolute;
    inset: 0;
    background:
      radial-gradient(ellipse at center, rgba(10, 6, 18, 0.35), rgba(10, 6, 18, 0.8)),
      linear-gradient(to bottom, rgba(10, 6, 18, 0.3), rgba(10, 6, 18, 0.75));
  }
  header {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: calc(14px + env(safe-area-inset-top)) 20px 0;
  }
  .source {
    display: inline-flex;
    align-items: center;
    gap: 10px;
    padding: 10px 16px;
    border-radius: 12px;
    background: rgba(20, 16, 30, 0.5);
    border: 1px solid rgba(255, 255, 255, 0.14);
    backdrop-filter: blur(10px);
    font-size: 1.05rem;
    max-width: 60vw;
    white-space: nowrap;
    overflow: hidden;
  }
  .spacer {
    flex: 1;
  }
  main {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 12px;
    padding: 0 16px;
  }
  .status {
    text-transform: uppercase;
    letter-spacing: 0.08em;
    font-weight: 700;
    font-size: 1.05rem;
    color: rgba(255, 255, 255, 0.75);
    text-align: center;
  }
  .clock {
    font-size: clamp(5rem, 18vw, 12rem);
    font-weight: 600;
    line-height: 1;
    font-variant-numeric: tabular-nums;
    letter-spacing: -0.02em;
    text-shadow: 0 6px 40px rgba(0, 0, 0, 0.35);
    transition: opacity 0.3s;
  }
  .clock.dim {
    opacity: 0.7;
  }
  .mode {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-top: 12px;
  }
  .ghost {
    color: rgba(255, 255, 255, 0.7);
  }
  footer {
    display: grid;
    grid-template-columns: 1fr minmax(280px, 520px) 1fr;
    align-items: end;
    gap: 24px;
    padding: 0 28px calc(24px + env(safe-area-inset-bottom));
  }
  .track {
    display: flex;
    gap: 18px;
    align-items: flex-end;
    min-width: 0;
  }
  .meta {
    min-width: 0;
  }
  .title {
    font-size: 1.45rem;
    font-weight: 700;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .artist {
    color: rgba(255, 255, 255, 0.8);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    align-items: center;
    margin: 8px 0 4px;
  }
  .q {
    font-size: 0.68rem;
    font-weight: 700;
    padding: 2px 8px;
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.14);
  }
  .q.hq {
    background: #fff;
    color: #120d1d;
  }
  .details {
    font-size: 0.68rem;
    font-weight: 700;
    padding: 2px 9px;
    border-radius: 999px;
    border: 1px solid rgba(255, 255, 255, 0.4);
  }
  .rate {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .fav {
    color: var(--heart);
  }
  .controls {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 12px;
  }
  .buttons {
    display: flex;
    align-items: center;
    gap: 22px;
  }
  .placeholder {
    width: 40px;
  }
  .play {
    width: 80px;
    height: 80px;
    border-radius: 50%;
    background: #fff;
    color: #120d1d;
    display: grid;
    place-items: center;
    box-shadow: 0 10px 40px rgba(0, 0, 0, 0.35);
    transition: transform 0.12s;
  }
  .play:active {
    transform: scale(0.95);
  }
  .active {
    color: var(--accent);
  }
  .volume {
    display: flex;
    align-items: center;
    gap: 8px;
    justify-content: flex-end;
    padding-bottom: 8px;
  }
  .volume input {
    width: min(180px, 100%);
  }
  .queue {
    position: absolute;
    top: 0;
    right: 0;
    bottom: 0;
    width: min(400px, 100vw);
    background: rgba(18, 13, 29, 0.92);
    backdrop-filter: blur(20px);
    border-left: 1px solid rgba(255, 255, 255, 0.1);
    display: flex;
    flex-direction: column;
    animation: slide 0.18s ease-out;
  }
  @keyframes slide {
    from {
      transform: translateX(30px);
      opacity: 0;
    }
  }
  .queue header {
    padding: calc(16px + env(safe-area-inset-top)) 16px 12px 20px;
  }
  .queue h3 {
    margin: 0;
    flex: 1;
  }
  .queue ol {
    list-style: none;
    margin: 0;
    padding: 0 10px 20px;
    overflow: auto;
  }
  .queue li button {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    padding: 6px;
    border-radius: 10px;
    text-align: left;
  }
  .queue li button:hover {
    background: rgba(255, 255, 255, 0.07);
  }
  .queue li.now button {
    background: rgba(255, 255, 255, 0.12);
  }
  .queue li.past {
    opacity: 0.5;
  }
  .qt {
    display: flex;
    flex-direction: column;
    min-width: 0;
    flex: 1;
  }
  .qt b,
  .qt small {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .qt small {
    color: rgba(255, 255, 255, 0.6);
  }
  .qs {
    color: var(--star);
    font-size: 0.7rem;
  }

  @media (max-width: 900px) {
    footer {
      grid-template-columns: 1fr;
      gap: 18px;
    }
    .track {
      align-items: center;
    }
    .volume {
      display: none;
    }
    .controls {
      order: 2;
    }
  }
  @media (max-width: 560px) {
    .track :global(.cover) {
      width: 72px !important;
      height: 72px !important;
    }
    .title {
      font-size: 1.15rem;
    }
    .buttons {
      gap: 14px;
    }
    .play {
      width: 68px;
      height: 68px;
    }
  }
</style>
