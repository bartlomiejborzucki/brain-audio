<script lang="ts">
  import { Heart, Info, Play, AudioLines } from '@lucide/svelte';
  import { api } from '../lib/api';
  import { clock, quality } from '../lib/format';
  import { player } from '../lib/player.svelte';
  import { toasts } from '../lib/toast.svelte';
  import type { Track } from '../lib/types';
  import Cover from './Cover.svelte';
  import Stars from './Stars.svelte';
  import TagChips from './TagChips.svelte';

  let { track, onplay, ondetails, meta }: { track: Track; onplay: () => void; ondetails: () => void; meta?: string } = $props();
  const isCurrent = $derived(player.current?.id === track.id);

  async function rate(stars: number | null) {
    try {
      await api.rate(track.id, { stars });
    } catch (e) {
      toasts.error(e);
    }
  }
  async function fav(e: MouseEvent) {
    e.stopPropagation();
    try {
      await api.rate(track.id, { favorite: !track.favorite });
    } catch (err) {
      toasts.error(err);
    }
  }
</script>

<div class="row" class:current={isCurrent}>
  <button type="button" class="main" onclick={onplay} aria-label="Odtwórz {track.title}">
    <div class="cover-wrap">
      <Cover {track} size={52} />
      <span class="overlay">
        {#if isCurrent && player.playing}<AudioLines size={20} />{:else}<Play size={20} fill="currentColor" />{/if}
      </span>
    </div>
    <div class="text">
      <div class="title">
        {track.title}
        {#if track.lossless}<span class="badge">HQ</span>{/if}
      </div>
      <div class="sub">
        {track.artist ?? track.genre ?? track.format}
        {#if meta}<span class="dot">·</span>{meta}{/if}
      </div>
      <div class="tags"><TagChips tags={track.tags} max={2} /></div>
    </div>
  </button>
  <div class="side">
    <div class="stars"><Stars value={track.stars} onchange={rate} size={15} /></div>
    <span class="dur">{track.duration ? clock(track.duration) : quality(track)}</span>
    <button type="button" class="icon-btn" class:fav={track.favorite} aria-label="Ulubione" aria-pressed={track.favorite} onclick={fav}>
      <Heart size={20} fill={track.favorite ? 'currentColor' : 'none'} />
    </button>
    <button type="button" class="icon-btn" aria-label="Szczegóły" onclick={(e) => { e.stopPropagation(); ondetails(); }}>
      <Info size={20} />
    </button>
  </div>
</div>

<style>
  .row {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px;
    border-radius: 14px;
    background: var(--card);
    border: 1px solid transparent;
    content-visibility: auto;
    contain-intrinsic-size: auto 72px;
  }
  .row:hover {
    border-color: var(--line);
  }
  .row.current {
    border-color: color-mix(in srgb, var(--accent) 60%, transparent);
  }
  .main {
    flex: 1;
    min-width: 0;
    display: flex;
    gap: 12px;
    align-items: center;
    text-align: left;
  }
  .cover-wrap {
    position: relative;
    border-radius: 8px;
    overflow: hidden;
  }
  .overlay {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    background: rgba(0, 0, 0, 0.45);
    opacity: 0;
    transition: opacity 0.15s;
  }
  .main:hover .overlay,
  .current .overlay {
    opacity: 1;
  }
  .text {
    min-width: 0;
  }
  .title {
    font-weight: 600;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .badge {
    font-size: 0.6rem;
    font-weight: 800;
    padding: 1px 4px;
    border-radius: 4px;
    background: var(--text);
    color: var(--bg);
    vertical-align: 2px;
    margin-left: 4px;
  }
  .sub {
    font-size: 0.8rem;
    color: var(--muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .dot {
    margin: 0 4px;
  }
  .tags {
    display: flex;
    gap: 4px;
    margin-top: 3px;
    min-height: 0;
  }
  .side {
    display: flex;
    align-items: center;
    gap: 2px;
  }
  .dur {
    font-size: 0.75rem;
    color: var(--muted);
    font-variant-numeric: tabular-nums;
    min-width: 42px;
    text-align: right;
    margin-right: 4px;
  }
  .fav {
    color: var(--heart);
  }
  @media (max-width: 560px) {
    .stars,
    .dur {
      display: none;
    }
  }
</style>
