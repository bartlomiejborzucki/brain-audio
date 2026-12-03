<script lang="ts">
  import { ImagePlus, Trash2 } from '@lucide/svelte';
  import { untrack } from 'svelte';
  import Modal from '../components/Modal.svelte';
  import SvgIcon from '../components/SvgIcon.svelte';
  import TileArt from '../components/TileArt.svelte';
  import { get, patch, post, request } from '../lib/api';
  import { PALETTES, PALETTE_KEYS } from '../lib/gradients';
  import { toasts } from '../lib/toast.svelte';
  import type { Group } from '../lib/types';
  import DirPicker from './DirPicker.svelte';
  import IconPicker from './IconPicker.svelte';

  interface Props {
    kind: 'group' | 'list';
    id?: number;
    groupId?: number;
    groups: Group[];
    onclose: () => void;
    onsaved: () => void;
  }
  let { kind, id, groupId, groups, onclose, onsaved }: Props = $props();

  // The editor works on a snapshot of the item taken when it opens.
  const init = untrack(() => ({ kind, id, groupId, groups }));
  const source =
    init.kind === 'group'
      ? init.groups.find((g) => g.id === init.id)
      : init.groups.flatMap((g) => g.lists).find((l) => l.id === init.id);

  let name = $state(source?.name ?? '');
  let description = $state((source && 'description' in source ? source.description : '') ?? '');
  let icon = $state<string | null>(source?.icon ?? null);
  let iconSvg = $state<string | null>(source?.iconSvg ?? null);
  let gradient = $state<string | null>(source?.gradient ?? null);
  let bgImage = $state<string | null>(source?.bgImage ?? null);
  let targetGroup = $state<number>(init.groupId ?? (source && 'groupId' in source ? source.groupId : init.groups[0]?.id) ?? 0);
  let dirs = $state<string[]>([]);
  let uploading = $state(false);
  let saving = $state(false);
  let fileInput: HTMLInputElement;

  if (init.kind === 'list' && init.id) {
    get<{ list: { dirs: string[] } }>(`/api/admin/lists/${init.id}`).then((r) => (dirs = r.list.dirs)).catch(toasts.error.bind(toasts));
  }

  async function upload(e: Event) {
    const file = (e.currentTarget as HTMLInputElement).files?.[0];
    if (!file) return;
    uploading = true;
    try {
      const fd = new FormData();
      fd.append('file', file);
      bgImage = (await request<{ url: string }>('POST', '/api/admin/uploads', fd)).url;
    } catch (err) {
      toasts.error(err);
    } finally {
      uploading = false;
      fileInput.value = '';
    }
  }

  async function save(e: SubmitEvent) {
    e.preventDefault();
    saving = true;
    const body: Record<string, unknown> = { name: name.trim(), icon, gradient, bgImage };
    if (kind === 'list') {
      body.description = description.trim() || null;
      body.dirs = dirs;
      body.groupId = targetGroup;
    }
    try {
      const base = kind === 'group' ? '/api/admin/groups' : '/api/admin/lists';
      if (id) await patch(`${base}/${id}`, body);
      else await post(base, body);
      onsaved();
    } catch (err) {
      toasts.error(err);
    } finally {
      saving = false;
    }
  }
</script>

<Modal title={`${id ? 'Edytuj' : 'Nowa'} ${kind === 'group' ? 'grupę' : 'listę'}`} {onclose} wide>
  <form onsubmit={save}>
    <div class="top">
      <div class="preview">
        <TileArt {bgImage} {gradient} seed={id ?? 1} />
        <span class="veil"></span>
        <span class="icon"><SvgIcon svg={iconSvg} size={28} /></span>
        <span class="name">{name || 'Nazwa'}</span>
      </div>
      <div class="fields">
        <label class="field">Nazwa<input bind:value={name} required maxlength="60" placeholder={kind === 'group' ? 'np. Relax' : 'np. Chill'} /></label>
        {#if kind === 'list'}
          <label class="field">Grupa
            <select bind:value={targetGroup}>
              {#each groups as g (g.id)}<option value={g.id}>{g.name}</option>{/each}
            </select>
          </label>
          <label class="field">Opis (opcjonalnie)<input bind:value={description} maxlength="300" /></label>
        {/if}
      </div>
    </div>

    <div class="field">Ikona<IconPicker value={icon} onpick={(n, s) => { icon = n; iconSvg = s; }} /></div>

    <div class="field">
      Kolorystyka tła
      <div class="palettes">
        <button type="button" class="sw auto" class:on={!gradient} onclick={() => (gradient = null)}>Auto</button>
        {#each PALETTE_KEYS as k (k)}
          <button type="button" class="sw" class:on={gradient === k} title={PALETTES[k].label} aria-label={PALETTES[k].label}
            style:background="linear-gradient(135deg, {PALETTES[k].colors.join(', ')})" onclick={() => (gradient = k)}></button>
        {/each}
      </div>
    </div>

    <div class="field">
      Obraz tła (zastępuje generowaną grafikę)
      <div class="bg-actions">
        <input bind:this={fileInput} type="file" accept="image/jpeg,image/png,image/webp,image/avif" hidden onchange={upload} />
        <button type="button" class="btn small" disabled={uploading} onclick={() => fileInput.click()}>
          <ImagePlus size={16} />{uploading ? 'Wysyłanie…' : bgImage ? 'Zmień obraz' : 'Wgraj obraz'}
        </button>
        {#if bgImage}
          <button type="button" class="btn small danger" onclick={() => (bgImage = null)}><Trash2 size={16} />Usuń obraz</button>
        {/if}
      </div>
    </div>

    {#if kind === 'list'}
      <div class="field">Katalogi z muzyką<DirPicker bind:selected={dirs} /></div>
    {/if}

    <div class="footer">
      <button type="button" class="btn ghost" onclick={onclose}>Anuluj</button>
      <button type="submit" class="btn primary" disabled={saving}>{saving ? 'Zapisywanie…' : 'Zapisz'}</button>
    </div>
  </form>
</Modal>

<style>
  form {
    display: flex;
    flex-direction: column;
    gap: 18px;
  }
  .top {
    display: grid;
    grid-template-columns: 220px 1fr;
    gap: 18px;
  }
  .preview {
    position: relative;
    aspect-ratio: 4/3;
    border-radius: 14px;
    overflow: hidden;
    border: 1px solid var(--line);
  }
  .veil {
    position: absolute;
    inset: 0;
    background: linear-gradient(to top, rgba(0, 0, 0, 0.55), transparent 55%);
  }
  .preview .icon {
    position: absolute;
    top: 14px;
    left: 16px;
    color: #fff;
  }
  .preview .name {
    position: absolute;
    left: 16px;
    bottom: 14px;
    font-weight: 700;
    font-size: 1.25rem;
    color: #fff;
  }
  .fields {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .palettes {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  .sw {
    width: 40px;
    height: 40px;
    border-radius: 10px;
    border: 2px solid transparent;
  }
  .sw.on {
    border-color: #fff;
  }
  .sw.auto {
    width: auto;
    padding: 0 12px;
    background: var(--card);
    font-size: 0.8rem;
    color: var(--text);
  }
  .bg-actions {
    display: flex;
    gap: 8px;
  }
  .footer {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
  }
  @media (max-width: 600px) {
    .top {
      grid-template-columns: 1fr;
    }
  }
</style>
