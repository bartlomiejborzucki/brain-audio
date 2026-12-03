<script lang="ts">
  import { X } from '@lucide/svelte';
  import type { Snippet } from 'svelte';

  let { title, onclose, children, wide = false }: { title: string; onclose: () => void; children: Snippet; wide?: boolean } = $props();
  let dialog: HTMLDialogElement;

  $effect(() => {
    dialog.showModal();
    return () => dialog.close();
  });
</script>

<dialog
  bind:this={dialog}
  class:wide
  onclose={onclose}
  onclick={(e) => {
    if (e.target === dialog) onclose();
  }}>
  <div class="inner">
    <header>
      <h2>{title}</h2>
      <button class="icon-btn" type="button" aria-label="Zamknij" onclick={onclose}><X size={20} /></button>
    </header>
    <div class="body">{@render children()}</div>
  </div>
</dialog>

<style>
  dialog {
    border: 1px solid var(--line);
    background: var(--panel);
    color: var(--text);
    border-radius: 18px;
    padding: 0;
    width: min(560px, calc(100vw - 24px));
    max-height: min(86vh, 900px);
  }
  dialog.wide {
    width: min(860px, calc(100vw - 24px));
  }
  dialog::backdrop {
    background: rgba(5, 3, 10, 0.65);
    backdrop-filter: blur(4px);
  }
  .inner {
    display: flex;
    flex-direction: column;
    max-height: inherit;
  }
  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 16px 18px 8px 22px;
  }
  h2 {
    margin: 0;
    font-size: 1.2rem;
  }
  .body {
    padding: 8px 22px 22px;
    overflow: auto;
  }
</style>
