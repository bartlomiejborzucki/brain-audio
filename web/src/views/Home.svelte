<script lang="ts">
  import { Heart, PanelRight, Settings } from '@lucide/svelte';
  import Logo from '../components/Logo.svelte';
  import SidePanel from '../components/SidePanel.svelte';
  import SvgIcon from '../components/SvgIcon.svelte';
  import TileArt from '../components/TileArt.svelte';
  import { api } from '../lib/api';
  import { plural } from '../lib/format';
  import { player } from '../lib/player.svelte';
  import { router } from '../lib/router.svelte';
  import { session } from '../lib/session.svelte';
  import { toasts } from '../lib/toast.svelte';
  import type { Group, List } from '../lib/types';
  import { ui } from '../lib/ui.svelte';

  let groups = $state<Group[]>([]);
  let loaded = $state(false);
  let favCount = $state<number | null>(null);
  const wide = matchMedia('(min-width: 1100px)');
  let isWide = $state(wide.matches);

  $effect(() => {
    const on = () => (isWide = wide.matches);
    wide.addEventListener('change', on);
    return () => wide.removeEventListener('change', on);
  });

  $effect(() => {
    api
      .groups()
      .then((r) => {
        groups = r.groups;
        if (!groups.some((g) => g.id === ui.activeGroup) && groups.length) ui.setGroup(groups[0].id);
      })
      .catch(toasts.error.bind(toasts))
      .finally(() => (loaded = true));
  });

  const group = $derived(groups.find((g) => g.id === ui.activeGroup) ?? groups[0]);

  $effect(() => {
    const g = group;
    favCount = null;
    if (!g) return;
    api.tracks({ source: `groupfav:${g.id}`, limit: 1 }).then((r) => {
      if (group?.id === g.id) favCount = r.total;
    }).catch(() => {});
  });

  function openPlayer() {
    if (!player.expanded) {
      player.expanded = true;
      router.pushOverlay(() => (player.expanded = false));
    }
  }

  function playList(l: List) {
    if (!group) return;
    void player.start({
      key: `list:${l.id}`, label: l.name, sublabel: group.name, listId: l.id,
      iconSvg: l.iconSvg, gradient: l.gradient, bgImage: l.bgImage, seed: l.id,
    });
    openPlayer();
  }

  function playFavorites() {
    if (!group || !favCount) return;
    void player.start({
      key: `groupfav:${group.id}`, label: `${group.name} · ulubione`, listId: null,
      iconSvg: group.iconSvg, gradient: group.gradient ?? 'rose', bgImage: group.bgImage, seed: group.id + 1000,
    });
    openPlayer();
  }

  function togglePanel() {
    const open = !ui.panelOpen;
    ui.setPanel(open);
    if (open && !isWide) router.pushOverlay(() => ui.setPanel(false));
  }

  function closePanel() {
    if (!isWide) router.popOverlay();
    ui.setPanel(false);
  }
</script>

<div class="home" class:with-panel={ui.panelOpen && isWide}>
  <section class="content">
    <header>
      <span class="logo"><Logo size={42} /></span>
      <nav class="groups" aria-label="Grupy">
        {#each groups as g (g.id)}
          <button type="button" class:on={g.id === group?.id} onclick={() => ui.setGroup(g.id)}>{g.name}</button>
        {/each}
      </nav>
      <div class="actions">
        {#if session.user?.role === 'admin'}
          <button type="button" class="icon-btn" aria-label="Panel administratora" title="Panel administratora" onclick={() => router.go('/admin')}><Settings size={24} /></button>
        {/if}
        <button type="button" class="icon-btn" class:on={ui.panelOpen} aria-label="Panel boczny" title="Biblioteka / Odkrywaj / Profil" onclick={togglePanel}>
          <PanelRight size={26} />
        </button>
      </div>
    </header>

    {#if loaded && !groups.length}
      <div class="empty">
        <h2>Brak list odtwarzania</h2>
        {#if session.user?.role === 'admin'}
          <p class="muted">Utwórz pierwszą grupę (np. „Relax”) i listę (np. „Chill”) oraz podepnij do niej katalogi z muzyką.</p>
          <button type="button" class="btn primary" onclick={() => router.go('/admin/library')}>Przejdź do panelu</button>
        {:else}
          <p class="muted">Administrator nie utworzył jeszcze list. Zajrzyj później.</p>
        {/if}
      </div>
    {:else if group}
      <div class="grid">
        {#each group.lists as l (l.id)}
          <button type="button" class="tile" onclick={() => playList(l)} disabled={l.trackCount === 0}>
            <TileArt bgImage={l.bgImage} gradient={l.gradient ?? group.gradient} seed={l.id} />
            <span class="veil"></span>
            <span class="icon"><SvgIcon svg={l.iconSvg} size={24} /></span>
            <span class="name">{l.name}</span>
            <span class="count">{l.trackCount} {plural(l.trackCount, 'utwór', 'utwory', 'utworów')}</span>
          </button>
        {/each}
        <button type="button" class="tile fav" class:none={favCount === 0} onclick={playFavorites} disabled={!favCount}>
          {#if favCount}
            <TileArt bgImage={null} gradient="rose" seed={group.id + 1000} />
            <span class="veil"></span>
            <span class="icon"><Heart size={24} /></span>
            <span class="name">{group.name} · ulubione</span>
            <span class="count">{favCount} {plural(favCount, 'utwór', 'utwory', 'utworów')}</span>
          {:else}
            <span class="empty-fav">
              <span class="heart"><Heart size={24} /></span>
              <strong>Brak ulubionych w „{group.name}”</strong>
              <span>Oznacz utwory sercem, aby trafiły tutaj.</span>
            </span>
          {/if}
        </button>
      </div>
    {/if}
  </section>

  {#if ui.panelOpen}
    <div class="side" class:overlay={!isWide}>
      <SidePanel {groups} onclose={closePanel} />
    </div>
  {/if}
</div>

<style>
  .home {
    display: grid;
    grid-template-columns: 1fr;
    gap: 20px;
    height: 100dvh;
    padding: 0 0 0 0;
  }
  .home.with-panel {
    grid-template-columns: 1fr minmax(380px, 30vw);
    padding-right: 20px;
  }
  .content {
    overflow-y: auto;
    padding: 0 24px calc(110px + env(safe-area-inset-bottom));
  }
  header {
    position: sticky;
    top: 0;
    z-index: 5;
    display: flex;
    align-items: center;
    gap: 20px;
    padding: calc(16px + env(safe-area-inset-top)) 0 16px;
    background: linear-gradient(to bottom, var(--bg) 70%, transparent);
  }
  .logo {
    display: inline-flex;
    flex: none;
  }
  .groups {
    display: flex;
    gap: 26px;
    overflow-x: auto;
    scrollbar-width: none;
    flex: 1;
    min-width: 0;
  }
  .groups button {
    font-size: 1.7rem;
    font-weight: 700;
    color: var(--muted);
    white-space: nowrap;
    padding: 4px 0;
    transition: color 0.15s;
  }
  .groups button.on {
    color: var(--text);
  }
  .groups button:hover {
    color: var(--text);
  }
  .actions {
    display: flex;
    gap: 6px;
  }
  .actions .on {
    color: var(--accent);
  }
  .grid {
    display: grid;
    /* Compact tiles: ~7 columns on a 1920px screen, three rows above the fold. */
    grid-template-columns: repeat(auto-fill, minmax(230px, 1fr));
    gap: 14px;
  }
  .tile {
    position: relative;
    aspect-ratio: 3 / 2;
    border-radius: 14px;
    overflow: hidden;
    border: 1px solid var(--line);
    text-align: left;
    isolation: isolate;
    transition: transform 0.18s, box-shadow 0.18s;
    background: var(--card);
  }
  .tile:hover:not(:disabled) {
    transform: translateY(-3px);
    box-shadow: 0 18px 40px rgba(0, 0, 0, 0.45);
  }
  .tile:disabled {
    cursor: default;
  }
  .tile:disabled:not(.fav) {
    opacity: 0.5;
  }
  .veil {
    position: absolute;
    inset: 0;
    background: linear-gradient(to top, rgba(0, 0, 0, 0.55), transparent 50%);
  }
  .icon {
    position: absolute;
    top: 14px;
    left: 16px;
    color: #fff;
    filter: drop-shadow(0 1px 6px rgba(0, 0, 0, 0.5));
  }
  .name {
    position: absolute;
    left: 16px;
    right: 14px;
    bottom: 32px;
    font-size: 1.2rem;
    font-weight: 700;
    color: #fff;
    text-shadow: 0 2px 12px rgba(0, 0, 0, 0.6);
    line-height: 1.15;
  }
  .count {
    position: absolute;
    left: 16px;
    bottom: 12px;
    font-size: 0.8rem;
    color: rgba(255, 255, 255, 0.8);
  }
  .fav.none {
    background: linear-gradient(160deg, #2a2238 20%, #5a2b6e 80%, #8a3cb0);
  }
  .empty-fav {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 8px;
    text-align: center;
    padding: 20px;
    color: #fff;
  }
  .empty-fav strong {
    font-size: 1rem;
  }
  .empty-fav span:last-child {
    font-size: 0.85rem;
  }
  .empty-fav span:last-child {
    color: rgba(255, 255, 255, 0.75);
  }
  .heart {
    width: 52px;
    height: 52px;
    border-radius: 50%;
    display: grid;
    place-items: center;
    border: 2px solid #9b6cff;
    background: rgba(255, 255, 255, 0.08);
    margin-bottom: 2px;
  }
  .side {
    min-height: 0;
    padding: 16px 0 calc(90px + env(safe-area-inset-bottom));
  }
  .side.overlay {
    position: fixed;
    inset: 0;
    z-index: 60;
    padding: env(safe-area-inset-top) 0 0;
    background: var(--panel);
  }
  .empty {
    max-width: 520px;
    margin: 12vh auto 0;
    text-align: center;
  }
  @media (max-width: 700px) {
    .content {
      padding: 0 14px calc(100px + env(safe-area-inset-bottom));
    }
    header {
      gap: 12px;
    }
    .groups {
      gap: 18px;
    }
    .groups button {
      font-size: 1.3rem;
    }
    .grid {
      grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
      gap: 10px;
    }
    .tile {
      aspect-ratio: 4 / 3;
    }
    .name {
      font-size: 1.05rem;
      left: 12px;
      bottom: 28px;
    }
    .count {
      left: 12px;
      bottom: 10px;
      font-size: 0.75rem;
    }
    .icon {
      top: 10px;
      left: 12px;
    }
  }
</style>
