<script lang="ts">
  import MiniPlayer from './components/MiniPlayer.svelte';
  import PlayerView from './components/PlayerView.svelte';
  import Toasts from './components/Toasts.svelte';
  import TrackDetails from './components/TrackDetails.svelte';
  import { player } from './lib/player.svelte';
  import { router } from './lib/router.svelte';
  import { session } from './lib/session.svelte';
  import { ui } from './lib/ui.svelte';
  import Home from './views/Home.svelte';
  import Login from './views/Login.svelte';

  session.load();

  const isAdminRoute = $derived(router.path.startsWith('/admin'));
  // Admin panel is a separate chunk: regular users never download it.
  const adminView = $derived(isAdminRoute && session.user?.role === 'admin' ? import('./admin/Admin.svelte') : null);

  $effect(() => {
    if (session.user && isAdminRoute && session.user.role !== 'admin') router.go('/', true);
  });
  $effect(() => {
    if (!session.user && session.ready) player.pause?.();
  });
</script>

{#if !session.ready}
  <div class="splash" aria-busy="true"></div>
{:else if !session.user}
  <Login />
{:else}
  {#if adminView}
    {#await adminView then mod}
      <mod.default />
    {/await}
  {:else}
    <Home />
  {/if}
  {#if player.expanded}
    <PlayerView ondetails={(t) => (ui.details = t)} />
  {/if}
  {#if !player.expanded}
    <MiniPlayer />
  {/if}
  {#if ui.details}
    <TrackDetails track={ui.details} onclose={() => (ui.details = null)} />
  {/if}
{/if}
<Toasts />

<style>
  .splash {
    min-height: 100dvh;
  }
</style>
