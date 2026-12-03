<script lang="ts">
  import DirNode from './DirNode.svelte';

  let { selected = $bindable() }: { selected: string[] } = $props();

  function toggle(path: string) {
    if (selected.includes(path)) selected = selected.filter((p) => p !== path);
    else selected = [...selected.filter((p) => !p.startsWith(path + '/')), path].sort();
  }
</script>

<div class="dirs">
  <DirNode path="" name="(cały katalog muzyki)" {selected} {toggle} depth={0} startOpen />
</div>
{#if selected.length}
  <div class="chosen">
    {#each selected as p (p)}
      <button type="button" class="chip" onclick={() => toggle(p)} title="Usuń">{p || '/'} ✕</button>
    {/each}
  </div>
{:else}
  <p class="muted small">Zaznacz jeden lub więcej katalogów. Podkatalogi są dołączane automatycznie.</p>
{/if}

<style>
  .dirs {
    max-height: 280px;
    overflow: auto;
    border: 1px solid var(--line);
    border-radius: 12px;
    padding: 6px;
    background: var(--bg);
  }
  .chosen {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-top: 10px;
  }
  .chip {
    font-size: 0.8rem;
    padding: 4px 10px;
    border-radius: 999px;
    background: var(--card);
    border: 1px solid var(--line);
  }
  .small {
    font-size: 0.8rem;
  }
</style>
