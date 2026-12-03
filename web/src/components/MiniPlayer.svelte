<script lang="ts">
  import { Infinity as InfinityIcon, Pause, Play, SkipForward, Timer } from '@lucide/svelte';
  import { clock } from '../lib/format';
  import { player } from '../lib/player.svelte';
  import { router } from '../lib/router.svelte';
  import Cover from './Cover.svelte';

  function open() {
    player.expanded = true;
    router.pushOverlay(() => (player.expanded = false));
  }
  const timerText = $derived(player.remaining !== null ? clock(player.remaining) : clock(player.sessionElapsed));
  const progress = $derived(player.duration ? (player.position / player.duration) * 100 : 0);
</script>

{#if player.current}
  {@const t = player.current}
  <div class="mini">
    <div class="bar" style:width="{progress}%"></div>
    <button type="button" class="info" onclick={open} aria-label="Otwórz odtwarzacz">
      <Cover track={t} size={48} />
      <div class="text">
        <div class="title">{t.title}</div>
        <div class="sub">{t.artist ?? player.source?.label ?? ''}</div>
      </div>
    </button>
    <div class="right">
      <button type="button" class="timer" onclick={open}>
        {#if player.mode === 'infinite'}<InfinityIcon size={16} />{:else}<Timer size={16} />{/if}
        <span>{timerText}</span>
      </button>
      <button type="button" class="icon-btn big" aria-label={player.playing ? 'Pauza' : 'Odtwarzaj'} onclick={() => player.toggle()}>
        {#if player.playing}<Pause size={26} fill="currentColor" />{:else}<Play size={26} fill="currentColor" />{/if}
      </button>
      <button type="button" class="icon-btn next" aria-label="Następny" onclick={() => player.next()}><SkipForward size={22} /></button>
    </div>
  </div>
{/if}

<style>
  .mini {
    position: fixed;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 50;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 10px 16px calc(10px + env(safe-area-inset-bottom));
    background: color-mix(in srgb, var(--panel) 88%, transparent);
    backdrop-filter: blur(18px);
    border-top: 1px solid var(--line);
  }
  .bar {
    position: absolute;
    top: -1px;
    left: 0;
    height: 2px;
    background: var(--accent);
    transition: width 0.25s linear;
  }
  .info {
    display: flex;
    align-items: center;
    gap: 12px;
    min-width: 0;
    flex: 1;
    text-align: left;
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
  .sub {
    color: var(--muted);
    font-size: 0.85rem;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .right {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .timer {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 8px 12px;
    border-radius: 10px;
    background: var(--card);
    font-variant-numeric: tabular-nums;
    font-size: 1.05rem;
  }
  .big {
    width: 48px;
    height: 48px;
  }
  @media (max-width: 480px) {
    .next {
      display: none;
    }
  }
</style>
