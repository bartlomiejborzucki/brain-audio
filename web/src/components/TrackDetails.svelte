<script lang="ts">
  import { Heart, Plus, X } from '@lucide/svelte';
  import { api, type TrackDetails } from '../lib/api';
  import { bytes, clock, date, quality } from '../lib/format';
  import { toasts } from '../lib/toast.svelte';
  import type { Tag, Track } from '../lib/types';
  import Cover from './Cover.svelte';
  import Modal from './Modal.svelte';
  import Stars from './Stars.svelte';

  let { track, onclose }: { track: Track; onclose: () => void } = $props();

  let details = $state<TrackDetails | null>(null);
  let allTags = $state<Tag[]>([]);
  let tagInput = $state('');
  let busy = $state(false);

  $effect(() => {
    const id = track.id;
    api.details(id).then((d) => (details = d)).catch(toasts.error.bind(toasts));
    api.tags().then((r) => (allTags = r.tags)).catch(() => {});
  });

  const suggestions = $derived(allTags.filter((t) => !track.tags.some((x) => x.id === t.id)));

  async function addTag(e: SubmitEvent) {
    e.preventDefault();
    const name = tagInput.trim();
    if (!name || busy) return;
    busy = true;
    try {
      const existing = allTags.find((t) => t.name.toLowerCase() === name.toLowerCase());
      const tag = existing ?? (await api.createTag(name)).tag;
      if (!existing) allTags = [...allTags, tag];
      await api.addTag(track.id, tag.id);
      tagInput = '';
    } catch (err) {
      toasts.error(err);
    } finally {
      busy = false;
    }
  }

  async function removeTag(tag: Tag) {
    try {
      await api.removeTag(track.id, tag.id);
    } catch (err) {
      toasts.error(err);
    }
  }

  const rate = (stars: number | null) => api.rate(track.id, { stars }).catch(toasts.error.bind(toasts));
  const fav = () => api.rate(track.id, { favorite: !track.favorite }).catch(toasts.error.bind(toasts));

  const LABELS: Record<string, string> = {
    title: 'Tytuł', artist: 'Wykonawca', albumArtist: 'Wykonawca albumu', album: 'Album', year: 'Rok',
    date: 'Data', trackNumber: 'Nr utworu', trackTotal: 'Utworów', discNumber: 'Płyta', genres: 'Gatunek',
    composer: 'Kompozytor', conductor: 'Dyrygent', lyricist: 'Tekst', label: 'Wydawca', bpm: 'BPM', key: 'Tonacja',
    mood: 'Nastrój', comments: 'Komentarz', copyright: 'Prawa', isrc: 'ISRC', encodedBy: 'Zakodowane przez',
    releaseCountry: 'Kraj', originalYear: 'Rok oryginału', catalogNumber: 'Nr katalogowy', grouping: 'Grupowanie',
  };

  function fmtValue(v: unknown): string {
    if (v === null || v === undefined) return '';
    if (Array.isArray(v)) return v.map(fmtValue).filter(Boolean).join(', ');
    if (typeof v === 'object') {
      const o = v as Record<string, unknown>;
      if ('text' in o) return String(o.text);
      if ('no' in o) return o.no ? `${o.no}${o.of ? ` / ${o.of}` : ''}` : '';
      return '';
    }
    return String(v);
  }

  const tagRows = $derived.by(() => {
    const c = details?.common ?? {};
    return Object.entries(c)
      .filter(([k]) => !['track', 'disk', 'picture', 'movementIndex'].includes(k))
      .map(([k, v]) => [LABELS[k] ?? k, fmtValue(v)] as const)
      .filter(([, v]) => v && v.length < 500);
  });
</script>

<Modal title="Szczegóły utworu" {onclose} wide>
  <div class="head">
    <Cover {track} size={120} radius={14} />
    <div class="info">
      <h3>{track.title}</h3>
      <p class="muted">{[track.artist, track.album].filter(Boolean).join(' — ')}</p>
      <div class="badges">
        <span class="badge" class:hq={track.lossless}>{track.lossless ? 'BEZSTRATNY' : 'STRATNY'}</span>
        <span class="badge">{track.format}</span>
        <span class="badge">{quality(track)}</span>
        {#if track.duration}<span class="badge">{clock(track.duration)}</span>{/if}
      </div>
      <div class="actions">
        <Stars value={track.stars} onchange={rate} size={22} />
        <button type="button" class="icon-btn" class:fav={track.favorite} aria-label="Ulubione" aria-pressed={track.favorite} onclick={fav}>
          <Heart size={24} fill={track.favorite ? 'currentColor' : 'none'} />
        </button>
      </div>
    </div>
  </div>

  <section>
    <h4>Tagi</h4>
    <div class="tags">
      {#each track.tags as tag (tag.id)}
        <span class="tag" style:--c={tag.color ?? '#8b7bb8'}>
          {tag.name}
          <button type="button" aria-label="Usuń tag {tag.name}" onclick={() => removeTag(tag)}><X size={14} /></button>
        </span>
      {/each}
      <form class="add" onsubmit={addTag}>
        <input list="tag-suggestions" placeholder="Dodaj tag…" bind:value={tagInput} maxlength="40" />
        <datalist id="tag-suggestions">
          {#each suggestions as t (t.id)}<option value={t.name}></option>{/each}
        </datalist>
        <button type="submit" class="icon-btn" aria-label="Dodaj tag" disabled={busy}><Plus size={18} /></button>
      </form>
    </div>
  </section>

  <section>
    <h4>Metadane z pliku</h4>
    {#if !details}
      <p class="muted">Wczytywanie…</p>
    {:else}
      <table>
        <tbody>
          {#each tagRows as [k, v] (k)}
            <tr><th>{k}</th><td>{v}</td></tr>
          {/each}
          {#if details.format}
            <tr><th>Kontener / kodek</th><td>{details.format.container ?? ''} / {details.format.codec ?? ''}</td></tr>
            {#if details.format.sampleRate}<tr><th>Próbkowanie</th><td>{details.format.sampleRate} Hz{details.format.bitsPerSample ? `, ${details.format.bitsPerSample} bit` : ''}</td></tr>{/if}
            {#if details.format.bitrate}<tr><th>Bitrate</th><td>{Math.round(Number(details.format.bitrate) / 1000)} kbps</td></tr>{/if}
            {#if details.format.channels}<tr><th>Kanały</th><td>{details.format.channels}</td></tr>{/if}
            {#if Array.isArray(details.format.tagTypes) && details.format.tagTypes.length}<tr><th>Typy tagów</th><td>{(details.format.tagTypes as string[]).join(', ')}</td></tr>{/if}
          {/if}
          <tr><th>Plik</th><td class="path">{details.file.path}</td></tr>
          <tr><th>Rozmiar</th><td>{bytes(details.file.size)}</td></tr>
          <tr><th>Dodano</th><td>{date(details.file.addedAt)}</td></tr>
          {#if details.error}<tr><th>Błąd odczytu</th><td>{details.error}</td></tr>{/if}
        </tbody>
      </table>
    {/if}
  </section>
</Modal>

<style>
  .head {
    display: flex;
    gap: 18px;
    align-items: center;
    margin-bottom: 18px;
  }
  .info {
    min-width: 0;
  }
  h3 {
    margin: 0 0 4px;
    font-size: 1.35rem;
  }
  .badges {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin: 10px 0;
  }
  .badge {
    font-size: 0.7rem;
    font-weight: 700;
    padding: 3px 8px;
    border-radius: 6px;
    background: var(--card);
    border: 1px solid var(--line);
  }
  .badge.hq {
    background: var(--text);
    color: var(--bg);
  }
  .actions {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .fav {
    color: var(--heart);
  }
  section {
    margin-top: 18px;
  }
  h4 {
    margin: 0 0 10px;
    font-size: 0.85rem;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: var(--muted);
  }
  .tags {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    align-items: center;
  }
  .tag {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 4px 6px 4px 12px;
    border-radius: 999px;
    font-size: 0.85rem;
    background: color-mix(in srgb, var(--c) 22%, transparent);
    border: 1px solid color-mix(in srgb, var(--c) 55%, transparent);
  }
  .tag button {
    display: grid;
    place-items: center;
    padding: 2px;
    border-radius: 999px;
  }
  .tag button:hover {
    background: var(--hover);
  }
  .add {
    display: flex;
    align-items: center;
    gap: 4px;
  }
  .add input {
    width: 160px;
    padding: 6px 12px;
  }
  table {
    width: 100%;
    border-collapse: collapse;
    font-size: 0.9rem;
  }
  th {
    text-align: left;
    color: var(--muted);
    font-weight: 500;
    padding: 6px 12px 6px 0;
    width: 34%;
    vertical-align: top;
  }
  td {
    padding: 6px 0;
    word-break: break-word;
  }
  tr + tr {
    border-top: 1px solid var(--line);
  }
  .path {
    font-family: ui-monospace, monospace;
    font-size: 0.8rem;
  }
  @media (max-width: 560px) {
    .head {
      flex-direction: column;
      align-items: flex-start;
    }
  }
</style>
