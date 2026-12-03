<script lang="ts">
  import type { Tag } from '../lib/types';

  let { tags, max = 3 }: { tags: Tag[]; max?: number } = $props();
</script>

{#each tags.slice(0, max) as tag (tag.id)}
  <span class="chip" style:--c={tag.color ?? '#8b7bb8'}>{tag.name}</span>
{/each}
{#if tags.length > max}<span class="more">+{tags.length - max}</span>{/if}

<style>
  .chip {
    display: inline-block;
    font-size: 0.68rem;
    font-weight: 600;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    padding: 2px 8px;
    border-radius: 999px;
    border: 1px solid color-mix(in srgb, var(--c) 60%, transparent);
    color: color-mix(in srgb, var(--c) 70%, white);
    background: color-mix(in srgb, var(--c) 18%, transparent);
    white-space: nowrap;
  }
  .more {
    font-size: 0.7rem;
    color: var(--muted);
  }
</style>
