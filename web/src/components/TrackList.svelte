<script lang="ts">
  import type { Track } from '../lib/types';
  import { ui } from '../lib/ui.svelte';
  import TrackRow from './TrackRow.svelte';

  type Loader = (offset: number, signal: AbortSignal) => Promise<{ total: number; tracks: Track[] }>;

  let {
    load,
    reloadKey,
    onplay,
    empty = 'Brak utworów',
  }: { load: Loader; reloadKey: string; onplay: (t: Track) => void; empty?: string } = $props();

  let tracks = $state<Track[]>([]);
  let total = $state(0);
  let loading = $state(false);
  let error = $state<string | null>(null);
  let sentinel = $state<HTMLElement>();
  let controller: AbortController | null = null;

  async function fetchMore(reset: boolean) {
    if (!reset && (loading || tracks.length >= total)) return;
    controller?.abort();
    controller = new AbortController();
    const signal = controller.signal;
    loading = true;
    error = null;
    try {
      const r = await load(reset ? 0 : tracks.length, signal);
      if (signal.aborted) return;
      total = r.total;
      tracks = reset ? r.tracks : [...tracks, ...r.tracks];
    } catch (e) {
      if ((e as Error).name !== 'AbortError') error = (e as Error).message;
    } finally {
      if (!signal.aborted) loading = false;
    }
  }

  $effect(() => {
    void reloadKey;
    tracks = [];
    total = 0;
    void fetchMore(true);
    return () => controller?.abort();
  });

  $effect(() => {
    if (!sentinel) return;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) void fetchMore(false);
    }, { rootMargin: '600px' });
    io.observe(sentinel);
    return () => io.disconnect();
  });
</script>

<div class="list">
  {#each tracks as t (t.id)}
    <TrackRow track={t} onplay={() => onplay(t)} ondetails={() => (ui.details = t)} />
  {/each}
  {#if error}
    <p class="msg error">{error}</p>
  {:else if !loading && tracks.length === 0}
    <p class="msg">{empty}</p>
  {/if}
  {#if loading}<p class="msg">Wczytywanie…</p>{/if}
  <div bind:this={sentinel} class="sentinel"></div>
</div>

<style>
  .list {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .msg {
    color: var(--muted);
    text-align: center;
    padding: 16px 0;
  }
  .error {
    color: #ff8a9a;
  }
  .sentinel {
    height: 1px;
  }
</style>
