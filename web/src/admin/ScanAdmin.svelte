<script lang="ts">
  import { RefreshCw } from '@lucide/svelte';
  import { get, post } from '../lib/api';
  import { bytes, date, hours } from '../lib/format';
  import { toasts } from '../lib/toast.svelte';

  interface Status {
    running: boolean;
    startedAt: number | null;
    finishedAt: number | null;
    phase: string;
    filesSeen: number;
    toRead: number;
    read: number;
    added: number;
    updated: number;
    missing: number;
    purged: number;
    errors: number;
    lastError: string | null;
    durationMs: number | null;
  }
  interface Stats {
    tracks: number;
    duration: number;
    size: number;
    lossless: number;
    errors: number;
    missing: number;
    users: number;
    plays: number;
    musicDir: string;
  }

  let status = $state<Status | null>(null);
  let stats = $state<Stats | null>(null);

  async function refresh() {
    try {
      [status, stats] = await Promise.all([
        get<{ status: Status }>('/api/admin/scan').then((r) => r.status),
        get<Stats>('/api/admin/stats'),
      ]);
    } catch (e) {
      toasts.error(e);
    }
  }

  $effect(() => {
    void refresh();
    const t = setInterval(() => status?.running && refresh(), 1000);
    return () => clearInterval(t);
  });

  async function scan() {
    status = (await post<{ status: Status }>('/api/admin/scan')).status;
    setTimeout(refresh, 300);
  }

  const PHASES: Record<string, string> = { walking: 'Przeglądanie katalogów', reading: 'Czytanie metadanych', finishing: 'Kończenie', idle: 'Bezczynny' };
</script>

{#if stats}
  <div class="stats">
    <div class="card"><b>{stats.tracks}</b><span>utworów</span></div>
    <div class="card"><b>{hours(stats.duration)}</b><span>muzyki</span></div>
    <div class="card"><b>{bytes(stats.size)}</b><span>na dysku</span></div>
    <div class="card"><b>{stats.lossless}</b><span>bezstratnych</span></div>
    <div class="card"><b>{stats.users}</b><span>użytkowników</span></div>
    <div class="card"><b>{stats.plays}</b><span>odtworzeń</span></div>
  </div>
{/if}

<div class="card">
  <div class="toolbar">
    <h2>Skanowanie biblioteki</h2>
    <button type="button" class="btn primary" disabled={status?.running} onclick={scan}>
      <RefreshCw size={18} class={status?.running ? 'spin' : ''} />{status?.running ? 'Skanowanie…' : 'Skanuj teraz'}
    </button>
  </div>
  {#if stats}<p class="muted">Katalog muzyki w kontenerze: <code>{stats.musicDir}</code></p>{/if}
  {#if status}
    {#if status.running}
      <p>{PHASES[status.phase] ?? status.phase}: {status.filesSeen} plików, przeczytano {status.read} / {status.toRead}</p>
      <progress max={status.toRead || 1} value={status.read}></progress>
    {:else if status.finishedAt}
      <ul>
        <li>Ostatni skan: {date(status.finishedAt)} ({((status.durationMs ?? 0) / 1000).toFixed(1)} s)</li>
        <li>Plików audio: {status.filesSeen} · nowe: {status.added} · zmienione: {status.updated} · zniknęły: {status.missing} · usunięte z bazy: {status.purged}</li>
        {#if status.errors}<li class="err">Błędy: {status.errors}{status.lastError ? ` — ostatni: ${status.lastError}` : ''}</li>{/if}
      </ul>
    {/if}
  {/if}
  {#if stats && (stats.missing || stats.errors)}
    <p class="muted">Niedostępne pliki: {stats.missing} (oceny są zachowywane 30 dni) · nieczytelne: {stats.errors}</p>
  {/if}
  <p class="muted">Skan działa przyrostowo (tylko nowe i zmienione pliki) przy starcie i co <code>SCAN_INTERVAL_MIN</code> minut. Pomijane są katalogi ukryte oraz systemowe Synology (<code>@eaDir</code>, <code>#recycle</code>).</p>
</div>

<style>
  .stats {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
    gap: 12px;
    margin-bottom: 4px;
  }
  .stats .card {
    display: flex;
    flex-direction: column;
    padding: 14px 16px;
  }
  .stats b {
    font-size: 1.4rem;
  }
  .stats span {
    color: var(--muted);
    font-size: 0.85rem;
  }
  progress {
    width: 100%;
    accent-color: var(--accent);
  }
  ul {
    padding-left: 18px;
  }
  .err {
    color: #ff8a9a;
    word-break: break-word;
  }
  code {
    background: var(--card);
    padding: 1px 6px;
    border-radius: 6px;
  }
  :global(.spin) {
    animation: spin 1s linear infinite;
  }
  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }
</style>
