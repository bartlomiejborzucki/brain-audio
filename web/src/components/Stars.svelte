<script lang="ts">
  import { Star } from '@lucide/svelte';

  let { value, onchange, size = 18 }: { value: number | null; onchange: (v: number | null) => void; size?: number } = $props();
  let hover = $state(0);
</script>

<div class="stars" role="group" aria-label="Ocena" onmouseleave={() => (hover = 0)}>
  {#each [1, 2, 3, 4, 5] as n (n)}
    {@const on = (hover || value || 0) >= n}
    <button
      type="button"
      class="star"
      class:on
      aria-pressed={value === n}
      aria-label="{n} / 5"
      title={value === n ? 'Kliknij ponownie, aby usunąć ocenę' : `${n} / 5`}
      onmouseenter={() => (hover = n)}
      onclick={(e) => {
        e.stopPropagation();
        onchange(value === n ? null : n);
      }}>
      <Star {size} fill={on ? 'currentColor' : 'none'} strokeWidth={1.75} />
    </button>
  {/each}
</div>

<style>
  .stars {
    display: inline-flex;
    gap: 1px;
  }
  .star {
    padding: 3px;
    color: var(--muted);
    border-radius: 6px;
  }
  .star.on {
    color: var(--star);
  }
  .star:hover {
    background: var(--hover);
  }
</style>
