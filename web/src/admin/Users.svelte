<script lang="ts">
  import { KeyRound, Plus, Shield, Trash2, UserX, UserCheck } from '@lucide/svelte';
  import Modal from '../components/Modal.svelte';
  import { del, get, patch, post } from '../lib/api';
  import { date } from '../lib/format';
  import { session } from '../lib/session.svelte';
  import { toasts } from '../lib/toast.svelte';

  interface AdminUser {
    id: number;
    username: string;
    role: 'admin' | 'user';
    disabled: boolean;
    createdAt: number;
    lastSeen: number | null;
    plays: number;
  }

  let users = $state<AdminUser[]>([]);
  let creating = $state(false);
  let form = $state({ username: '', password: '', role: 'user' as 'admin' | 'user' });
  let resetFor = $state<AdminUser | null>(null);
  let newPassword = $state('');

  async function load() {
    try {
      users = (await get<{ users: AdminUser[] }>('/api/admin/users')).users;
    } catch (e) {
      toasts.error(e);
    }
  }
  load();

  async function create(e: SubmitEvent) {
    e.preventDefault();
    try {
      await post('/api/admin/users', form);
      toasts.show(`Utworzono użytkownika ${form.username}`);
      form = { username: '', password: '', role: 'user' };
      creating = false;
      await load();
    } catch (err) {
      toasts.error(err);
    }
  }

  async function update(u: AdminUser, body: Partial<{ role: string; disabled: boolean; password: string }>) {
    try {
      await patch(`/api/admin/users/${u.id}`, body);
      await load();
      return true;
    } catch (err) {
      toasts.error(err);
      return false;
    }
  }

  async function remove(u: AdminUser) {
    if (!confirm(`Usunąć użytkownika „${u.username}”? Jego oceny, ulubione i historia zostaną usunięte.`)) return;
    try {
      await del(`/api/admin/users/${u.id}`);
      await load();
    } catch (err) {
      toasts.error(err);
    }
  }

  async function resetPassword(e: SubmitEvent) {
    e.preventDefault();
    if (!resetFor) return;
    if (await update(resetFor, { password: newPassword })) {
      toasts.show('Hasło zmienione');
      resetFor = null;
      newPassword = '';
    }
  }
</script>

<div class="card">
  <div class="toolbar">
    <h2>Użytkownicy</h2>
    <button type="button" class="btn primary" onclick={() => (creating = true)}><Plus size={18} />Dodaj użytkownika</button>
  </div>
  <div class="scroll-x">
    <table>
      <thead><tr><th>Nazwa</th><th>Rola</th><th>Ostatnio słuchał</th><th>Odtworzeń</th><th></th></tr></thead>
      <tbody>
        {#each users as u (u.id)}
          <tr class:disabled={u.disabled}>
            <td><strong>{u.username}</strong>{#if u.id === session.user?.id} <span class="muted">(Ty)</span>{/if}{#if u.disabled} <span class="pill">zablokowany</span>{/if}</td>
            <td>{u.role === 'admin' ? 'Administrator' : 'Użytkownik'}</td>
            <td class="muted">{u.lastSeen ? date(u.lastSeen) : '—'}</td>
            <td>{u.plays}</td>
            <td>
              <div class="row-actions">
                <button type="button" class="btn small" title="Zmień rolę" onclick={() => update(u, { role: u.role === 'admin' ? 'user' : 'admin' })}>
                  <Shield size={15} />{u.role === 'admin' ? 'Odbierz admina' : 'Nadaj admina'}
                </button>
                <button type="button" class="btn small" onclick={() => (resetFor = u)}><KeyRound size={15} />Hasło</button>
                {#if u.id !== session.user?.id}
                  <button type="button" class="btn small" onclick={() => update(u, { disabled: !u.disabled })}>
                    {#if u.disabled}<UserCheck size={15} />Odblokuj{:else}<UserX size={15} />Zablokuj{/if}
                  </button>
                  <button type="button" class="btn small danger" aria-label="Usuń" onclick={() => remove(u)}><Trash2 size={15} /></button>
                {/if}
              </div>
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
</div>

{#if creating}
  <Modal title="Nowy użytkownik" onclose={() => (creating = false)}>
    <form class="form" onsubmit={create}>
      <label class="field">Nazwa użytkownika<input bind:value={form.username} required minlength="2" maxlength="40" autocomplete="off" /></label>
      <label class="field">Hasło (min. 8 znaków)<input type="password" bind:value={form.password} required minlength="8" autocomplete="new-password" /></label>
      <label class="field">Rola
        <select bind:value={form.role}><option value="user">Użytkownik</option><option value="admin">Administrator</option></select>
      </label>
      <button type="submit" class="btn primary">Utwórz</button>
    </form>
  </Modal>
{/if}

{#if resetFor}
  <Modal title="Nowe hasło dla {resetFor.username}" onclose={() => (resetFor = null)}>
    <form class="form" onsubmit={resetPassword}>
      <label class="field">Nowe hasło (min. 8 znaków)<input type="password" bind:value={newPassword} required minlength="8" autocomplete="new-password" /></label>
      <p class="muted">Użytkownik zostanie wylogowany ze wszystkich urządzeń.</p>
      <button type="submit" class="btn primary">Zapisz</button>
    </form>
  </Modal>
{/if}

<style>
  .scroll-x {
    overflow-x: auto;
  }
  tr.disabled td {
    opacity: 0.6;
  }
  .pill {
    font-size: 0.7rem;
    padding: 2px 8px;
    border-radius: 999px;
    background: #4a1a26;
    margin-left: 6px;
  }
  .form {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }
</style>
