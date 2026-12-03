<script lang="ts">
  import { ArrowLeft, Database, FolderTree, HardDrive, Tags, Users as UsersIcon } from '@lucide/svelte';
  import { router } from '../lib/router.svelte';
  import Backups from './Backups.svelte';
  import LibraryAdmin from './LibraryAdmin.svelte';
  import ScanAdmin from './ScanAdmin.svelte';
  import TagsAdmin from './TagsAdmin.svelte';
  import Users from './Users.svelte';

  const TABS = [
    { key: 'library', label: 'Grupy i listy', icon: FolderTree },
    { key: 'users', label: 'Użytkownicy', icon: UsersIcon },
    { key: 'scan', label: 'Biblioteka', icon: HardDrive },
    { key: 'tags', label: 'Tagi', icon: Tags },
    { key: 'backups', label: 'Kopie zapasowe', icon: Database },
  ] as const;

  const tab = $derived(router.path.split('/')[2] || 'library');
</script>

<div class="admin">
  <header>
    <button type="button" class="icon-btn" aria-label="Wróć" onclick={() => router.go('/')}><ArrowLeft size={24} /></button>
    <h1>Panel administratora</h1>
  </header>
  <nav>
    {#each TABS as t (t.key)}
      <button type="button" class:on={tab === t.key} onclick={() => router.go(`/admin/${t.key}`)}>
        <t.icon size={18} />{t.label}
      </button>
    {/each}
  </nav>
  <main>
    {#if tab === 'users'}<Users />
    {:else if tab === 'scan'}<ScanAdmin />
    {:else if tab === 'tags'}<TagsAdmin />
    {:else if tab === 'backups'}<Backups />
    {:else}<LibraryAdmin />{/if}
  </main>
</div>

<style>
  .admin {
    max-width: 1100px;
    margin: 0 auto;
    padding: calc(12px + env(safe-area-inset-top)) 20px calc(120px + env(safe-area-inset-bottom));
  }
  header {
    display: flex;
    align-items: center;
    gap: 12px;
  }
  h1 {
    font-size: 1.7rem;
    margin: 12px 0;
  }
  nav {
    display: flex;
    gap: 8px;
    overflow-x: auto;
    scrollbar-width: none;
    margin-bottom: 22px;
    padding-bottom: 4px;
  }
  nav button {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 10px 16px;
    border-radius: 12px;
    background: var(--card);
    white-space: nowrap;
    color: var(--muted);
    font-weight: 600;
  }
  nav button.on {
    background: #fff;
    color: #120d1d;
  }
  main :global(.card) {
    background: var(--panel);
    border: 1px solid var(--line);
    border-radius: 18px;
    padding: 18px;
    margin-bottom: 16px;
  }
  main :global(table) {
    width: 100%;
    border-collapse: collapse;
  }
  main :global(th) {
    text-align: left;
    color: var(--muted);
    font-weight: 500;
    font-size: 0.85rem;
    padding: 8px;
  }
  main :global(td) {
    padding: 10px 8px;
    border-top: 1px solid var(--line);
    vertical-align: middle;
  }
  main :global(.row-actions) {
    display: flex;
    gap: 6px;
    justify-content: flex-end;
    flex-wrap: wrap;
  }
  main :global(.toolbar) {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    margin-bottom: 14px;
    flex-wrap: wrap;
  }
  main :global(.toolbar h2) {
    margin: 0;
    font-size: 1.3rem;
  }
  main :global(.form-grid) {
    display: grid;
    gap: 12px;
  }
  main :global(.form-grid label),
  :global(dialog .field) {
    display: flex;
    flex-direction: column;
    gap: 6px;
    font-size: 0.85rem;
    color: var(--muted);
  }
</style>
