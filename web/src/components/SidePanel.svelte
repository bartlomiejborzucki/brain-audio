<script lang="ts">
  import { Clock, Compass, Heart, Library, LogOut, Play, Search, Settings, Shuffle, Tag as TagIcon, User as UserIcon, X } from '@lucide/svelte';
  import { api } from '../lib/api';
  import { date, hours } from '../lib/format';
  import { player, type PlaySource } from '../lib/player.svelte';
  import { router } from '../lib/router.svelte';
  import { session } from '../lib/session.svelte';
  import { toasts } from '../lib/toast.svelte';
  import type { Group, Tag, Track } from '../lib/types';
  import { ui } from '../lib/ui.svelte';
  import TrackList from './TrackList.svelte';
  import TrackRow from './TrackRow.svelte';

  let { groups, onclose }: { groups: Group[]; onclose: () => void } = $props();

  // ---- Explore ----
  let query = $state('');
  let debounced = $state('');
  let filter = $state<number | null>(null);
  let timer: number | undefined;
  $effect(() => {
    const q = query;
    clearTimeout(timer);
    timer = window.setTimeout(() => (debounced = q.trim()), 250);
    return () => clearTimeout(timer);
  });
  const exploreSource = $derived(filter ? `group:${filter}` : 'all');
  const exploreLabel = $derived(filter ? (groups.find((g) => g.id === filter)?.name ?? 'Grupa') : 'Cała biblioteka');

  function sourceFor(key: string, label: string, g?: Group): PlaySource {
    return { key, label, listId: null, iconSvg: g?.iconSvg, gradient: g?.gradient, bgImage: g?.bgImage, seed: g?.id ?? 7 };
  }

  function playFrom(key: string, label: string, t?: Track) {
    const g = filter ? groups.find((x) => x.id === filter) : undefined;
    void player.start(sourceFor(key, label, g), t);
  }

  // ---- Library ----
  let libTab = $state<'favorites' | 'history' | 'tags'>('favorites');
  let tags = $state<Tag[]>([]);
  let activeTag = $state<Tag | null>(null);
  let history = $state<Awaited<ReturnType<typeof api.history>>>([]);

  $effect(() => {
    if (ui.panelTab !== 'library') return;
    if (libTab === 'tags') api.tags().then((r) => (tags = r.tags)).catch(toasts.error.bind(toasts));
    if (libTab === 'history') api.history(100).then((h) => (history = h)).catch(toasts.error.bind(toasts));
  });

  // ---- Profile ----
  let stats = $state<{ plays: number; seconds: number; rated: number; favorites: number } | null>(null);
  let pw = $state({ current: '', next: '', repeat: '' });
  $effect(() => {
    if (ui.panelTab === 'profile') api.stats().then((s) => (stats = s)).catch(() => {});
  });

  async function changePassword(e: SubmitEvent) {
    e.preventDefault();
    if (pw.next !== pw.repeat) return toasts.show('Hasła nie są identyczne', 'error');
    try {
      await api.changePassword(pw.current, pw.next);
      pw = { current: '', next: '', repeat: '' };
      toasts.show('Hasło zmienione');
    } catch (err) {
      toasts.error(err);
    }
  }
</script>

<aside class="panel">
  <nav class="tabs">
    <button type="button" class:on={ui.panelTab === 'library'} onclick={() => (ui.panelTab = 'library')}><Library size={18} />Biblioteka</button>
    <button type="button" class:on={ui.panelTab === 'explore'} onclick={() => (ui.panelTab = 'explore')}><Compass size={18} />Odkrywaj</button>
    <button type="button" class:on={ui.panelTab === 'profile'} onclick={() => (ui.panelTab = 'profile')}><UserIcon size={18} />Profil</button>
    <button type="button" class="icon-btn close" aria-label="Zamknij panel" onclick={onclose}><X size={20} /></button>
  </nav>

  <div class="scroll">
    {#if ui.panelTab === 'explore'}
      <h2>Odkrywaj</h2>
      <label class="search">
        <Search size={18} />
        <input type="search" placeholder="Szukaj: tytuł, wykonawca, gatunek, tag, folder…" bind:value={query} />
      </label>
      <div class="chips">
        <button type="button" class:on={filter === null} onclick={() => (filter = null)}>Wszystko</button>
        {#each groups as g (g.id)}
          <button type="button" class:on={filter === g.id} onclick={() => (filter = g.id)}>{g.name}</button>
        {/each}
      </div>

      {#if !debounced}
        <button type="button" class="mix" onclick={() => playFrom(exploreSource, exploreLabel)}>
          <div>
            <strong>Mix · {exploreLabel}</strong>
            <span>Losowanie według Twoich ocen</span>
          </div>
          <span class="mix-play"><Shuffle size={22} /></span>
        </button>
        <h3>Ostatnio dodane</h3>
      {:else}
        <h3>Wyniki</h3>
      {/if}
      <TrackList
        reloadKey={`${exploreSource}|${debounced}`}
        load={(offset, signal) => api.tracks({ q: debounced, source: exploreSource, sort: debounced ? undefined : 'added', limit: 50, offset }, signal)}
        onplay={(t) => playFrom(exploreSource, exploreLabel, t)}
        empty={debounced ? 'Nic nie znaleziono' : 'Biblioteka jest pusta'} />
    {:else if ui.panelTab === 'library'}
      <h2>Biblioteka</h2>
      <div class="chips">
        <button type="button" class:on={libTab === 'favorites'} onclick={() => (libTab = 'favorites')}><Heart size={15} />Ulubione</button>
        <button type="button" class:on={libTab === 'history'} onclick={() => (libTab = 'history')}><Clock size={15} />Historia</button>
        <button type="button" class:on={libTab === 'tags'} onclick={() => (libTab = 'tags')}><TagIcon size={15} />Tagi</button>
      </div>

      {#if libTab === 'favorites'}
        <button type="button" class="mix" onclick={() => void player.start(sourceFor('favorites', 'Ulubione'))}>
          <div><strong>Wszystkie ulubione</strong><span>Mix z utworów oznaczonych sercem</span></div>
          <span class="mix-play"><Play size={22} fill="currentColor" /></span>
        </button>
        <TrackList
          reloadKey="favorites"
          load={(offset, signal) => api.tracks({ source: 'favorites', sort: 'rating', limit: 50, offset }, signal)}
          onplay={(t) => void player.start(sourceFor('favorites', 'Ulubione'), t)}
          empty="Oznacz utwory sercem, aby trafiły tutaj." />
      {:else if libTab === 'history'}
        <div class="list">
          {#each history as h, i (i)}
            <TrackRow track={h.track} meta={date(h.playedAt)} onplay={() => void player.start(sourceFor('all', 'Cała biblioteka'), h.track)} ondetails={() => (ui.details = h.track)} />
          {:else}
            <p class="muted center">Historia odsłuchów jest pusta.</p>
          {/each}
        </div>
      {:else}
        <div class="chips wrap">
          {#each tags as tag (tag.id)}
            <button type="button" class:on={activeTag?.id === tag.id} style:--c={tag.color ?? '#8b7bb8'} onclick={() => (activeTag = tag)}>
              {tag.name} <small>{tag.count}</small>
            </button>
          {:else}
            <p class="muted">Brak tagów. Dodasz je w szczegółach utworu.</p>
          {/each}
        </div>
        {#if activeTag}
          {@const tag = activeTag}
          <button type="button" class="mix" onclick={() => void player.start(sourceFor(`tag:${tag.id}`, `#${tag.name}`))}>
            <div><strong>#{tag.name}</strong><span>Mix z tego tagu</span></div>
            <span class="mix-play"><Play size={22} fill="currentColor" /></span>
          </button>
          <TrackList
            reloadKey={`tag:${tag.id}`}
            load={(offset, signal) => api.tracks({ source: `tag:${tag.id}`, sort: 'rating', limit: 50, offset }, signal)}
            onplay={(t) => void player.start(sourceFor(`tag:${tag.id}`, `#${tag.name}`), t)} />
        {/if}
      {/if}
    {:else}
      <h2>Profil</h2>
      <div class="card profile">
        <div class="avatar">{session.user?.username.slice(0, 1).toUpperCase()}</div>
        <div>
          <strong>{session.user?.username}</strong>
          <div class="muted">{session.user?.role === 'admin' ? 'Administrator' : 'Użytkownik'}</div>
        </div>
      </div>
      {#if stats}
        <div class="stats">
          <div><b>{hours(stats.seconds)}</b><span>słuchania</span></div>
          <div><b>{stats.plays}</b><span>odtworzeń</span></div>
          <div><b>{stats.rated}</b><span>ocenionych</span></div>
          <div><b>{stats.favorites}</b><span>ulubionych</span></div>
        </div>
      {/if}
      {#if session.user?.role === 'admin'}
        <button type="button" class="btn wide" onclick={() => router.go('/admin')}><Settings size={18} />Panel administratora</button>
      {/if}
      <form class="card form" onsubmit={changePassword}>
        <h3>Zmiana hasła</h3>
        <input type="password" autocomplete="current-password" placeholder="Obecne hasło" bind:value={pw.current} required />
        <input type="password" autocomplete="new-password" placeholder="Nowe hasło (min. 8 znaków)" bind:value={pw.next} minlength="8" required />
        <input type="password" autocomplete="new-password" placeholder="Powtórz nowe hasło" bind:value={pw.repeat} minlength="8" required />
        <button type="submit" class="btn">Zmień hasło</button>
      </form>
      <button type="button" class="btn ghost wide" onclick={() => session.logout()}><LogOut size={18} />Wyloguj</button>
    {/if}
  </div>
</aside>

<style>
  .panel {
    display: flex;
    flex-direction: column;
    background: var(--panel);
    border: 1px solid var(--line);
    border-radius: 22px;
    overflow: hidden;
    min-height: 0;
    height: 100%;
  }
  .tabs {
    display: flex;
    gap: 8px;
    padding: 16px 16px 8px;
    align-items: center;
  }
  .tabs > button:not(.close) {
    flex: 1;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    padding: 12px 8px;
    border-radius: 12px;
    background: var(--card);
    font-size: 0.72rem;
    font-weight: 700;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--muted);
  }
  .tabs > button.on {
    background: #fff;
    color: #120d1d;
  }
  .close {
    display: none;
  }
  .scroll {
    overflow-y: auto;
    padding: 8px 20px calc(110px + env(safe-area-inset-bottom));
    overscroll-behavior: contain;
  }
  h2 {
    font-size: 2rem;
    margin: 12px 0 14px;
  }
  h3 {
    font-size: 1.2rem;
    margin: 20px 0 12px;
  }
  .search {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 0 14px;
    border-radius: 12px;
    background: var(--card);
    border: 1px solid var(--line);
  }
  .search input {
    flex: 1;
    border: 0;
    background: transparent;
    padding: 13px 0;
  }
  .search input:focus {
    outline: none;
  }
  .chips {
    display: flex;
    gap: 8px;
    margin: 14px 0;
    overflow-x: auto;
    scrollbar-width: none;
  }
  .chips.wrap {
    flex-wrap: wrap;
  }
  .chips button {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 9px 18px;
    border-radius: 999px;
    border: 1px solid var(--line);
    white-space: nowrap;
    font-weight: 500;
  }
  .chips button.on {
    background: #fff;
    color: #120d1d;
    border-color: #fff;
  }
  .chips small {
    opacity: 0.6;
  }
  .mix {
    display: flex;
    width: 100%;
    align-items: center;
    justify-content: space-between;
    padding: 18px 20px;
    border-radius: 16px;
    text-align: left;
    margin: 6px 0 4px;
    background: linear-gradient(110deg, #2b2036 0%, #4b2a44 60%, #c25a72 130%);
    border: 1px solid var(--line);
  }
  .mix strong {
    display: block;
    font-size: 1.2rem;
  }
  .mix span {
    color: rgba(255, 255, 255, 0.75);
    font-size: 0.9rem;
  }
  .mix-play {
    width: 52px;
    height: 52px;
    flex: none;
    border-radius: 50%;
    background: #fff;
    color: #c25a72 !important;
    display: grid;
    place-items: center;
  }
  .list {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .center {
    text-align: center;
  }
  .card {
    background: var(--card);
    border: 1px solid var(--line);
    border-radius: 16px;
    padding: 16px;
    margin-bottom: 14px;
  }
  .profile {
    display: flex;
    align-items: center;
    gap: 14px;
  }
  .avatar {
    width: 52px;
    height: 52px;
    border-radius: 50%;
    display: grid;
    place-items: center;
    font-weight: 800;
    font-size: 1.3rem;
    background: linear-gradient(135deg, var(--accent), #5b3cc4);
  }
  .stats {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 10px;
    margin-bottom: 14px;
  }
  .stats div {
    background: var(--card);
    border-radius: 14px;
    padding: 14px;
    display: flex;
    flex-direction: column;
  }
  .stats b {
    font-size: 1.3rem;
  }
  .stats span {
    color: var(--muted);
    font-size: 0.85rem;
  }
  .form {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .form h3 {
    margin: 0 0 4px;
  }
  .wide {
    width: 100%;
    justify-content: center;
    margin-bottom: 12px;
  }
  @media (max-width: 1099px) {
    .panel {
      border-radius: 0;
      border: 0;
    }
    .close {
      display: grid;
    }
  }
</style>
