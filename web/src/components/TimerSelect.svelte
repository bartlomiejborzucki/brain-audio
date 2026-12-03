<script lang="ts">
  import { Infinity as InfinityIcon, Timer } from '@lucide/svelte';
  import { player } from '../lib/player.svelte';

  const PRESETS = [15, 30, 45, 60, 90, 120];
  const value = $derived(player.mode === 'infinite' ? 'infinite' : String(player.mode));

  function change(e: Event) {
    const v = (e.currentTarget as HTMLSelectElement).value;
    if (v === 'custom') {
      const input = prompt('Długość sesji w minutach', '25');
      const n = input ? Number.parseInt(input, 10) : NaN;
      if (Number.isFinite(n) && n > 0 && n <= 24 * 60) player.setMode(n);
      (e.currentTarget as HTMLSelectElement).value = value;
      return;
    }
    player.setMode(v === 'infinite' ? 'infinite' : Number(v));
  }
</script>

<label class="pill">
  {#if player.mode === 'infinite'}<InfinityIcon size={20} />{:else}<Timer size={20} />{/if}
  <select {value} onchange={change} aria-label="Tryb licznika">
    <option value="infinite">Bez limitu</option>
    {#each PRESETS as m (m)}<option value={String(m)}>Timer {m} min</option>{/each}
    {#if player.mode !== 'infinite' && !PRESETS.includes(player.mode)}
      <option value={String(player.mode)}>Timer {player.mode} min</option>
    {/if}
    <option value="custom">Własny…</option>
  </select>
</label>

<style>
  .pill {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 10px 16px;
    border-radius: 12px;
    background: rgba(20, 16, 30, 0.55);
    border: 1px solid rgba(255, 255, 255, 0.14);
    backdrop-filter: blur(10px);
    cursor: pointer;
  }
  select {
    appearance: none;
    background: transparent;
    border: 0;
    color: inherit;
    font: inherit;
    font-size: 1.05rem;
    padding: 0 18px 0 0;
    cursor: pointer;
    background-image: linear-gradient(45deg, transparent 50%, currentColor 50%), linear-gradient(135deg, currentColor 50%, transparent 50%);
    background-position: calc(100% - 6px) 55%, calc(100% - 1px) 55%;
    background-size: 5px 5px;
    background-repeat: no-repeat;
  }
  select:focus {
    outline: none;
  }
  option {
    background: #1d1729;
  }
</style>
