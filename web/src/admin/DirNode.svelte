<script lang="ts">
  import { ChevronRight, Folder } from '@lucide/svelte';
  import { untrack } from 'svelte';
  import { get } from '../lib/api';
  import { toasts } from '../lib/toast.svelte';
  import DirNode from './DirNode.svelte';

  interface Dir {
    name: string;
    path: string;
    trackCount: number;
    hasChildren: boolean;
  }

  let {
    path,
    name,
    trackCount = null,
    hasChildren = true,
    selected,
    toggle,
    depth,
    startOpen = false,
  }: {
    path: string;
    name: string;
    trackCount?: number | null;
    hasChildren?: boolean;
    selected: string[];
    toggle: (p: string) => void;
    depth: number;
    startOpen?: boolean;
  } = $props();

  let open = $state(false);
  let children = $state<Dir[] | null>(null);

  async function expand() {
    open = !open;
    if (open && !children) {
      try {
        children = (await get<{ dirs: Dir[] }>(`/api/admin/dirs?path=${encodeURIComponent(path)}`)).dirs;
      } catch (e) {
        toasts.error(e);
        open = false;
      }
    }
  }
  if (untrack(() => startOpen)) void expand();

  const checked = $derived(selected.includes(path));
  const inherited = $derived(!checked && selected.some((p) => p === '' || path.startsWith(p + '/')));
</script>

<div class="node" style:padding-left="{depth * 18}px">
  <button type="button" class="exp" class:open aria-label="Rozwiń" onclick={expand} disabled={!hasChildren}>
    {#if hasChildren}<ChevronRight size={16} />{/if}
  </button>
  <label>
    <input type="checkbox" checked={checked || inherited} disabled={inherited} onchange={() => toggle(path)} />
    <Folder size={16} />
    <span class="name">{name}</span>
    {#if trackCount !== null}<span class="count">{trackCount}</span>{/if}
  </label>
</div>
{#if open && children}
  {#each children as c (c.path)}
    <DirNode path={c.path} name={c.name} trackCount={c.trackCount} hasChildren={c.hasChildren} {selected} {toggle} depth={depth + 1} />
  {:else}
    <div class="empty" style:padding-left="{(depth + 1) * 18 + 30}px">brak podkatalogów</div>
  {/each}
{/if}

<style>
  .node {
    display: flex;
    align-items: center;
    gap: 2px;
  }
  .exp {
    width: 26px;
    height: 26px;
    display: grid;
    place-items: center;
    border-radius: 6px;
    color: var(--muted);
    transition: transform 0.15s;
  }
  .exp.open {
    transform: rotate(90deg);
  }
  label {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 5px 8px;
    border-radius: 8px;
    flex: 1;
    min-width: 0;
    cursor: pointer;
    color: var(--text);
    font-size: 0.92rem;
  }
  label:hover {
    background: var(--hover);
  }
  input {
    width: 16px;
    height: 16px;
    padding: 0;
    accent-color: var(--accent);
  }
  .name {
    flex: 1;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .count {
    font-size: 0.75rem;
    color: var(--muted);
  }
  .empty {
    font-size: 0.8rem;
    color: var(--muted);
    padding: 4px 0;
  }
</style>
