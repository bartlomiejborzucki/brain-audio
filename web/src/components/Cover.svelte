<script lang="ts">
  import { paletteFor } from '../lib/gradients';
  import type { Track } from '../lib/types';

  let { track, size = 56, radius = 8 }: { track: Track; size?: number; radius?: number } = $props();
  let failed = $state(false);
  const pal = $derived(paletteFor(null, track.id));
  $effect(() => {
    void track.cover;
    failed = false;
  });
</script>

<div class="cover" style:width="{size}px" style:height="{size}px" style:border-radius="{radius}px"
  style:background="linear-gradient(135deg, {pal.colors[0]}, {pal.colors[2]})">
  {#if !failed}
    <img src={track.cover} alt="" loading="lazy" decoding="async" onerror={() => (failed = true)} />
  {:else}
    <span>{track.title.slice(0, 1).toUpperCase()}</span>
  {/if}
</div>

<style>
  .cover {
    flex: none;
    overflow: hidden;
    display: grid;
    place-items: center;
    color: rgba(255, 255, 255, 0.85);
    font-weight: 700;
  }
  img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }
</style>
