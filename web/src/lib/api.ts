import type { Group, Tag, Track, User } from './types';
import { intern, internAll } from './tracks.svelte';

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

let onUnauthorized: () => void = () => {};
export function setUnauthorizedHandler(fn: () => void) {
  onUnauthorized = fn;
}

export async function request<T>(method: string, url: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const headers: Record<string, string> = {};
  let payload: BodyInit | undefined;
  if (method !== 'GET') headers['x-requested-with'] = 'brain-audio';
  if (body instanceof FormData) {
    payload = body;
  } else if (body !== undefined) {
    headers['content-type'] = 'application/json';
    payload = JSON.stringify(body);
  } else if (method !== 'GET') {
    headers['content-type'] = 'application/json';
    payload = '{}';
  }
  const res = await fetch(url, { method, headers, body: payload, signal, credentials: 'same-origin' });
  if (res.status === 401 && !url.startsWith('/api/auth/login')) onUnauthorized();
  const text = await res.text();
  const data = text ? JSON.parse(text) : {};
  if (!res.ok) throw new ApiError(res.status, data.error ?? `HTTP ${res.status}`);
  return data as T;
}

export const get = <T>(url: string, signal?: AbortSignal) => request<T>('GET', url, undefined, signal);
export const post = <T>(url: string, body?: unknown) => request<T>('POST', url, body);
export const patch = <T>(url: string, body?: unknown) => request<T>('PATCH', url, body);
export const put = <T>(url: string, body?: unknown) => request<T>('PUT', url, body);
export const del = <T>(url: string) => request<T>('DELETE', url);

const qs = (params: Record<string, string | number | undefined | null>) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : '';
};

export const api = {
  me: () => get<{ user: User }>('/api/auth/me'),
  login: (username: string, password: string) => post<{ user: User }>('/api/auth/login', { username, password }),
  logout: () => post('/api/auth/logout'),
  changePassword: (currentPassword: string, newPassword: string) =>
    post('/api/auth/password', { currentPassword, newPassword }),
  groups: () => get<{ groups: Group[] }>('/api/groups'),
  async tracks(params: { q?: string; source?: string; sort?: string; limit?: number; offset?: number }, signal?: AbortSignal) {
    const r = await get<{ total: number; tracks: Track[] }>(`/api/tracks${qs(params)}`, signal);
    return { total: r.total, tracks: internAll(r.tracks) };
  },
  async queue(source: string, count: number, exclude: number[] = []) {
    const r = await get<{ total: number; tracks: Track[] }>(
      `/api/queue${qs({ source, count, exclude: exclude.slice(-400).join(',') })}`,
    );
    return { total: r.total, tracks: internAll(r.tracks) };
  },
  details: (id: number) => get<TrackDetails>(`/api/tracks/${id}/details`),
  async rate(id: number, body: { stars?: number | null; favorite?: boolean }) {
    const r = await put<{ stars: number | null; favorite: boolean }>(`/api/tracks/${id}/rating`, body);
    intern({ id, ...r } as Track);
    return r;
  },
  tags: () => get<{ tags: Tag[] }>('/api/tags'),
  createTag: (name: string, color?: string | null) => post<{ tag: Tag }>('/api/tags', { name, color }),
  async addTag(trackId: number, tagId: number) {
    const r = await post<{ track: Track }>(`/api/tracks/${trackId}/tags`, { tagId });
    return intern(r.track);
  },
  async removeTag(trackId: number, tagId: number) {
    const r = await del<{ track: Track | null }>(`/api/tracks/${trackId}/tags/${tagId}`);
    return r.track ? intern(r.track) : null;
  },
  play: (trackId: number, listId: number | null, seconds: number) => post('/api/plays', { trackId, listId, seconds }),
  async history(limit = 50) {
    const r = await get<{ history: { playedAt: number; seconds: number; listId: number | null; track: Track }[] }>(
      `/api/me/history?limit=${limit}`,
    );
    return r.history.map((h) => ({ ...h, track: intern(h.track) }));
  },
  stats: () => get<{ plays: number; seconds: number; rated: number; favorites: number }>('/api/me/stats'),
};

export interface TrackDetails {
  file: { path: string; size: number; modified: number; addedAt: number };
  error?: string;
  format?: Record<string, unknown>;
  common?: Record<string, unknown>;
}
