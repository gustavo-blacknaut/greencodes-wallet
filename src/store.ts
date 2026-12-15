import { invoke } from '@tauri-apps/api/core';
import type { LangPref } from './i18n';
import type { AssetRef, NetId } from './wallet';

const LEGACY_KEY = 'cofre_vault_v1';
const PREFS_KEY = 'cofre_prefs';
const BOOK_KEY = 'cofre_book';
const GUARD_KEY = 'cofre_guard';
const HISTORY_KEY = 'cofre_history';
const ITERATIONS = 600000;

export type FiatCurrency = 'brl' | 'usd';

export interface VaultData {
  salt: string;
  iv: string;
  ct: string;
}

export interface Prefs {
  cur: FiatCurrency;
  lang: LangPref;
  hideZero: boolean;
  askOnSend: boolean;
  lockMin: number;
  shield: boolean;
  clipGuard: boolean;
  favorites?: AssetRef[];
  ethStables?: boolean;
  testMode?: boolean;
}

export interface HistoryEntry {
  net: NetId;
  test: boolean;
  symbol: string;
  amount: number;
  to: string;
  hash: string;
  fee: number | null;
  feeSymbol: string;
  feeFiat: number | null;
  cur: FiatCurrency;
  at: number;
}

interface GuardState {
  fails: number;
  until: number;
}

interface BookEntry {
  count: number;
  last: number;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const toB64 = (bytes: Uint8Array): string => btoa(String.fromCharCode(...bytes));
const fromB64 = (text: string): Uint8Array<ArrayBuffer> => {
  const raw = atob(text);
  const buf = new ArrayBuffer(raw.length);
  const view = new Uint8Array(buf);
  for (let i = 0; i < raw.length; i++) view[i] = raw.charCodeAt(i);
  return view;
};

function readJson<T extends object>(key: string, fallback: T): T {
  try {
    return { ...fallback, ...JSON.parse(localStorage.getItem(key) || '{}') };
  } catch {
    return { ...fallback };
  }
}

export const prefs: Prefs = readJson<Prefs>(PREFS_KEY, {
  cur: 'brl',
  lang: 'auto',
  hideZero: false,
  askOnSend: true,
  lockMin: 15,
  shield: false,
  clipGuard: true,
});

export const savePrefs = (): void => localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));

async function deriveKey(password: string, salt: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: ITERATIONS, hash: 'SHA-256' },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

async function encrypt(text: string, password: string): Promise<VaultData> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(password, salt);
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoder.encode(text)));
  return { salt: toB64(salt), iv: toB64(iv), ct: toB64(data) };
}

async function decrypt(data: VaultData, password: string): Promise<string> {
  const key = await deriveKey(password, fromB64(data.salt));
  try {
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(data.iv) }, key, fromB64(data.ct));
    return decoder.decode(plain);
  } catch {
    throw new Error('Senha incorreta');
  }
}

let vault: VaultData | null = null;

function parseVault(raw: string | null): VaultData | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<VaultData> | null;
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

export async function init(): Promise<void> {
  const stored = await invoke<string | null>('store_get', { name: 'vault' }).catch(() => null);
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

export const hasVault = (): boolean => !!vault;

export async function createVault(mnemonic: string, password: string): Promise<void> {
  const next = await encrypt(mnemonic, password);
  await invoke('store_set', { name: 'vault', value: JSON.stringify(next) });
  vault = next;
}

const guard: GuardState = readJson<GuardState>(GUARD_KEY, { fails: 0, until: 0 });
const saveGuard = (): void => localStorage.setItem(GUARD_KEY, JSON.stringify(guard));

export async function unlock(password: string): Promise<string> {
  if (!vault) throw new Error('Nenhuma carteira encontrada');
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

export async function changePassword(current: string, next: string): Promise<void> {
  const mnemonic = await unlock(current);
  await createVault(mnemonic, next);
}

export const rememberSupported = (): Promise<boolean> => invoke<boolean>('remember_supported').catch(() => false);
export const rememberGet = (): Promise<string | null> => invoke<string | null>('store_get', { name: 'session' }).catch(() => null);
export const rememberSet = (mnemonic: string): Promise<void> => invoke('store_set', { name: 'session', value: mnemonic });
export const rememberClear = (): Promise<void> => invoke<void>('store_delete', { name: 'session' }).catch(() => {});

export function exportVault(): Promise<boolean> {
  if (!vault) throw new Error('Nenhuma carteira encontrada');
  const payload = JSON.stringify({ app: 'cofre', version: 1, ...vault });
  return invoke<boolean>('backup_export', { data: payload });
}

export async function exportBackup(password: string): Promise<boolean> {
  await unlock(password);
  return exportVault();
}

export async function readBackup(): Promise<VaultData | null> {
  const text = await invoke<string | null>('backup_import');
  if (!text) return null;
  let parsed: { app?: unknown; salt?: unknown; iv?: unknown; ct?: unknown };
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('Arquivo de backup inválido');
  }
  if (
    parsed.app !== 'cofre' ||
    typeof parsed.salt !== 'string' ||
    typeof parsed.iv !== 'string' ||
    typeof parsed.ct !== 'string'
  ) {
    throw new Error('Arquivo de backup inválido');
  }
  return { salt: parsed.salt, iv: parsed.iv, ct: parsed.ct };
}

export async function restoreBackup(backup: VaultData, password: string): Promise<string> {
  const mnemonic = await decrypt(backup, password);
  await invoke('store_set', { name: 'vault', value: JSON.stringify(backup) });
  vault = backup;
  return mnemonic;
}

export async function wipe(): Promise<void> {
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

const book: Record<string, BookEntry> = readJson<Record<string, BookEntry>>(BOOK_KEY, {});

function normalizeAddr(net: NetId, address: string): string {
  const a = String(address ?? '').trim();
  if (['eth', 'bsc', 'pol'].includes(net)) return a.toLowerCase();
  if ((net === 'btc' || net === 'ltc') && /^(bc1|ltc1|tb1|tltc1)/i.test(a)) return a.toLowerCase();
  return a;
}

export const knownAddress = (net: NetId, address: string): boolean =>
  !!(book[`${net}:${normalizeAddr(net, address)}`] || book[`${net}:${address}`]);

export function rememberAddress(net: NetId, address: string): void {
  const key = `${net}:${normalizeAddr(net, address)}`;
  book[key] = { count: (book[key]?.count || 0) + 1, last: Date.now() };
  localStorage.setItem(BOOK_KEY, JSON.stringify(book));
}

export const setCaptureProtection = (on: boolean): Promise<void> =>
  invoke<void>('set_capture_protection', { on }).catch(() => {});

export function history(): HistoryEntry[] {
  try {
    const list = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]');
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export function addHistory(entry: Omit<HistoryEntry, 'at'>): void {
  const list = [{ ...entry, at: Date.now() }, ...history()].slice(0, 500);
  localStorage.setItem(HISTORY_KEY, JSON.stringify(list));
}
