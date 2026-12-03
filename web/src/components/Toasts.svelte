<script lang="ts">
  import { toasts } from '../lib/toast.svelte';
</script>

<div class="toasts" aria-live="polite">
  {#each toasts.items as t (t.id)}
    <button type="button" class="toast" class:error={t.kind === 'error'} onclick={() => toasts.dismiss(t.id)}>{t.text}</button>
  {/each}
</div>

<style>
  .toasts {
    position: fixed;
    left: 50%;
    bottom: calc(96px + env(safe-area-inset-bottom));
    transform: translateX(-50%);
    display: flex;
    flex-direction: column;
    gap: 8px;
    z-index: 1000;
    width: min(440px, calc(100vw - 32px));
  }
  .toast {
    background: #2a2238;
    color: var(--text);
    padding: 12px 16px;
    border-radius: 12px;
    box-shadow: 0 10px 30px rgba(0, 0, 0, 0.4);
    text-align: left;
    border: 1px solid var(--line);
  }
  .toast.error {
    background: #4a1a26;
    border-color: #7a2a3c;
  }
</style>
