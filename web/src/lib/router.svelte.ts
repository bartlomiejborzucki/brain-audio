/** Minimal history-API router: just the current path, plus overlay handling for the back button. */
class Router {
  path = $state(location.pathname);
  overlays: (() => void)[] = [];

  constructor() {
    addEventListener('popstate', () => {
      const close = this.overlays.pop();
      if (close) {
        close();
        return;
      }
      this.path = location.pathname;
    });
  }

  go(path: string, replace = false) {
    if (path === this.path && !replace) return;
    if (replace) history.replaceState(null, '', path);
    else history.pushState(null, '', path);
    this.path = path;
    this.overlays = [];
  }

  /** Registers an overlay closed by the browser/phone back button. */
  pushOverlay(close: () => void) {
    history.pushState({ overlay: true }, '', location.href);
    this.overlays.push(close);
  }

  /** Close an overlay from the UI: consume its history entry. */
  popOverlay() {
    if (this.overlays.length) history.back();
  }
}

export const router = new Router();
