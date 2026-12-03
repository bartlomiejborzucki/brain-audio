<script lang="ts">
  import { Search } from '@lucide/svelte';
  import SvgIcon from '../components/SvgIcon.svelte';

  let { value, onpick }: { value: string | null; onpick: (name: string | null, svg: string | null) => void } = $props();

  type Node = [string, Record<string, string | number>][];
  let icons = $state<Record<string, Node> | null>(null);
  let query = $state('');

  // The full Lucide set (~2500 icons) is loaded only here, in the admin chunk.
  import('lucide').then((m) => (icons = m.icons as unknown as Record<string, Node>));

  const SUGGESTED = [
    'Music', 'Music2', 'Music4', 'Headphones', 'AudioLines', 'AudioWaveform', 'Radio', 'Disc3', 'Piano', 'Guitar',
    'Mic', 'Drum', 'Brain', 'Zap', 'Sparkles', 'Atom', 'Target', 'Focus', 'BookOpen', 'NotebookPen', 'PenTool',
    'Lightbulb', 'Coffee', 'Armchair', 'Sofa', 'Bath', 'Waves', 'Wind', 'Leaf', 'Trees', 'Mountain', 'Flower2',
    'Sun', 'Sunrise', 'Sunset', 'Moon', 'MoonStar', 'Stars', 'CloudRain', 'Snowflake', 'Flame', 'Plane', 'Car',
    'Bike', 'Dumbbell', 'Footprints', 'Heart', 'HeartPulse', 'Smile', 'Baby', 'Bed', 'BedDouble', 'AlarmClock',
    'Timer', 'Battery', 'BatteryCharging', 'Gamepad2', 'PartyPopper', 'Church', 'Globe', 'Compass', 'Anchor', 'Feather',
  ];

  const esc = (v: string | number) => String(v).replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');
  function svgOf(name: string): string | null {
    const node = icons?.[name];
    if (!node) return null;
    return node.map(([tag, attrs]) => `<${tag} ${Object.entries(attrs).map(([k, v]) => `${k}="${esc(v)}"`).join(' ')}/>`).join('');
  }

  const names = $derived.by(() => {
    if (!icons) return [];
    const q = query.trim().toLowerCase().replace(/[\s-_]/g, '');
    if (!q) return SUGGESTED.filter((n) => icons![n]);
    return Object.keys(icons).filter((n) => n.toLowerCase().includes(q)).slice(0, 240);
  });
</script>

<div class="picker">
  <label class="search">
    <Search size={16} />
    <input placeholder="Szukaj ikony (po angielsku, np. moon, wave, book)…" bind:value={query} />
  </label>
  {#if !icons}
    <p class="muted">Wczytywanie ikon…</p>
  {:else}
    <div class="grid">
      <button type="button" class="ic none" class:on={!value} title="Bez ikony" onclick={() => onpick(null, null)}>—</button>
      {#each names as n (n)}
        <button type="button" class="ic" class:on={value === n} title={n} onclick={() => onpick(n, svgOf(n))}>
          <SvgIcon svg={svgOf(n)} size={22} />
        </button>
      {/each}
    </div>
  {/if}
</div>

<style>
  .search {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 0 10px;
    border-radius: 10px;
    background: var(--card);
    border: 1px solid var(--line);
    margin-bottom: 10px;
  }
  .search input {
    flex: 1;
    border: 0;
    background: transparent;
    padding: 9px 0;
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(42px, 1fr));
    gap: 6px;
    max-height: 220px;
    overflow-y: auto;
  }
  .ic {
    aspect-ratio: 1;
    display: grid;
    place-items: center;
    border-radius: 10px;
    background: var(--card);
    color: var(--text);
  }
  .ic:hover {
    background: #2d2440;
  }
  .ic.on {
    background: #fff;
    color: #120d1d;
  }
  .none {
    color: var(--muted);
  }
</style>
