<script lang="ts">
  import { ArrowDown, ArrowUp, GripVertical, Pencil, Plus, Trash2 } from '@lucide/svelte';
  import SvgIcon from '../components/SvgIcon.svelte';
  import TileArt from '../components/TileArt.svelte';
  import { api, del, post } from '../lib/api';
  import { plural } from '../lib/format';
  import { toasts } from '../lib/toast.svelte';
  import type { Group, List } from '../lib/types';
  import ItemEditor from './ItemEditor.svelte';

  let groups = $state<Group[]>([]);
  let editing = $state<{ kind: 'group' | 'list'; id?: number; groupId?: number } | null>(null);
  let drag = $state<{ kind: 'group' | 'list'; id: number; groupId?: number } | null>(null);

  async function load() {
    try {
      groups = (await api.groups()).groups;
    } catch (e) {
      toasts.error(e);
    }
  }
  load();

  function move<T>(arr: T[], from: number, to: number): T[] {
    const copy = [...arr];
    const [x] = copy.splice(from, 1);
    copy.splice(to, 0, x);
    return copy;
  }

  async function reorderGroups(from: number, to: number) {
    if (to < 0 || to >= groups.length || from === to) return;
    groups = move(groups, from, to);
    await post('/api/admin/groups/reorder', { ids: groups.map((g) => g.id) }).catch(toasts.error.bind(toasts));
  }

  async function reorderLists(g: Group, from: number, to: number) {
    if (to < 0 || to >= g.lists.length || from === to) return;
    g.lists = move(g.lists, from, to);
    await post('/api/admin/lists/reorder', { ids: g.lists.map((l) => l.id) }).catch(toasts.error.bind(toasts));
  }

  async function removeGroup(g: Group) {
    if (!confirm(`Usunąć grupę „${g.name}” razem z ${g.lists.length} listami? Pliki muzyczne nie zostaną usunięte.`)) return;
    await del(`/api/admin/groups/${g.id}`).catch(toasts.error.bind(toasts));
    await load();
  }

  async function removeList(l: List) {
    if (!confirm(`Usunąć listę „${l.name}”? Pliki muzyczne nie zostaną usunięte.`)) return;
    await del(`/api/admin/lists/${l.id}`).catch(toasts.error.bind(toasts));
    await load();
  }

  function dropOnGroup(gi: number) {
    if (drag?.kind !== 'group') return;
    const from = groups.findIndex((g) => g.id === drag!.id);
    void reorderGroups(from, gi);
    drag = null;
  }

  function dropOnList(g: Group, li: number) {
    if (drag?.kind !== 'list' || drag.groupId !== g.id) return;
    const from = g.lists.findIndex((l) => l.id === drag!.id);
    void reorderLists(g, from, li);
    drag = null;
  }
</script>

<div class="toolbar">
  <h2>Grupy i listy</h2>
  <button type="button" class="btn primary" onclick={() => (editing = { kind: 'group' })}><Plus size={18} />Nowa grupa</button>
</div>

{#if !groups.length}
  <div class="card"><p class="muted">Brak grup. Utwórz grupę (np. „Relax”), a w niej listy (np. „Chill”) z podpiętymi katalogami muzyki.</p></div>
{/if}

{#each groups as g, gi (g.id)}
  <section class="card group" role="listitem"
    ondragover={(e) => drag?.kind === 'group' && e.preventDefault()}
    ondrop={() => dropOnGroup(gi)}>
    <div class="ghead">
      <span class="grip" draggable="true" role="button" tabindex="-1" aria-label="Przeciągnij grupę"
        ondragstart={() => (drag = { kind: 'group', id: g.id })} ondragend={() => (drag = null)}><GripVertical size={18} /></span>
      <span class="gicon"><SvgIcon svg={g.iconSvg} size={22} /></span>
      <h3>{g.name}</h3>
      <span class="muted">{g.lists.length} {plural(g.lists.length, 'lista', 'listy', 'list')}</span>
      <div class="row-actions">
        <button type="button" class="icon-btn" aria-label="Wyżej" disabled={gi === 0} onclick={() => reorderGroups(gi, gi - 1)}><ArrowUp size={18} /></button>
        <button type="button" class="icon-btn" aria-label="Niżej" disabled={gi === groups.length - 1} onclick={() => reorderGroups(gi, gi + 1)}><ArrowDown size={18} /></button>
        <button type="button" class="btn small" onclick={() => (editing = { kind: 'group', id: g.id })}><Pencil size={15} />Edytuj</button>
        <button type="button" class="btn small danger" aria-label="Usuń grupę" onclick={() => removeGroup(g)}><Trash2 size={15} /></button>
      </div>
    </div>

    <div class="lists">
      {#each g.lists as l, li (l.id)}
        <div class="list" role="listitem"
          ondragover={(e) => drag?.kind === 'list' && drag.groupId === g.id && e.preventDefault()}
          ondrop={(e) => { e.stopPropagation(); dropOnList(g, li); }}>
          <span class="grip" draggable="true" role="button" tabindex="-1" aria-label="Przeciągnij listę"
            ondragstart={(e) => { e.stopPropagation(); drag = { kind: 'list', id: l.id, groupId: g.id }; }} ondragend={() => (drag = null)}><GripVertical size={16} /></span>
          <div class="thumb">
            <TileArt bgImage={l.bgImage} gradient={l.gradient ?? g.gradient} seed={l.id} />
            <span class="ticon"><SvgIcon svg={l.iconSvg} size={18} /></span>
          </div>
          <div class="ltext">
            <strong>{l.name}</strong>
            <span class="muted">{l.trackCount} {plural(l.trackCount, 'utwór', 'utwory', 'utworów')}{l.trackCount === 0 ? ' — podepnij katalogi' : ''}</span>
          </div>
          <div class="row-actions">
            <button type="button" class="icon-btn" aria-label="Wyżej" disabled={li === 0} onclick={() => reorderLists(g, li, li - 1)}><ArrowUp size={16} /></button>
            <button type="button" class="icon-btn" aria-label="Niżej" disabled={li === g.lists.length - 1} onclick={() => reorderLists(g, li, li + 1)}><ArrowDown size={16} /></button>
            <button type="button" class="btn small" onclick={() => (editing = { kind: 'list', id: l.id, groupId: g.id })}><Pencil size={15} />Edytuj</button>
            <button type="button" class="btn small danger" aria-label="Usuń listę" onclick={() => removeList(l)}><Trash2 size={15} /></button>
          </div>
        </div>
      {/each}
      <button type="button" class="btn small add" onclick={() => (editing = { kind: 'list', groupId: g.id })}><Plus size={16} />Dodaj listę do „{g.name}”</button>
    </div>
  </section>
{/each}

{#if editing}
  <ItemEditor kind={editing.kind} id={editing.id} groupId={editing.groupId} {groups}
    onclose={() => (editing = null)}
    onsaved={() => { editing = null; toasts.show('Zapisano'); void load(); }} />
{/if}

<style>
  .ghead {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
  }
  .ghead h3 {
    margin: 0;
    font-size: 1.25rem;
  }
  .ghead .row-actions {
    margin-left: auto;
  }
  .grip {
    cursor: grab;
    color: var(--muted);
    display: grid;
    place-items: center;
  }
  .lists {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin-top: 14px;
  }
  .list {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 8px;
    border-radius: 12px;
    background: var(--card);
    flex-wrap: wrap;
  }
  .thumb {
    position: relative;
    width: 72px;
    height: 54px;
    border-radius: 8px;
    overflow: hidden;
    flex: none;
  }
  .ticon {
    position: absolute;
    top: 6px;
    left: 8px;
    color: #fff;
  }
  .ltext {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-width: 140px;
  }
  .ltext .muted {
    font-size: 0.85rem;
  }
  .add {
    align-self: flex-start;
  }
</style>
