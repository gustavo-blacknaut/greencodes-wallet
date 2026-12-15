import { I } from './icons';

export const $ = <T extends Element = HTMLElement>(selector: string, root: ParentNode = document): T | null =>
  root.querySelector<T>(selector);

export const $$ = <T extends Element = HTMLElement>(selector: string, root: ParentNode = document): T[] =>
  [...root.querySelectorAll<T>(selector)];

const ENTITIES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export const esc = (value: unknown): string => String(value).replace(/[&<>"']/g, (c) => ENTITIES[c]);

export type ToastKind = 'info' | 'ok' | 'bad';

let toastTimer: ReturnType<typeof setTimeout> | undefined;

export function toast(message: string, kind: ToastKind = 'info'): void {
  let el = $('#toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'toast';
    document.body.append(el);
  }
  el.className = `toast ${kind}`;
  el.textContent = message;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('out'), 2600);
}

export interface ModalOptions {
  size?: string;
  locked?: boolean;
  onClose?: () => void;
}

interface ModalState {
  overlay: HTMLDivElement;
  locked: boolean;
  onClose?: () => void;
}

let current: ModalState | null = null;

export function modal(html: string, { size = '', locked = false, onClose }: ModalOptions = {}): HTMLElement {
  closeModal();
  const overlay = document.createElement('div');
  overlay.className = 'overlay';
  overlay.innerHTML = `<div class="dialog ${size}" role="dialog" aria-modal="true">${html}</div>`;
  overlay.addEventListener('mousedown', (e) => {
    if (e.target === overlay && !current?.locked) closeModal();
  });
  overlay.addEventListener('click', (e) => {
    const target = e.target as Element | null;
    if (target?.closest('[data-close]')) closeModal();
  });
  document.body.append(overlay);
  current = { overlay, locked, onClose };
  $<HTMLInputElement | HTMLTextAreaElement>('input, textarea', overlay)?.focus();
  return $('.dialog', overlay)!;
}

export function closeModal(): void {
  if (!current) return;
  const { overlay, onClose } = current;
  current = null;
  overlay.remove();
  onClose?.();
}

export const isModalLocked = (): boolean => !!current?.locked;

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && current && !current.locked) closeModal();
});

export const dialogHead = (title: string, eyebrow = ''): string => `
  <div class="dialog-head">
    <div>${eyebrow ? `<div class="eyebrow">${eyebrow}</div>` : ''}<h3>${title}</h3></div>
    <button class="icon-btn" data-close aria-label="Fechar">${I.x}</button>
  </div>`;

export function setBusy(button: HTMLButtonElement | null, busy: boolean, label?: string): void {
  if (!button) return;
  if (busy) {
    button.dataset.label = button.innerHTML;
    button.disabled = true;
    button.innerHTML = `<span class="spinner sm"></span>${label || ''}`;
  } else {
    button.disabled = false;
    button.innerHTML = button.dataset.label || button.innerHTML;
  }
}

export function passwordScore(value: string): number {
  let score = 0;
  if (value.length >= 8) score++;
  if (value.length >= 12) score++;
  if (/[A-Z]/.test(value) && /[a-z]/.test(value)) score++;
  if (/\d/.test(value)) score++;
  if (/[^A-Za-z0-9]/.test(value)) score++;
  return Math.min(4, score);
}
