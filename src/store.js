import { invoke } from '@tauri-apps/api/core';

const LEGACY_KEY = 'cofre_vault_v1';
const PREFS_KEY = 'cofre_prefs';
const BOOK_KEY = 'cofre_book';
const GUARD_KEY = 'cofre_guard';
const HISTORY_KEY = 'cofre_history';
const ITERATIONS = 600000;

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const toB64 = (bytes) => btoa(String.fromCharCode(...bytes));
const fromB64 = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

function readJson(key, fallback) {
  try {
    return { ...fallback, ...JSON.parse(localStorage.getItem(key) || '{}') };
  } catch {
    return { ...fallback };
  }
}

export const prefs = readJson(PREFS_KEY, {
  cur: 'brl',
  hideZero: false,
  askOnSend: true,
  lockMin: 15,
  shield: false,
  clipGuard: true,
});

export const savePrefs = () => localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));

async function deriveKey(password, salt) {
  const base = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: ITERATIONS, hash: 'SHA-256' },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

async function encrypt(text, password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(password, salt);
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoder.encode(text)));
  return { salt: toB64(salt), iv: toB64(iv), ct: toB64(data) };
}

async function decrypt(vault, password) {
  const key = await deriveKey(password, fromB64(vault.salt));
  try {
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(vault.iv) }, key, fromB64(vault.ct));
    return decoder.decode(plain);
  } catch {
    throw new Error('Senha incorreta');
  }
}

let vault = null;

function parseVault(raw) {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (
      parsed &&
      typeof parsed === 'object' &&
      typeof parsed.salt === 'string' &&
      typeof parsed.iv === 'string' &&
      typeof parsed.ct === 'string'
    ) {
      return { salt: parsed.salt, iv: parsed.iv, ct: parsed.ct };
    }
  } catch {
    return null;
  }
  return null;
}

export async function init() {
  const stored = await invoke('store_get', { name: 'vault' }).catch(() => null);
  const parsedStored = parseVault(stored);
  if (parsedStored) {
    vault = parsedStored;
    return;
  }
  const legacy = localStorage.getItem(LEGACY_KEY);
  const parsedLegacy = parseVault(legacy);
  if (parsedLegacy) {
    await invoke('store_set', { name: 'vault', value: JSON.stringify(parsedLegacy) });
    localStorage.removeItem(LEGACY_KEY);
    vault = parsedLegacy;
  }
}

export const hasVault = () => !!vault;

export async function createVault(mnemonic, password) {
  const next = await encrypt(mnemonic, password);
  await invoke('store_set', { name: 'vault', value: JSON.stringify(next) });
  vault = next;
}

const guard = readJson(GUARD_KEY, { fails: 0, until: 0 });
const saveGuard = () => localStorage.setItem(GUARD_KEY, JSON.stringify(guard));

export async function unlock(password) {
  const wait = guard.until - Date.now();
  if (wait > 0) throw new Error(`Muitas tentativas. Aguarde ${Math.ceil(wait / 1000)}s.`);
  try {
    const mnemonic = await decrypt(vault, password);
    guard.fails = 0;
    guard.until = 0;
    saveGuard();
    return mnemonic;
  } catch (err) {
    guard.fails += 1;
    if (guard.fails >= 5) guard.until = Date.now() + Math.min(300000, 15000 * 2 ** (guard.fails - 5));
    saveGuard();
    throw err;
  }
}

export async function changePassword(current, next) {
  const mnemonic = await unlock(current);
  await createVault(mnemonic, next);
}

export const rememberSupported = () => invoke('remember_supported').catch(() => false);
export const rememberGet = () => invoke('store_get', { name: 'session' }).catch(() => null);
export const rememberSet = (mnemonic) => invoke('store_set', { name: 'session', value: mnemonic });
export const rememberClear = () => invoke('store_delete', { name: 'session' }).catch(() => {});

export function exportVault() {
  if (!vault) throw new Error('Nenhuma carteira encontrada');
  const payload = JSON.stringify({ app: 'cofre', version: 1, ...vault });
  return invoke('backup_export', { data: payload });
}

export async function exportBackup(password) {
  await unlock(password);
  return exportVault();
}

export async function readBackup() {
  const text = await invoke('backup_import');
  if (!text) return null;
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('Arquivo de backup inválido');
  }
  if (parsed.app !== 'cofre' || !parsed.salt || !parsed.iv || !parsed.ct) {
    throw new Error('Arquivo de backup inválido');
  }
  return { salt: parsed.salt, iv: parsed.iv, ct: parsed.ct };
}

export async function restoreBackup(backup, password) {
  const mnemonic = await decrypt(backup, password);
  await invoke('store_set', { name: 'vault', value: JSON.stringify(backup) });
  vault = backup;
  return mnemonic;
}

export async function wipe() {
  await invoke('store_delete', { name: 'vault' });
  await rememberClear();
  localStorage.removeItem(BOOK_KEY);
  localStorage.removeItem(GUARD_KEY);
  localStorage.removeItem(HISTORY_KEY);
  for (const k of Object.keys(book)) delete book[k];
  guard.fails = 0;
  guard.until = 0;
  vault = null;
}

const book = readJson(BOOK_KEY, {});

function normalizeAddr(net, address) {
  const a = String(address ?? '').trim();
  if (['eth', 'bsc', 'pol'].includes(net)) return a.toLowerCase();
  if ((net === 'btc' || net === 'ltc') && /^(bc1|ltc1|tb1|tltc1)/i.test(a)) return a.toLowerCase();
  return a;
}

export const knownAddress = (net, address) =>
  !!(book[`${net}:${normalizeAddr(net, address)}`] || book[`${net}:${address}`]);

export function rememberAddress(net, address) {
  const key = `${net}:${normalizeAddr(net, address)}`;
  book[key] = { count: (book[key]?.count || 0) + 1, last: Date.now() };
  localStorage.setItem(BOOK_KEY, JSON.stringify(book));
}

export const setCaptureProtection = (on) =>
  invoke('set_capture_protection', { on }).catch(() => {});

export function history() {
  try {
    const list = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]');
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export function addHistory(entry) {
  const list = [{ ...entry, at: Date.now() }, ...history()].slice(0, 500);
  localStorage.setItem(HISTORY_KEY, JSON.stringify(list));
}
