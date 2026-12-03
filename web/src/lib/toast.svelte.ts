export interface Toast {
  id: number;
  text: string;
  kind: 'info' | 'error';
}

class Toasts {
  items = $state<Toast[]>([]);
  private seq = 0;

  show(text: string, kind: Toast['kind'] = 'info', ms = 3500) {
    const id = ++this.seq;
    this.items.push({ id, text, kind });
    setTimeout(() => this.dismiss(id), ms);
  }

  error(err: unknown) {
    this.show(err instanceof Error ? err.message : String(err), 'error', 5000);
  }

  dismiss(id: number) {
    this.items = this.items.filter((t) => t.id !== id);
  }
}

export const toasts = new Toasts();
