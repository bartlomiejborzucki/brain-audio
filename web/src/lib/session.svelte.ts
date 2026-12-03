import { api, setUnauthorizedHandler } from './api';
import type { User } from './types';

class Session {
  user = $state<User | null>(null);
  ready = $state(false);

  async load() {
    try {
      this.user = (await api.me()).user;
    } catch {
      this.user = null;
    } finally {
      this.ready = true;
    }
  }

  async login(username: string, password: string) {
    this.user = (await api.login(username, password)).user;
  }

  async logout() {
    try {
      await api.logout();
    } finally {
      this.user = null;
      // Drop cached API responses that belong to this user.
      if ('caches' in window) await caches.delete('api').catch(() => {});
    }
  }
}

export const session = new Session();
setUnauthorizedHandler(() => {
  session.user = null;
});
