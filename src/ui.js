import { I } from './icons.js';

export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (value) => String(value).replace(/[&<>"']/g, (c) => ENTITIES[c]);

let toastTimer;

export function toast(message, kind = 'info') {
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

let current = null;

export function modal(html, { size = '', locked = false, onClose } = {}) {
  closeModal();
  const overlay = document.createElement('div');
  overlay.className = 'overlay';
  overlay.innerHTML = `<div class="dialog ${size}" role="dialog" aria-modal="true">${html}</div>`;
  overlay.addEventListener('mousedown', (e) => {
    if (e.target === overlay && !current?.locked) closeModal();
  });
  overlay.addEventListener('click', (e) => {
    if (e.target.closest('[data-close]')) closeModal();
  });
  document.body.append(overlay);
  current = { overlay, locked, onClose };
  $('input, textarea', overlay)?.focus();
  return $('.dialog', overlay);
}

export function closeModal() {
  if (!current) return;
  const { overlay, onClose } = current;
  current = null;
  overlay.remove();
  onClose?.();
}

export const isModalLocked = () => !!current?.locked;

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && current && !current.locked) closeModal();
});

export const dialogHead = (title, eyebrow = '') => `
  <div class="dialog-head">
    <div>${eyebrow ? `<div class="eyebrow">${eyebrow}</div>` : ''}<h3>${title}</h3></div>
    <button class="icon-btn" data-close aria-label="Fechar">${I.x}</button>
  </div>`;

export function setBusy(button, busy, label) {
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

export function passwordScore(value) {
  let score = 0;
  if (value.length >= 8) score++;
  if (value.length >= 12) score++;
  if (/[A-Z]/.test(value) && /[a-z]/.test(value)) score++;
  if (/\d/.test(value)) score++;
  if (/[^A-Za-z0-9]/.test(value)) score++;
  return Math.min(4, score);
}
