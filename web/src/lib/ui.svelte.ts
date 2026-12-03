import type { Track } from './types';

function load(key: string, fallback: string): string {
  try {
    return localStorage.getItem(`ba:${key}`) ?? fallback;
  } catch {
    return fallback;
  }
}

class Ui {
  details = $state<Track | null>(null);
  panelOpen = $state(load('panel', matchMedia('(min-width: 1100px)').matches ? '1' : '0') === '1');
  panelTab = $state<'explore' | 'library' | 'profile'>('explore');
  activeGroup = $state<number | null>(Number(load('group', '0')) || null);

  setPanel(open: boolean) {
    this.panelOpen = open;
    try {
      localStorage.setItem('ba:panel', open ? '1' : '0');
    } catch {
      /* ignore */
    }
  }

  setGroup(id: number) {
    this.activeGroup = id;
    try {
      localStorage.setItem('ba:group', String(id));
    } catch {
      /* ignore */
    }
  }
}

export const ui = new Ui();
