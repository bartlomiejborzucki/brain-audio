<script lang="ts">
  import { paletteFor } from '../lib/gradients';

  // Generative "flowing lines" artwork, deterministic per seed — lightweight stand-in for tile images.
  let { seed, gradient, lines = 34 }: { seed: number; gradient: string | null | undefined; lines?: number } = $props();

  const pal = $derived(paletteFor(gradient, seed));
  const uid = $derived(`wa${seed}-${gradient ?? 'x'}`);

  function rng(s: number) {
    return () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }

  const paths = $derived.by(() => {
    const r = rng(seed * 7919 + 17);
    const a1 = 20 + r() * 50;
    const a2 = 10 + r() * 40;
    const f1 = 0.6 + r() * 1.4;
    const f2 = 1.2 + r() * 2.2;
    const ph = r() * Math.PI * 2;
    const base = 90 + r() * 80;
    const out: string[] = [];
    for (let i = 0; i < lines; i++) {
      const k = i / lines;
      const off = (k - 0.5) * 140;
      let d = '';
      for (let x = -20; x <= 420; x += 20) {
        const t = x / 400;
        const y = base + off * (0.4 + 0.6 * Math.sin(t * Math.PI)) + a1 * Math.sin(t * Math.PI * f1 + ph + k * 1.6) + a2 * Math.sin(t * Math.PI * f2 + k * 3.1);
        d += `${x === -20 ? 'M' : 'L'}${x},${y.toFixed(1)}`;
      }
      out.push(d);
    }
    return out;
  });
</script>

<svg class="wave" viewBox="0 0 400 300" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
  <defs>
    <linearGradient id="{uid}-s" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color={pal.colors[0]} />
      <stop offset="0.5" stop-color={pal.colors[1]} />
      <stop offset="1" stop-color={pal.colors[2]} />
    </linearGradient>
    <radialGradient id="{uid}-g" cx="0.7" cy="0.3" r="0.9">
      <stop offset="0" stop-color={pal.colors[2]} stop-opacity="0.55" />
      <stop offset="1" stop-color={pal.bg} stop-opacity="1" />
    </radialGradient>
  </defs>
  <rect width="400" height="300" fill="url(#{uid}-g)" />
  <g fill="none" stroke="url(#{uid}-s)" stroke-width="0.8" opacity="0.85">
    {#each paths as d, i (i)}
      <path {d} stroke-opacity={0.25 + (i % 5) * 0.15} />
    {/each}
  </g>
</svg>

<style>
  .wave {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
  }
</style>
