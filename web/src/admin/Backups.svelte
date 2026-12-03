<script lang="ts">
  import { DatabaseBackup, Download } from '@lucide/svelte';
  import { get, post } from '../lib/api';
  import { bytes, date } from '../lib/format';
  import { toasts } from '../lib/toast.svelte';

  interface Backup {
    name: string;
    size: number;
    createdAt: number;
  }
  let backups = $state<Backup[]>([]);
  let dir = $state('');
  let busy = $state(false);

  async function load() {
    try {
      const r = await get<{ backups: Backup[]; dir: string }>('/api/admin/backups');
      backups = r.backups;
      dir = r.dir;
    } catch (e) {
      toasts.error(e);
    }
  }
  load();

  async function create() {
    busy = true;
    try {
      await post('/api/admin/backups');
      toasts.show('Kopia utworzona');
      await load();
    } catch (e) {
      toasts.error(e);
    } finally {
      busy = false;
    }
  }
</script>

<div class="card">
  <div class="toolbar">
    <h2>Kopie zapasowe bazy</h2>
    <button type="button" class="btn primary" disabled={busy} onclick={create}><DatabaseBackup size={18} />Utwórz kopię teraz</button>
  </div>
  <p class="muted">
    Kopia tworzona jest automatycznie raz na dobę (spójny snapshot <code>VACUUM INTO</code>, bez zatrzymywania aplikacji)
    w <code>{dir}</code>. Liczbę trzymanych kopii ustawia <code>BACKUP_KEEP</code>.
  </p>
  <table>
    <thead><tr><th>Plik</th><th>Data</th><th>Rozmiar</th><th></th></tr></thead>
    <tbody>
      {#each backups as b (b.name)}
        <tr>
          <td><code>{b.name}</code></td>
          <td>{date(b.createdAt)}</td>
          <td>{bytes(b.size)}</td>
          <td><div class="row-actions"><a class="btn small" href={`/api/admin/backups/${b.name}`} download><Download size={15} />Pobierz</a></div></td>
        </tr>
      {:else}
        <tr><td colspan="4" class="muted">Brak kopii.</td></tr>
      {/each}
    </tbody>
  </table>
  <h3>Przywracanie</h3>
  <ol class="muted">
    <li>Zatrzymaj kontener: <code>docker compose stop</code></li>
    <li>Podmień <code>config/db/brain-audio.sqlite</code> na wybraną kopię (usuń też pliki <code>-wal</code> i <code>-shm</code>).</li>
    <li>Uruchom ponownie: <code>docker compose start</code></li>
  </ol>
</div>

<style>
  code {
    background: var(--card);
    padding: 1px 6px;
    border-radius: 6px;
    word-break: break-all;
  }
  a.btn {
    text-decoration: none;
  }
</style>
