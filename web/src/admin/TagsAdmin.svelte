<script lang="ts">
  import { Plus, Trash2 } from '@lucide/svelte';
  import { api, del, patch } from '../lib/api';
  import { toasts } from '../lib/toast.svelte';
  import type { Tag } from '../lib/types';

  let tags = $state<Tag[]>([]);
  let newName = $state('');
  let newColor = $state('#8b7bb8');

  async function load() {
    try {
      tags = (await api.tags()).tags;
    } catch (e) {
      toasts.error(e);
    }
  }
  load();

  async function create(e: SubmitEvent) {
    e.preventDefault();
    try {
      await api.createTag(newName.trim(), newColor);
      newName = '';
      await load();
    } catch (err) {
      toasts.error(err);
    }
  }

  async function save(t: Tag, body: { name?: string; color?: string }) {
    try {
      await patch(`/api/admin/tags/${t.id}`, body);
      await load();
    } catch (err) {
      toasts.error(err);
      await load();
    }
  }

  async function remove(t: Tag) {
    if (!confirm(`Usunąć tag „${t.name}” z ${t.count ?? 0} utworów?`)) return;
    await del(`/api/admin/tags/${t.id}`).catch(toasts.error.bind(toasts));
    await load();
  }
</script>

<div class="card">
  <div class="toolbar"><h2>Tagi</h2></div>
  <form class="new" onsubmit={create}>
    <input type="color" bind:value={newColor} aria-label="Kolor" />
    <input placeholder="Nowy tag, np. Acoustic" bind:value={newName} required maxlength="40" />
    <button type="submit" class="btn primary"><Plus size={18} />Dodaj</button>
  </form>
  <table>
    <thead><tr><th>Kolor</th><th>Nazwa</th><th>Utworów</th><th></th></tr></thead>
    <tbody>
      {#each tags as t (t.id)}
        <tr>
          <td><input type="color" value={t.color ?? '#8b7bb8'} aria-label="Kolor tagu {t.name}" onchange={(e) => save(t, { color: e.currentTarget.value })} /></td>
          <td><input value={t.name} maxlength="40" aria-label="Nazwa tagu" onchange={(e) => e.currentTarget.value.trim() && save(t, { name: e.currentTarget.value.trim() })} /></td>
          <td>{t.count}</td>
          <td><div class="row-actions"><button type="button" class="btn small danger" aria-label="Usuń tag" onclick={() => remove(t)}><Trash2 size={15} /></button></div></td>
        </tr>
      {:else}
        <tr><td colspan="4" class="muted">Brak tagów. Użytkownicy mogą je dodawać w szczegółach utworu.</td></tr>
      {/each}
    </tbody>
  </table>
</div>

<style>
  .new {
    display: flex;
    gap: 8px;
    margin-bottom: 16px;
  }
  .new input:not([type='color']) {
    flex: 1;
  }
  input[type='color'] {
    width: 44px;
    height: 40px;
    padding: 4px;
  }
</style>
