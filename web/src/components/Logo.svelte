<script lang="ts">
  let { size = 44 }: { size?: number } = $props();
</script>

<svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
  <defs>
    <linearGradient id="logo-g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#ff7ab6" />
      <stop offset="1" stop-color="#8b5cff" />
    </linearGradient>
  </defs>
  <path d="M12 38v-6a20 20 0 0 1 40 0v6" fill="none" stroke="url(#logo-g)" stroke-width="5" stroke-linecap="round" />
  <rect x="7" y="34" width="12" height="20" rx="6" fill="url(#logo-g)" />
  <rect x="45" y="34" width="12" height="20" rx="6" fill="url(#logo-g)" />
  <path d="M24 44h3l3-8 4 14 3-6h3" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" />
</svg>
