<script lang="ts">
  import { clock } from '../lib/format';
  import { player } from '../lib/player.svelte';

  let dragging = $state<number | null>(null);
  const pos = $derived(dragging ?? player.position);
  const max = $derived(player.duration || 0);
</script>

<div class="seek">
  <span class="t">{clock(pos)}</span>
  <input
    type="range"
    min="0"
    max={max || 1}
    step="0.1"
    value={pos}
    style:--p="{max ? (pos / max) * 100 : 0}%"
    aria-label="Pozycja utworu"
    disabled={!player.current}
    oninput={(e) => (dragging = Number(e.currentTarget.value))}
    onchange={(e) => {
      player.seek(Number(e.currentTarget.value));
      dragging = null;
    }} />
  <span class="t">{max ? clock(max) : '--:--'}</span>
</div>

<style>
  .seek {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
  }
  .t {
    font-size: 0.75rem;
    font-variant-numeric: tabular-nums;
    color: rgba(255, 255, 255, 0.75);
    min-width: 38px;
    text-align: center;
  }
  input {
    flex: 1;
  }
</style>
