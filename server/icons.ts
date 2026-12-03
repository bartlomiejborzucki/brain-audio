import { icons } from 'lucide';

type IconNode = [tag: string, attrs: Record<string, string | number>][];
const all = icons as unknown as Record<string, IconNode>;
const cache = new Map<string, string>();

const esc = (v: string | number) =>
  String(v).replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

export function isIcon(name: string): boolean {
  return Object.hasOwn(all, name);
}

/** Inner SVG markup (no <svg> wrapper) for a Lucide icon name, generated from trusted package data. */
export function iconSvg(name: string | null | undefined): string | null {
  if (!name || !isIcon(name)) return null;
  let svg = cache.get(name);
  if (svg === undefined) {
    svg = all[name]
      .map(([tag, attrs]) => {
        const a = Object.entries(attrs)
          .filter(([k]) => k !== 'key')
          .map(([k, v]) => `${k}="${esc(v)}"`)
          .join(' ');
        return `<${tag} ${a}/>`;
      })
      .join('');
    cache.set(name, svg);
  }
  return svg;
}
