export interface Tag {
  id: number;
  name: string;
  color: string | null;
  count?: number;
}

export interface Track {
  id: number;
  path: string;
  title: string;
  artist: string | null;
  album: string | null;
  genre: string | null;
  year: number | null;
  duration: number | null;
  codec: string | null;
  container: string | null;
  format: string;
  mime: string;
  sampleRate: number | null;
  bitDepth: number | null;
  bitrate: number | null;
  channels: number | null;
  lossless: boolean | null;
  addedAt: number;
  cover: string;
  stars: number | null;
  favorite: boolean;
  tags: Tag[];
}

export interface List {
  id: number;
  groupId: number;
  name: string;
  description: string | null;
  icon: string | null;
  iconSvg: string | null;
  gradient: string | null;
  bgImage: string | null;
  trackCount: number;
}

export interface Group {
  id: number;
  name: string;
  icon: string | null;
  iconSvg: string | null;
  gradient: string | null;
  bgImage: string | null;
  lists: List[];
}

export interface User {
  id: number;
  username: string;
  role: 'admin' | 'user';
}
