<script lang="ts">
  import WaveArt from './WaveArt.svelte';

  let { bgImage, gradient, seed }: { bgImage: string | null | undefined; gradient: string | null | undefined; seed: number } = $props();
</script>

{#if bgImage}
  <img class="bg" src={bgImage} alt="" loading="lazy" decoding="async" />
{:else}
  <WaveArt {seed} {gradient} />
{/if}

<style>
  .bg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
</style>
