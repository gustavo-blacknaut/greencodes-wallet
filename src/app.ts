import QRCode from 'qrcode';
import { openUrl } from '@tauri-apps/plugin-opener';
import { readText, writeText } from '@tauri-apps/plugin-clipboard-manager';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import * as W from './wallet';
import * as store from './store';
import { POPULAR } from './catalog';
import logoUrl from './assets/logo.png';
import { I, logo, hasLogo, colorFor, avatar, type IconName } from './icons';
import { $, $$, esc, toast, modal, closeModal, isModalLocked, dialogHead, setBusy, passwordScore } from './ui';
import { t as tr, localeFor, type I18nKey, type LangPref } from './i18n';

const P = store.prefs;
const t = (key: I18nKey, vars?: Record<string, string>): string => tr(P.lang, key, vars);
const locale = (): string => localeFor(P.lang);
const root = document.getElementById('app')!;

type ViewName = 'portfolio' | 'send' | 'receive' | 'history' | 'settings';

interface AppState {
  acc: W.Accounts | null;
  view: ViewName;
  bal: Record<string, number | null>;
  prices: W.PriceMap | null;
  loading: boolean;
  online: boolean;
  activity: number;
  sendId: string | null;
  recvNet: W.NetId;
  draft: { to: string; amount: string };
  fee: number | null;
  canRemember: boolean;
  remembered: boolean;
  autostart: boolean;
}

const S: AppState = {
  acc: null,
  view: 'portfolio',
  bal: {},
  prices: null,
  loading: false,
  online: true,
  activity: Date.now(),
  sendId: null,
  recvNet: 'sol',
  draft: { to: '', amount: '' },
  fee: null,
  canRemember: false,
  remembered: false,
  autostart: false,
};

const cleanText = (value: unknown, max: number): string =>
  String(value ?? '').replace(/[^\p{L}\p{N} ._$()+-]/gu, '').trim().slice(0, max);

const cleanImage = (url: unknown): string | null =>
  typeof url === 'string' && /^https:\/\/(coin-images|assets)\.coingecko\.com\/[\w\-./%]+$/.test(url) ? url : null;

function toRef(a: W.AssetRef | W.Asset): W.AssetRef {
  if (a.native) return { net: a.net, native: true };
  const decimals = Number(a.decimals);
  return {
    net: a.net,
    symbol: cleanText(a.symbol, 12).toUpperCase() || 'TOKEN',
    name: cleanText(a.name, 40) || 'Token',
    address: a.address!,
    decimals: Number.isInteger(decimals) && decimals >= 0 && decimals <= 36 ? decimals : 0,
    cg: a.cg ? cleanText(a.cg, 80) : null,
    image: cleanImage(a.image),
    unverified: !!a.unverified,
  };
}

const unique = (list: W.Asset[]): W.Asset[] => [...new Map(list.map((a) => [a.id, a])).values()];
const favoriteRefs = (): W.AssetRef[] => P.favorites || W.DEFAULT_FAVORITES;
const favorites = (): W.Asset[] => favoriteRefs().map((r) => W.resolveAsset(toRef(r)));

function trackedAssets(): W.Asset[] {
  if (W.testMode) return W.TEST_ASSETS.map(W.resolveAsset);
  const nets = Object.keys(W.NETS) as W.NetId[];
  return unique([...favorites(), ...nets.map(W.nativeAsset)]);
}

function migrateFavorites(): void {
  if (!P.favorites || P.ethStables) return;
  const extra = W.DEFAULT_FAVORITES.filter((r) => r.net === 'eth' && !r.native);
  const ids = new Set(P.favorites.map((r) => W.resolveAsset(toRef(r)).id));
  P.favorites = [...P.favorites, ...extra.filter((r) => !ids.has(W.resolveAsset(toRef(r)).id))];
  P.ethStables = true;
  store.savePrefs();
}
migrateFavorites();

const isFavorite = (a: W.Asset): boolean => W.testMode || favorites().some((f) => f.id === a.id);
const visibleAssets = (): W.Asset[] => trackedAssets().filter((a) => isFavorite(a) || (S.bal[a.id] || 0) > 0);
const findAsset = (id: string | null): W.Asset | undefined => trackedAssets().find((a) => a.id === id);

function toggleFavorite(a: W.Asset): boolean {
  const refs = favoriteRefs().map(toRef);
  const id = W.resolveAsset(toRef(a)).id;
  const exists = refs.some((r) => W.resolveAsset(r).id === id);
  P.favorites = exists ? refs.filter((r) => W.resolveAsset(r).id !== id) : [...refs, toRef(a)];
  store.savePrefs();
  return !exists;
}

const fiat = (v: number): string =>
  new Intl.NumberFormat(locale(), { style: 'currency', currency: P.cur.toUpperCase() }).format(v || 0);
const num = (v: number, max = 6): string => new Intl.NumberFormat(locale(), { maximumFractionDigits: max }).format(v || 0);
const pct = (v: number): string => `${v >= 0 ? '+' : ''}${v.toFixed(2).replace('.', ',')}%`;
const priceOf = (a: W.Asset): number | null => (a.cg ? S.prices?.[a.cg]?.[P.cur] ?? null : null);
const changeOf = (a: W.Asset): number | null => (a.cg ? S.prices?.[a.cg]?.[`${P.cur}_24h_change`] ?? null : null);
const valueOf = (a: W.Asset): number => (S.bal[a.id] || 0) * (priceOf(a) || 0);
const fixed = (v: number, decimals: number): string => v.toFixed(Math.min(decimals, 9)).replace(/\.?0+$/, '') || '0';
const netName = (net: W.NetId): string => W.NETS[net]?.name || net;

const chunk = (address: string): string =>
  (address.match(/.{1,4}/g) || [address])
    .map((part, i, all) => `<span class="${i === 0 || i === all.length - 1 ? 'hl' : ''}">${esc(part)}</span>`)
    .join('');

function face(a: W.Asset): string {
  const official = a.native || ['tether', 'usd-coin'].includes(a.cg || '') || (W.testMode && a.symbol === 'USDC');
  if (official && hasLogo(a.symbol)) return logo(a.symbol);
  if (a.image) return `<img src="${esc(a.image)}" alt="" loading="lazy">`;
  return avatar(esc(a.symbol));
}

const coin = (a: W.Asset, size = 36): string =>
  `<span class="coin" style="--s:${size}px">${face(a)}${
    a.native ? '' : `<span class="coin-net">${logo(W.NETS[a.net]?.symbol || 'SOL')}</span>`
  }</span>`;

const seedGrid = (mnemonic: string): string =>
  `<ol class="seed-grid">${mnemonic
    .split(' ')
    .map((w, i) => `<li><span>${String(i + 1).padStart(2, '0')}</span>${esc(w)}</li>`)
    .join('')}</ol>`;

const brandHtml = (): string => `<div class="brand" title="GreenCodes Wallet"><img class="mark" src="${logoUrl}" alt="GreenCodes"></div>`;

async function openLink(url: string): Promise<void> {
  try {
    await openUrl(url);
  } catch {
    toast('Não foi possível abrir o navegador', 'bad');
  }
}

let clipperOpen = false;
let copySeq = 0;

function clipperAlert(expected: string, found: string): void {
  if (clipperOpen) return;
  clipperOpen = true;
  modal(
    `${dialogHead('Área de transferência adulterada', 'ALERTA DE SEGURANÇA')}
    <div class="danger-box">${I.alert}<div>Você copiou um endereço e, segundos depois, ele foi trocado por outro.
      Esse é o comportamento de um <b>clipper</b>, um malware que desvia criptomoedas.</div></div>
    <dl class="kv">
      <div class="stack"><dt>Copiado</dt><dd class="mono">${esc(expected)}</dd></div>
      <div class="stack"><dt>Encontrado</dt><dd class="mono bad">${esc(found)}</dd></div>
    </dl>
    <p class="muted">Não envie nem receba fundos neste computador até fazer uma varredura completa com um antivírus atualizado.</p>
    <div class="dialog-foot"><button class="btn pri" data-close>Entendi</button></div>`,
    { size: 'md', onClose: () => { clipperOpen = false; } },
  );
}

async function copyText(text: string, guarded = false): Promise<void> {
  const seq = ++copySeq;
  try {
    await writeText(text);
  } catch {
    await navigator.clipboard.writeText(text);
  }
  toast('Copiado para a área de transferência', 'ok');
  if (!guarded || !P.clipGuard) return;
  for (const delay of [800, 2500]) {
    setTimeout(async () => {
      if (seq !== copySeq) return;
      const now = (await readText().catch(() => '')).trim();
      if (seq !== copySeq) return;
      if (now && now !== text && W.looksLikeAddress(now)) clipperAlert(text, now);
    }, delay);
  }
}

function confirmPassword(
  title: string,
  description: string,
  cta = 'Confirmar',
): Promise<{ mnemonic: string; password: string } | null> {
  return new Promise((resolve) => {
    let done = false;
    const dlg = modal(
      `${dialogHead(title, 'CONFIRME SUA SENHA')}
      <p class="muted">${description}</p>
      <div class="field"><label>Senha</label><input type="password" id="cp-pw" autocomplete="current-password"></div>
      <div class="err" id="cp-err"></div>
      <div class="dialog-foot"><button class="btn ghost" data-close>Cancelar</button><button class="btn pri" id="cp-go">${cta}</button></div>`,
      { onClose: () => { if (!done) resolve(null); } },
    );
    let submitting = false;
    const submit = async () => {
      if (submitting) return;
      submitting = true;
      const btn = $<HTMLButtonElement>('#cp-go', dlg);
      setBusy(btn, true);
      try {
        const password = $<HTMLInputElement>('#cp-pw', dlg)!.value;
        const mnemonic = await store.unlock(password);
        done = true;
        resolve({ mnemonic, password });
        closeModal();
      } catch (err) {
        submitting = false;
        setBusy(btn, false);
        $('#cp-err', dlg)!.textContent = err instanceof Error ? err.message : String(err);
      }
    };
    $('#cp-go', dlg)!.onclick = submit;
    $<HTMLInputElement>('#cp-pw', dlg)!.onkeydown = (e) => { if (e.key === 'Enter') submit(); };
  });
}

function splitLayout(content: string): void {
  root.innerHTML = `
  <div class="split">
    <section class="split-art">
      ${brandHtml()}
      <div class="art-body">
        <div class="eyebrow">GREENCODES LABS</div>
        <h1 class="display">${t('split.title')}</h1>
        <p class="lead">${t('split.lead')}</p>
      </div>
      <dl class="facts">
        <div><dt>AES-256</dt><dd>${t('split.fact.aes')}</dd></div>
        <div><dt>DPAPI</dt><dd>${t('split.fact.dpapi')}</dd></div>
        <div><dt>${t('split.fact.nets')}</dt><dd>${t('split.fact.seed')}</dd></div>
      </dl>
    </section>
    <section class="split-form"><div class="form-box fade">${content}</div></section>
  </div>`;
}

function welcome(): void {
  store.setCaptureProtection(P.shield);
  splitLayout(`
    <div class="eyebrow">${t('welcome.eyebrow')}</div>
    <h2>${t('welcome.title')}</h2>
    <p class="muted">${t('welcome.desc')}</p>
    <div class="choice-list">
      <button class="choice" id="w-new">${I.key}<div><b>${t('welcome.new')}</b><span>${t('welcome.new.desc')}</span></div></button>
      <button class="choice" id="w-import">${I.down}<div><b>${t('welcome.import')}</b><span>${t('welcome.import.desc')}</span></div></button>
      <button class="choice" id="w-backup">${I.save}<div><b>${t('welcome.backup')}</b><span>${t('welcome.backup.desc')}</span></div></button>
    </div>`);
  $('#w-new')!.onclick = () => createView(W.newMnemonic());
  $('#w-import')!.onclick = importView;
  $('#w-backup')!.onclick = restoreView;
}

function createView(mnemonic: string): void {
  store.setCaptureProtection(true);
  splitLayout(`
    <button class="back" id="back">Voltar</button>
    <div class="eyebrow">PASSO 1 DE 3</div>
    <h2>Palavras de recuperação</h2>
    <p class="muted">Anote as 24 palavras no papel, na ordem. Elas são a única forma de recuperar seus fundos.</p>
    <div class="seed blur" id="seed">${seedGrid(mnemonic)}<button class="seed-reveal" id="reveal">${I.eye}Mostrar palavras</button></div>
    <ul class="rules">
      <li>Não tire foto nem print</li>
      <li>Não salve em arquivo, e-mail ou nuvem</li>
      <li>Ninguém de suporte vai pedir essas palavras</li>
    </ul>
    <label class="check"><input type="checkbox" id="saved"><span>Anotei as 24 palavras em papel</span></label>
    <button class="btn pri wide" id="next" disabled>Continuar</button>`);
  $('#back')!.onclick = welcome;
  $('#reveal')!.onclick = () => $('#seed')!.classList.remove('blur');
  $<HTMLInputElement>('#saved')!.onchange = (e) => {
    $<HTMLButtonElement>('#next')!.disabled = !(e.target as HTMLInputElement).checked;
  };
  $('#next')!.onclick = () => confirmView(mnemonic);
}

function randomPositions(count: number): number[] {
  const picked = new Set<number>();
  const buf = new Uint32Array(1);
  while (picked.size < count) {
    crypto.getRandomValues(buf);
    picked.add(buf[0] % 24);
  }
  return [...picked].sort((a, b) => a - b);
}

function confirmView(mnemonic: string): void {
  const words = mnemonic.split(' ');
  const positions = randomPositions(3);
  splitLayout(`
    <button class="back" id="back">Voltar</button>
    <div class="eyebrow">PASSO 2 DE 3</div>
    <h2>Confirme as palavras</h2>
    <p class="muted">Digite as palavras pedidas para garantir que a anotação está correta.</p>
    ${positions
      .map((i) => `<div class="field"><label>Palavra ${String(i + 1).padStart(2, '0')}</label><input data-pos="${i}" autocomplete="off" spellcheck="false"></div>`)
      .join('')}
    <div class="err" id="err"></div>
    <button class="btn pri wide" id="next">Confirmar</button>`);
  $('#back')!.onclick = () => createView(mnemonic);
  $<HTMLInputElement>('input')?.focus();
  $('#next')!.onclick = () => {
    const ok = $$<HTMLInputElement>('[data-pos]').every((el) => el.value.trim().toLowerCase() === words[Number(el.dataset.pos)]);
    if (!ok) {
      $('#err')!.textContent = 'Alguma palavra não confere. Verifique sua anotação.';
      return;
    }
    passwordView(mnemonic, 'PASSO 3 DE 3');
  };
}

function bindMeter(input: HTMLInputElement, meter: HTMLElement): void {
  input.addEventListener('input', () => {
    meter.dataset.score = String(input.value ? passwordScore(input.value) : 0);
  });
}

function rememberBox(): string {
  return S.canRemember
    ? `<label class="check"><input type="checkbox" id="rem"><span>Abrir sem senha neste computador
        <small>Protegido pelo Windows. Outro usuário ou outro PC não consegue abrir.</small></span></label>`
    : '';
}

async function applyRemember(mnemonic: string | null, wanted: boolean): Promise<void> {
  if (wanted && mnemonic) {
    await store.rememberSet(mnemonic);
    P.lockMin = 0;
    store.savePrefs();
  } else {
    await store.rememberClear();
  }
  S.remembered = wanted;
}

function passwordView(mnemonic: string, step: string): void {
  store.setCaptureProtection(P.shield);
  splitLayout(`
    <div class="eyebrow">${step}</div>
    <h2>Defina uma senha</h2>
    <p class="muted">Ela criptografa a carteira neste computador. Se esquecer, restaure com as palavras de recuperação.</p>
    <div class="field"><label>Senha</label><input type="password" id="p1" autocomplete="new-password">
      <div class="meter" id="meter" data-score="0"><i></i><i></i><i></i><i></i></div></div>
    <div class="field"><label>Confirmar senha</label><input type="password" id="p2" autocomplete="new-password"></div>
    ${rememberBox()}
    <div class="err" id="err"></div>
    <button class="btn pri wide" id="go">Criar carteira</button>`);
  const p1El = $<HTMLInputElement>('#p1')!;
  const p2El = $<HTMLInputElement>('#p2')!;
  bindMeter(p1El, $('#meter')!);
  p1El.focus();
  let submitting = false;
  const submit = async () => {
    if (submitting) return;
    const p1 = p1El.value;
    if (p1.length < 8) return void ($('#err')!.textContent = 'Use pelo menos 8 caracteres.');
    if (p1 !== p2El.value) return void ($('#err')!.textContent = 'As senhas não conferem.');
    submitting = true;
    const btn = $<HTMLButtonElement>('#go');
    setBusy(btn, true, 'Criptografando');
    try {
      await store.createVault(mnemonic, p1);
      await applyRemember(mnemonic, !!$<HTMLInputElement>('#rem')?.checked);
      enter(mnemonic);
      offerKeyFile();
    } catch (err) {
      submitting = false;
      setBusy(btn, false);
      $('#err')!.textContent = err instanceof Error ? err.message : String(err);
    }
  };
  $('#go')!.onclick = submit;
  p2El.onkeydown = (e) => { if (e.key === 'Enter') submit(); };
}

function offerKeyFile(): void {
  const dlg = modal(`${dialogHead('Salvar arquivo de chaves', 'RECOMENDADO')}
    <p class="muted">Gera um arquivo .gcwallet criptografado com a sua senha. Guarde num pendrive ou fora deste PC. Para restaurar, use "Importar arquivo de chaves" na tela inicial.</p>
    <div class="dialog-foot"><button class="btn ghost" id="k-later">Depois</button><button class="btn pri" id="k-save">${I.save}Salvar arquivo</button></div>`);
  $('#k-later', dlg)!.onclick = closeModal;
  $('#k-save', dlg)!.onclick = async () => {
    try {
      if (await store.exportVault()) {
        closeModal();
        toast('Arquivo de chaves salvo', 'ok');
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), 'bad');
    }
  };
}

function importView(): void {
  splitLayout(`
    <button class="back" id="back">Voltar</button>
    <div class="eyebrow">IMPORTAR</div>
    <h2>Restaurar com palavras</h2>
    <p class="muted">Digite as 12 ou 24 palavras separadas por espaço. Compatível com Phantom, Solflare e MetaMask.</p>
    <textarea id="words" class="mono" rows="5" spellcheck="false" autocomplete="off" placeholder="palavra1 palavra2 palavra3 ..."></textarea>
    <div class="hint" id="count">0 palavras</div>
    <div class="err" id="err"></div>
    <button class="btn pri wide" id="next">Continuar</button>`);
  $('#back')!.onclick = () => (store.hasVault() ? unlockView() : welcome());
  const words = $<HTMLTextAreaElement>('#words')!;
  words.focus();
  words.oninput = () => {
    const n = W.normalize(words.value).split(' ').filter(Boolean).length;
    $('#count')!.textContent = `${n} ${n === 1 ? 'palavra' : 'palavras'}`;
  };
  $('#next')!.onclick = () => {
    const mnemonic = W.normalize(words.value);
    if (!W.isValidMnemonic(mnemonic)) {
      $('#err')!.textContent = 'Palavras inválidas. Confira a ortografia e a ordem.';
      return;
    }
    passwordView(mnemonic, 'QUASE LÁ');
  };
}

async function restoreView(): Promise<void> {
  let backup: store.VaultData | null;
  try {
    backup = await store.readBackup();
  } catch (err) {
    toast(err instanceof Error ? err.message : String(err), 'bad');
    return;
  }
  if (!backup) return;
  splitLayout(`
    <button class="back" id="back">Voltar</button>
    <div class="eyebrow">IMPORTAR CHAVES</div>
    <h2>Senha do backup</h2>
    <p class="muted">Digite a senha que estava em uso quando o backup foi exportado.</p>
    <div class="field"><label>Senha</label><input type="password" id="pw" autocomplete="current-password"></div>
    ${rememberBox()}
    <div class="err" id="err"></div>
    <button class="btn pri wide" id="go">Restaurar</button>`);
  $('#back')!.onclick = () => (store.hasVault() ? unlockView() : welcome());
  const pw = $<HTMLInputElement>('#pw')!;
  pw.focus();
  let submitting = false;
  const submit = async () => {
    if (submitting) return;
    submitting = true;
    const btn = $<HTMLButtonElement>('#go');
    setBusy(btn, true, 'Verificando');
    try {
      const mnemonic = await store.restoreBackup(backup, pw.value);
      await applyRemember(mnemonic, !!$<HTMLInputElement>('#rem')?.checked);
      enter(mnemonic);
    } catch (err) {
      submitting = false;
      setBusy(btn, false);
      $('#err')!.textContent = err instanceof Error ? err.message : String(err);
    }
  };
  $('#go')!.onclick = submit;
  pw.onkeydown = (e) => { if (e.key === 'Enter') submit(); };
}

function unlockView(): void {
  store.setCaptureProtection(P.shield);
  splitLayout(`
    <div class="eyebrow">${t('unlock.eyebrow')}</div>
    <h2>${t('unlock.title')}</h2>
    <p class="muted">${t('unlock.desc')}</p>
    <div class="field"><label>${t('unlock.password')}</label><input type="password" id="pw" autocomplete="current-password"></div>
    <div class="err" id="err"></div>
    <button class="btn pri wide" id="go">${t('unlock.btn')}</button>
    <button class="link" id="forgot">${t('unlock.forgot')}</button>`);
  const pw = $<HTMLInputElement>('#pw')!;
  pw.focus();
  let submitting = false;
  const submit = async () => {
    if (submitting) return;
    submitting = true;
    const btn = $<HTMLButtonElement>('#go');
    setBusy(btn, true, 'Abrindo');
    try {
      enter(await store.unlock(pw.value));
    } catch (err) {
      submitting = false;
      setBusy(btn, false);
      $('#err')!.textContent = err instanceof Error ? err.message : String(err);
      pw.select();
    }
  };
  $('#go')!.onclick = submit;
  pw.onkeydown = (e) => { if (e.key === 'Enter') submit(); };
  $('#forgot')!.onclick = () => {
    const dlg = modal(`${dialogHead('Esqueceu a senha?', 'RECUPERAÇÃO')}
      <p class="muted">A senha não pode ser recuperada. Restaure a carteira com as palavras de recuperação ou com um backup .gcwallet e defina uma senha nova.</p>
      <div class="dialog-foot"><button class="btn ghost" id="f-backup">${I.save}Usar backup</button><button class="btn pri" id="f-words">Usar palavras</button></div>`);
    $('#f-words', dlg)!.onclick = () => { closeModal(); importView(); };
    $('#f-backup', dlg)!.onclick = () => { closeModal(); restoreView(); };
  };
}

function enter(mnemonic: string): void {
  S.acc = W.deriveAccounts(mnemonic);
  S.view = 'portfolio';
  S.activity = Date.now();
  S.loading = false;
  store.setCaptureProtection(P.shield);
  render();
  refresh({ force: true });
}

function lock(): void {
  refreshSeq++;
  S.loading = false;
  S.acc = null;
  S.bal = {};
  S.draft = { to: '', amount: '' };
  closeModal();
  unlockView();
}

const NAV: [ViewName, I18nKey, IconName][] = [
  ['portfolio', 'nav.portfolio', 'grid'],
  ['send', 'nav.send', 'up'],
  ['receive', 'nav.receive', 'down'],
  ['history', 'nav.history', 'clock'],
  ['settings', 'nav.settings', 'gear'],
];

const statusHtml = (): string =>
  `<div class="net-status ${S.online ? 'ok' : 'off'}"><i></i>${t(S.online ? 'status.online' : 'status.offline')}</div>`;

function render(): void {
  if (!S.acc) return;
  root.innerHTML = `
  <div class="shell">
    <aside class="sidebar">
      <div class="side-top">${brandHtml()}<div class="side-name">GreenCodes <em>Wallet</em></div></div>
      <button class="side-card${W.testMode ? ' test' : ''}" data-view="portfolio">
        <small>${t(W.testMode ? 'side.test' : 'side.total')}</small>
        <b>${W.testMode ? 'Solana Devnet' : S.prices ? fiat(trackedAssets().reduce((sum, a) => sum + valueOf(a), 0)) : '—'}</b>
      </button>
      <div class="nav-label">${t('side.menu')}</div>
      <nav class="nav">${NAV.map(
        ([id, key, icon]) =>
          `<button class="nav-item${S.view === id ? ' on' : ''}" data-view="${id}">${I[icon]}<span>${t(key)}</span></button>`,
      ).join('')}</nav>
      <div class="sidebar-foot">
        <button class="nav-item" id="lock">${I.lock}<span>${t('nav.lock')}</span></button>
        <div class="made-by">GreenCodes Labs · v1.3</div>
      </div>
    </aside>
    <div id="status" class="status-corner">${statusHtml()}</div>
    <main class="content" id="content"></main>
  </div>`;
  $$('[data-view]').forEach((b) => { b.onclick = () => go(b.dataset.view as ViewName); });
  $('#lock')!.onclick = lock;
  VIEWS[S.view]();
}

function go(view: ViewName): void {
  S.view = view;
  render();
}

let refreshSeq = 0;

async function refresh({ force = false } = {}): Promise<void> {
  if (!S.acc || (S.loading && !force)) return;
  const seq = ++refreshSeq;
  const acc = S.acc;
  const mode = W.testMode;
  const assets = trackedAssets();
  S.loading = true;
  if (S.view === 'portfolio') render();
  let ok = 0;
  let prices = S.prices;
  const nextBal: Record<string, number | null> = {};
  await Promise.allSettled([
    W.getPrices(assets.map((a) => a.cg)).then((p) => { prices = p; ok++; }),
    ...assets.map((a) =>
      W.getBalance(a, acc).then(
        (b) => { nextBal[a.id] = b; ok++; },
        () => { if (!(a.id in S.bal)) nextBal[a.id] = null; },
      ),
    ),
  ]);
  if (seq !== refreshSeq || S.acc !== acc || mode !== W.testMode) return;
  S.loading = false;
  S.prices = prices;
  Object.assign(S.bal, nextBal);
  S.online = ok > 0;
  if (S.view === 'portfolio') render();
  else if ($('.side-card') && !W.testMode) $('.side-card b')!.textContent = fiat(trackedAssets().reduce((sum, a) => sum + valueOf(a), 0));
  if (S.view !== 'portfolio' && $('#status')) $('#status')!.innerHTML = statusHtml();
}

function testBanner(): string {
  if (!W.testMode) return '';
  return `
  <div class="test-banner">
    ${I.flask}
    <div class="grow"><b>Modo de teste ativo.</b> Rede Solana Devnet. As moedas aqui não têm valor e servem para treinar envios.</div>
    <button class="btn sec sm" id="airdrop">Pegar 1 SOL de teste</button>
    <button class="btn ghost sm" id="usdc-faucet">${I.ext}USDC de teste</button>
  </div>`;
}

function bindTestBanner(): void {
  if (!W.testMode || !S.acc) return;
  const acc = S.acc;
  const airdropBtn = $<HTMLButtonElement>('#airdrop');
  if (airdropBtn) {
    airdropBtn.onclick = async () => {
      setBusy(airdropBtn, true, 'Pedindo');
      try {
        await W.airdrop(acc);
        toast('1 SOL de teste recebido', 'ok');
        refresh({ force: true });
      } catch (err) {
        setBusy(airdropBtn, false);
        const msg = err instanceof Error ? err.message : String(err);
        const dlg = modal(`${dialogHead('Faucet indisponível', 'MODO DE TESTE')}
          <p class="muted">${esc(msg)}</p>
          <p class="muted">No site, cole seu endereço Solana e escolha <b>Devnet</b>.</p>
          <div class="dialog-foot"><button class="btn ghost" id="cp-addr">${I.copy}Copiar endereço</button><button class="btn pri" id="open-faucet">${I.ext}Abrir faucet</button></div>`);
        $('#cp-addr', dlg)!.onclick = () => copyText(acc.addr.sol);
        $('#open-faucet', dlg)!.onclick = () => openLink('https://faucet.solana.com');
      }
    };
  }
  const faucetBtn = $('#usdc-faucet');
  if (faucetBtn) {
    faucetBtn.onclick = () => {
      copyText(acc.addr.sol);
      openLink('https://faucet.circle.com');
      toast('Endereço copiado. No site, escolha Solana Devnet.', 'ok');
    };
  }
}

function rowHtml(a: W.Asset): string {
  const b = S.bal[a.id];
  const p = priceOf(a);
  const c = changeOf(a);
  const balance =
    b === undefined
      ? '<span class="skel"></span>'
      : b === null
        ? `<span class="dim">${t('portfolio.unavailable')}</span>`
        : `${num(b)} <small>${esc(a.symbol)}</small>`;
  return `
  <button class="tr" data-asset="${esc(a.id)}">
    <span class="asset">${coin(a)}<span><b>${esc(a.name)}</b><small>${esc(a.symbol)} · ${netName(a.net)}</small></span></span>
    <span>${W.testMode ? `<span class="dim">${t('portfolio.noValue')}</span>` : p == null ? '—' : fiat(p)}</span>
    <span class="${c == null ? 'dim' : c >= 0 ? 'up' : 'down'}">${c == null ? '—' : pct(c)}</span>
    <span>${balance}</span>
    <span>${W.testMode ? '—' : fiat(valueOf(a))}</span>
  </button>`;
}

function portfolioView(): void {
  const assets = visibleAssets();
  const tracked = trackedAssets();
  const total = tracked.reduce((sum, a) => sum + valueOf(a), 0);
  const before = tracked.reduce((sum, a) => {
    const v = valueOf(a);
    const c = changeOf(a);
    return sum + (c == null || c <= -100 ? v : v / (1 + c / 100));
  }, 0);
  const delta = before > 0 ? (total / before - 1) * 100 : 0;
  const held = tracked.filter((a) => valueOf(a) > 0).sort((x, y) => valueOf(y) - valueOf(x));
  const rows = assets.filter((a) => !P.hideZero || (S.bal[a.id] || 0) > 0).sort((x, y) => valueOf(y) - valueOf(x));
  const solTest = S.bal['sol:native'];

  const headline = W.testMode
    ? `${solTest == null ? '—' : num(solTest, 4)} <small>SOL de teste</small>`
    : S.prices
      ? fiat(total)
      : '<span class="skel xl"></span>';
  const sub = W.testMode
    ? `<span>${t('portfolio.sub.test')}</span>`
    : S.prices && total > 0
      ? `${pct(delta)} <span>${t('portfolio.sub.24h')}</span>`
      : `<span>${t('portfolio.sub.default')}</span>`;

  $('#content')!.innerHTML = `
  ${testBanner()}
  <header class="page-head">
    <div>
      <div class="eyebrow">${t('portfolio.eyebrow')}</div>
      <div class="total">${headline}</div>
      <div class="delta ${delta >= 0 ? 'up' : 'down'}">${sub}</div>
    </div>
    <div class="head-actions">
      <button class="btn ghost icon-only${S.loading ? ' spinning' : ''}" id="refresh" title="${t('portfolio.refresh')}">${I.refresh}</button>
      <button class="btn sec" data-go="receive">${I.down}${t('portfolio.receive')}</button>
      <button class="btn pri" data-go="send">${I.up}${t('portfolio.send')}</button>
    </div>
  </header>
  ${W.testMode ? '' : `
  <div class="alloc">${
    held.length ? held.map((a) => `<i style="flex:${valueOf(a)};background:${colorFor(a.symbol)}"></i>`).join('') : '<i class="none"></i>'
  }</div>
  <div class="alloc-legend">${held
    .slice(0, 6)
    .map(
      (a) =>
        `<span><i style="background:${colorFor(a.symbol)}"></i>${esc(a.symbol)}<em>${netName(a.net)}</em>${((valueOf(a) / total) * 100)
          .toFixed(1)
          .replace('.', ',')}%</span>`,
    )
    .join('')}</div>`}
  <section class="table">
    <div class="table-bar">
      <div class="eyebrow">${t(W.testMode ? 'portfolio.assets.test' : 'portfolio.assets')}</div>
      <div class="bar-actions">
        <label class="switch-line"><span>${t('portfolio.hideZero')}</span><input type="checkbox" class="switch" id="hide" ${P.hideZero ? 'checked' : ''}></label>
        ${W.testMode ? '' : `<button class="btn sec sm" id="add-asset">${I.plus}${t('portfolio.addAsset')}</button>`}
      </div>
    </div>
    <div class="tr th"><span>${t('portfolio.col.asset')}</span><span>${t('portfolio.col.price')}</span><span>${t('portfolio.col.24h')}</span><span>${t('portfolio.col.balance')}</span><span>${t('portfolio.col.value')}</span></div>
    ${rows.map(rowHtml).join('') || `<div class="empty">${t('portfolio.empty')}</div>`}
  </section>`;

  $('#refresh')!.onclick = () => refresh({ force: true });
  $<HTMLInputElement>('#hide')!.onchange = (e) => {
    P.hideZero = (e.target as HTMLInputElement).checked;
    store.savePrefs();
    portfolioView();
  };
  $('#add-asset')?.addEventListener('click', addAssetModal);
  bindTestBanner();
}

function assetModal(a: W.Asset): void {
  if (!S.acc) return;
  const acc = S.acc;
  const b = S.bal[a.id];
  const p = priceOf(a);
  const fav = isFavorite(a);
  const dlg = modal(
    `${dialogHead(esc(a.name), `${esc(a.symbol)} · ${netName(a.net).toUpperCase()}`)}
    <div class="asset-hero">${coin(a, 56)}<div>
      <div class="big">${b == null ? '—' : num(b, 9)} <small>${esc(a.symbol)}</small></div>
      <div class="muted">${W.testMode ? 'Moeda de teste, sem valor' : fiat(valueOf(a))}</div></div></div>
    <dl class="kv">
      <div><dt>Preço</dt><dd>${p == null ? '—' : fiat(p)}</dd></div>
      <div><dt>Rede</dt><dd>${netName(a.net)}</dd></div>
      ${a.native ? '' : `<div class="stack"><dt>Contrato ${a.unverified ? '<em class="tag">NÃO VERIFICADO</em>' : ''}</dt><dd class="mono small">${esc(a.address)}</dd></div>`}
    </dl>
    <div class="dialog-foot">
      ${W.testMode ? '' : `<button class="btn ghost icon-only fav-btn${fav ? ' on' : ''}" id="a-fav" title="${fav ? 'Remover dos favoritos' : 'Favoritar'}">${I.star}</button>`}
      <button class="btn ghost" id="a-exp">${I.ext}Explorador</button>
      <button class="btn sec" id="a-recv">${I.down}Receber</button>
      <button class="btn pri" id="a-send">${I.up}Enviar</button>
    </div>`,
    { size: 'md' },
  );
  $('#a-fav', dlg)?.addEventListener('click', () => {
    const added = toggleFavorite(a);
    closeModal();
    toast(added ? `${a.symbol} adicionado aos favoritos` : `${a.symbol} removido dos favoritos`, 'ok');
    render();
    if (added) refresh();
  });
  $('#a-exp', dlg)!.onclick = () => {
    const netCfg = W.NETS[a.net];
    if (netCfg) openLink(netCfg.addrUrl(W.addressFor(acc, a.net)));
  };
  $('#a-recv', dlg)!.onclick = () => { closeModal(); S.recvNet = a.net; go('receive'); };
  $('#a-send', dlg)!.onclick = () => { closeModal(); S.sendId = a.id; S.fee = null; go('send'); };
}

function catalogAssets(): W.Asset[] {
  const natives: W.AssetRef[] = (Object.keys(W.NETS) as W.NetId[]).map((net) => ({ net, native: true }));
  return [...natives, ...POPULAR].map((r) => W.resolveAsset(toRef(r)));
}

function addAssetModal(): void {
  const dlg = modal(
    `${dialogHead('Adicionar ativo', 'FAVORITOS')}
    <div class="search">${I.search}<input id="q" placeholder="Nome, símbolo ou endereço do contrato" autocomplete="off" spellcheck="false"></div>
    <div class="asset-list" id="list"></div>`,
    { size: 'md', onClose: () => { render(); refresh(); } },
  );
  const list = $('#list', dlg)!;
  const input = $<HTMLInputElement>('#q', dlg)!;
  let rows: W.Asset[] = [];
  let seq = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const pickRowHtml = (a: W.Asset, i: number): string => `
    <button class="pick-row" data-i="${i}">${coin(a, 32)}
      <span class="grow"><b>${esc(a.symbol)}</b><small>${esc(a.name)} · ${netName(a.net)}${a.unverified ? ' · <em class="tag">NÃO VERIFICADO</em>' : ''}</small></span>
      <span class="star${isFavorite(a) ? ' on' : ''}">${I.star}</span></button>`;

  const section = (title: string, assets: W.Asset[]): string => {
    if (!assets.length) return '';
    const start = rows.length;
    rows.push(...assets);
    return `<div class="list-title">${title}</div>${assets.map((a, j) => pickRowHtml(a, start + j)).join('')}`;
  };

  const draw = (html: string): void => {
    list.innerHTML = html || '<div class="list-empty">Nada encontrado.</div>';
  };

  list.addEventListener('click', async (e) => {
    const target = e.target as Element | null;
    const row = target?.closest<HTMLElement>('[data-i]');
    if (row) {
      const a = rows[Number(row.dataset.i)];
      const added = toggleFavorite(a);
      $$('[data-i]', list)
        .filter((x) => rows[Number(x.dataset.i)]?.id === a.id)
        .forEach((x) => $('.star', x)?.classList.toggle('on', added));
      toast(added ? `${a.symbol} · ${netName(a.net)} adicionado` : `${a.symbol} removido`, 'ok');
      return;
    }
    const coinRow = target?.closest<HTMLElement>('[data-coin]');
    if (!coinRow || coinRow.dataset.loading) return;
    coinRow.dataset.loading = '1';
    const id = seq;
    coinRow.innerHTML = '<span class="spinner"></span><span class="grow dim">Carregando redes…</span>';
    try {
      const assets = (await W.coinAssets(coinRow.dataset.coin!)).map((r) => W.resolveAsset(toRef(r)));
      if (id !== seq) return;
      const start = rows.length;
      rows.push(...assets);
      coinRow.outerHTML = assets.length
        ? assets.map((a, j) => pickRowHtml(a, start + j)).join('')
        : '<div class="list-empty">Esta moeda não existe nas redes suportadas.</div>';
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      coinRow.innerHTML = `<span class="grow bad small">${esc(msg)}</span>`;
      delete coinRow.dataset.loading;
    }
  });

  const matches = (a: W.Asset, q: string): boolean =>
    a.symbol.toLowerCase().includes(q) || a.name.toLowerCase().includes(q);

  const update = (): void => {
    clearTimeout(timer);
    const query = input.value.trim();
    const q = query.toLowerCase();
    const id = ++seq;
    rows = [];
    if (!q) {
      draw(section('SEUS FAVORITOS', favorites()) + section('POPULARES', catalogAssets().filter((a) => !isFavorite(a))));
      return;
    }
    const nets = W.detectNets(query);
    if (nets.length) {
      list.innerHTML = '<div class="list-empty"><span class="spinner"></span> Procurando o contrato…</div>';
      timer = setTimeout(async () => {
        const found = (await Promise.allSettled(nets.map((net) => W.tokenByContract(net, query))))
          .filter((r): r is PromiseFulfilledResult<W.TokenRef> => r.status === 'fulfilled')
          .map((r) => W.resolveAsset(toRef(r.value)));
        if (id !== seq) return;
        rows = [];
        draw(section('CONTRATO', found) ||
          '<div class="list-empty">Nenhum token encontrado neste endereço nas redes suportadas.</div>');
      }, 300);
      return;
    }
    const local = unique([...favorites(), ...catalogAssets()]).filter((a) => matches(a, q));
    const base = section('RESULTADOS', local);
    draw(base + (q.length >= 2 ? '<div class="list-title">COINGECKO</div><div class="list-empty"><span class="spinner"></span> Buscando…</div>' : ''));
    if (q.length < 2) return;
    timer = setTimeout(async () => {
      try {
        const coins = await W.searchCoins(query);
        if (id !== seq) return;
        const known = new Set(local.map((a) => a.cg));
        const extra = coins.filter((c) => !known.has(c.id));
        const coinRows = extra
          .map((c) => `
            <button class="pick-row" data-coin="${esc(c.id)}">
              <span class="coin" style="--s:32px">${cleanImage(c.thumb) ? `<img src="${esc(c.thumb)}" alt="">` : avatar(esc(cleanText(c.symbol, 6).toUpperCase()))}</span>
              <span class="grow"><b>${esc(cleanText(c.symbol, 12).toUpperCase())}</b><small>${esc(cleanText(c.name, 40))}${c.market_cap_rank ? ` · #${c.market_cap_rank}` : ''}</small></span>
              <span class="dim small">Ver redes</span></button>`)
          .join('');
        rows = rows.slice(0, local.length);
        draw(base + (coinRows ? `<div class="list-title">COINGECKO</div>${coinRows}` : ''));
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (id === seq) draw(base + `<div class="list-empty bad">${esc(msg)}</div>`);
      }
    }, 450);
  };

  input.oninput = update;
  update();
}

function pickAsset(): void {
  const dlg = modal(
    `${dialogHead('Escolher ativo')}
    <div class="search">${I.search}<input id="pq" placeholder="Filtrar" autocomplete="off" spellcheck="false"></div>
    <div class="asset-list" id="plist"></div>`,
    { size: 'md' },
  );
  const draw = (): void => {
    const q = $<HTMLInputElement>('#pq', dlg)!.value.trim().toLowerCase();
    const assets = visibleAssets().filter((a) => !q || a.symbol.toLowerCase().includes(q) || a.name.toLowerCase().includes(q));
    $('#plist', dlg)!.innerHTML = assets
      .map((a) => `<button class="pick-row${a.id === S.sendId ? ' on' : ''}" data-id="${esc(a.id)}">${coin(a, 32)}
        <span class="grow"><b>${esc(a.symbol)}</b><small>${esc(a.name)} · ${netName(a.net)}</small></span>
        <span class="num">${num(S.bal[a.id] || 0)}</span></button>`)
      .join('') || '<div class="list-empty">Nada encontrado.</div>';
    $$('[data-id]', dlg).forEach((b) => {
      b.onclick = () => {
        S.sendId = b.dataset.id || null;
        S.fee = null;
        closeModal();
        render();
      };
    });
  };
  $<HTMLInputElement>('#pq', dlg)!.oninput = draw;
  draw();
}

function sendView(): void {
  if (!S.acc) return;
  const acc = S.acc;
  const a = findAsset(S.sendId) || visibleAssets()[0] || W.nativeAsset('sol');
  S.sendId = a.id;
  const n = W.NETS[a.net]!;
  const native = W.nativeAsset(a.net);
  const available = S.bal[a.id] || 0;
  const nativeBal = S.bal[native.id] || 0;
  const needsGas = !a.native && nativeBal === 0;

  $('#content')!.innerHTML = `
  ${testBanner()}
  <header class="page-head"><div><div class="eyebrow">${t('send.eyebrow')}</div><h2 class="title">${t('send.title', { symbol: esc(a.symbol) })}</h2></div></header>
  <div class="cols">
    <section class="panel">
      <div class="field"><label>${t('send.asset')}</label>
        <button class="picker" id="pick">${coin(a, 32)}
          <span class="grow"><b>${esc(a.symbol)}</b><small>${esc(a.name)} · ${n.name}</small></span>
          <span class="picker-bal"><b>${num(available)}</b><small>${t('send.available')}</small></span>${I.chev}</button></div>
      <div class="field"><label>${t('send.to')}</label>
        <div class="input-wrap"><input id="to" class="mono" spellcheck="false" autocomplete="off"
          placeholder="${n.kind === 'sol' ? 'Endereço Solana' : n.kind === 'utxo' ? `Endereço ${n.name}` : 'Endereço 0x…'}" value="${esc(S.draft.to)}">
          <button class="mini" id="paste">${t('send.paste')}</button></div>
        <div class="hint" id="to-hint"></div></div>
      <div class="field"><label>${t('send.amount')}</label>
        <div class="input-wrap"><input id="amount" inputmode="decimal" autocomplete="off" placeholder="0,00" value="${esc(S.draft.amount)}">
          <span class="suffix">${esc(a.symbol)}</span><button class="mini" id="max">MAX</button></div>
        <div class="hint" id="amount-hint"></div></div>
      <div class="err" id="err"></div>
      <button class="btn pri wide" id="review">${t('send.review')}</button>
    </section>
    <aside class="panel">
      <div class="eyebrow">${t('send.summary')}</div>
      <dl class="kv">
        <div><dt>${t('send.network')}</dt><dd>${n.name}</dd></div>
        <div><dt>${t('send.availLabel')}</dt><dd>${num(available, 9)} ${esc(a.symbol)}</dd></div>
        <div><dt>${t('send.youSend')}</dt><dd id="sum-amount">—</dd></div>
        <div><dt>${t('send.fee')}</dt><dd id="sum-fee">—</dd></div>
        ${a.native ? '' : `<div><dt>${n.symbol}</dt><dd class="${needsGas ? 'bad' : ''}">${num(nativeBal, 6)} ${n.symbol}</dd></div>`}
      </dl>
      ${needsGas ? `<div class="note warn-note">Para enviar ${esc(a.symbol)} na rede ${n.name} você precisa de um pouco de <b>${n.symbol}</b> nesta carteira para pagar a taxa. Receber não custa nada.</div>` : ''}
      <div class="note">Envie apenas para endereços da rede <b>${n.name}</b>. Em corretoras, escolha a rede <b>${
        n.kind === 'sol' ? 'Solana (SPL)' : n.name
      }</b> na tela de depósito.</div>
      <div class="note plain">${t('send.irreversible')}</div>
    </aside>
  </div>`;

  bindTestBanner();
  const to = $<HTMLInputElement>('#to')!;
  const amount = $<HTMLInputElement>('#amount')!;
  const amountText = (): string => amount.value.trim().replace(',', '.');

  const update = (): void => {
    S.draft.to = to.value;
    S.draft.amount = amount.value;
    const v = Number(amountText());
    const p = priceOf(a);
    $('#amount-hint')!.textContent = v > 0 && p ? `≈ ${fiat(v * p)}` : '';
    $('#sum-amount')!.textContent = v > 0 ? `${num(v, 9)} ${a.symbol}` : '—';
    const t = to.value.trim();
    $('#to-hint')!.innerHTML = !t
      ? ''
      : !W.validAddress(a.net, t)
        ? `<span class="bad">Endereço inválido para ${n.name}</span>`
        : store.knownAddress(a.net, t)
          ? '<span class="ok">Você já enviou para este endereço</span>'
          : '<span class="warn">Endereço novo. Confira com atenção.</span>';
  };

  let feeTimer: ReturnType<typeof setTimeout> | undefined;
  let feeSeq = 0;
  const updateFee = (): void => {
    clearTimeout(feeTimer);
    const fSeq = ++feeSeq;
    const t = to.value.trim();
    if (!W.validAddress(a.net, t)) {
      S.fee = null;
      $('#sum-fee')!.textContent = '—';
      return;
    }
    $('#sum-fee')!.innerHTML = '<span class="skel"></span>';
    feeTimer = setTimeout(async () => {
      try {
        const fee = await W.estimateFee(a, t);
        if (fSeq !== feeSeq || S.view !== 'send' || S.sendId !== a.id) return;
        S.fee = fee;
        const p = priceOf(native);
        const sumFee = $('#sum-fee');
        if (sumFee) sumFee.textContent = `${num(S.fee, 8)} ${n.symbol}${p ? ` (${fiat(S.fee * p)})` : ''}`;
      } catch {
        if (fSeq !== feeSeq || S.view !== 'send' || S.sendId !== a.id) return;
        S.fee = null;
        const sumFee = $('#sum-fee');
        if (sumFee) sumFee.textContent = 'indisponível';
      }
    }, 350);
  };

  to.oninput = () => { update(); updateFee(); };
  amount.oninput = update;
  update();
  updateFee();

  $('#pick')!.onclick = pickAsset;
  $('#paste')!.onclick = async () => {
    const text = (await readText().catch(() => '')).trim();
    if (!text) return void toast('Área de transferência vazia', 'bad');
    to.value = text;
    update();
    updateFee();
  };
  $('#max')!.onclick = async () => {
    let max = available;
    if (a.native) {
      try {
        max = Math.max(0, available - (await W.estimateFee(a, W.addressFor(acc, a.net))) * 1.5);
      } catch {
        max = Math.max(0, available * 0.99);
      }
    }
    amount.value = fixed(max, a.decimals);
    update();
  };

  $('#review')!.onclick = async () => {
    const err = (msg: string): void => { $('#err')!.textContent = msg; };
    const t = to.value.trim();
    const v = amountText();
    err('');
    if (!W.validAddress(a.net, t)) return err(`Endereço inválido para a rede ${n.name}.`);
    if (!W.testMode && W.sameAddress(a.net, t, W.addressFor(acc, a.net))) return err('Este é o seu próprio endereço.');
    if (!/^\d*\.?\d+$/.test(v) || Number(v) <= 0) return err('Informe uma quantidade válida.');
    if ((v.split('.')[1] || '').length > a.decimals) return err(`Use no máximo ${a.decimals} casas decimais.`);
    if (Number(v) > available) return err('Saldo insuficiente.');
    const reviewBtn = $<HTMLButtonElement>('#review');
    setBusy(reviewBtn, true, 'Calculando taxa');
    try {
      S.fee = await W.estimateFee(a, t);
    } catch {
      S.fee = null;
    }
    setBusy(reviewBtn, false);
    if (S.fee != null) {
      if (a.native && Number(v) + S.fee > available) return err('O saldo não cobre valor e taxa. Use MAX.');
      if (!a.native && S.fee > nativeBal) {
        return err(`Você precisa de ${num(S.fee, 6)} ${n.symbol} para pagar a taxa da rede.`);
      }
    }
    reviewModal(a, t, v);
  };
}

function resultModal(html: string): HTMLElement {
  return modal(html, { size: 'md', onClose: () => { if (S.acc && S.view === 'send') render(); } });
}

function reviewModal(a: W.Asset, to: string, amountText: string): void {
  if (!S.acc) return;
  const acc = S.acc;
  const n = W.NETS[a.net]!;
  const v = Number(amountText);
  const p = priceOf(a);
  const feePrice = priceOf(W.nativeAsset(a.net));
  const known = store.knownAddress(a.net, to);
  const dlg = modal(
    `${dialogHead('Revisar envio', W.testMode ? 'CONFIRMAÇÃO · TESTE' : 'CONFIRMAÇÃO')}
    <div class="asset-hero">${coin(a, 48)}<div>
      <div class="big">${num(v, 9)} <small>${esc(a.symbol)}</small></div>
      <div class="muted">${p ? fiat(v * p) : W.testMode ? 'sem valor' : ''}</div></div></div>
    <dl class="kv">
      <div><dt>Rede</dt><dd>${n.name}</dd></div>
      <div class="stack"><dt>Destino ${known ? '' : '<em class="tag">PRIMEIRO ENVIO</em>'}</dt><dd class="addr-chunks mono">${chunk(to)}</dd></div>
      <div><dt>Taxa da rede</dt><dd>${S.fee == null ? '—' : `${num(S.fee, 8)} ${n.symbol}${feePrice ? ` (${fiat(S.fee * feePrice)})` : ''}`}</dd></div>
    </dl>
    <div class="note">Compare o início e o fim do endereço, destacados em verde, com a fonte original.</div>
    ${P.askOnSend ? '<div class="field"><label>Senha</label><input type="password" id="pw" autocomplete="current-password"></div>' : ''}
    <div class="err" id="err"></div>
    <div class="dialog-foot"><button class="btn ghost" data-close>Cancelar</button><button class="btn pri" id="confirm">Confirmar envio</button></div>`,
    { size: 'md' },
  );

  let submitting = false;
  const submit = async () => {
    if (submitting) return;
    submitting = true;
    if (P.askOnSend) {
      const confirmBtn = $<HTMLButtonElement>('#confirm', dlg);
      setBusy(confirmBtn, true, 'Verificando');
      try {
        await store.unlock($<HTMLInputElement>('#pw', dlg)!.value);
      } catch (err) {
        submitting = false;
        setBusy(confirmBtn, false);
        $('#err', dlg)!.textContent = err instanceof Error ? err.message : String(err);
        return;
      }
    }
    modal(
      `<div class="result"><span class="spinner lg"></span><h3>Enviando</h3>
      <p class="muted">Aguardando confirmação da rede ${n.name}. Não feche o aplicativo.</p></div>`,
      { size: 'md', locked: true },
    );
    try {
      const hash = await W.send(a, to, amountText, acc);
      store.rememberAddress(a.net, to);
      store.addHistory({
        net: a.net,
        test: W.testMode,
        symbol: a.symbol,
        amount: v,
        to,
        hash,
        fee: S.fee,
        feeSymbol: n.symbol,
        feeFiat: S.fee != null && !W.testMode ? S.fee * (priceOf(W.nativeAsset(a.net)) || 0) : null,
        cur: P.cur,
      });
      S.draft = { to: '', amount: '' };
      const done = resultModal(`<div class="result"><span class="result-icon ok">${I.check}</span><h3>Enviado</h3>
        <p class="muted">${num(v, 9)} ${esc(a.symbol)} para ${esc(to.slice(0, 6))}…${esc(to.slice(-6))}</p>
        <div class="dialog-foot center"><button class="btn ghost" id="tx">${I.ext}Ver transação</button><button class="btn pri" data-close>Concluir</button></div></div>`);
      $('#tx', done)!.onclick = () => openLink(n.txUrl(hash));
      setTimeout(() => refresh({ force: true }), 2500);
    } catch (err) {
      const msg = (err as { shortMessage?: string; message?: string })?.shortMessage || (err instanceof Error ? err.message : String(err));
      const fail = resultModal(`<div class="result"><span class="result-icon bad">${I.x}</span><h3>Não foi possível enviar</h3>
        <p class="muted">${esc(msg)}</p>
        <div class="dialog-foot center"><button class="btn pri" id="retry">Tentar novamente</button></div></div>`);
      $('#retry', fail)!.onclick = () => closeModal();
    }
  };

  $('#confirm', dlg)!.onclick = submit;
  $<HTMLInputElement>('#pw', dlg)?.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
}

function historyView(): void {
  if (!S.acc) return;
  const acc = S.acc;
  const list = store.history().filter((h) => !!h.test === W.testMode && W.NETS[h.net]);
  const when = (tMs: number): string =>
    new Date(tMs).toLocaleString(locale(), { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
  const money = (v: number, cur?: store.FiatCurrency): string =>
    new Intl.NumberFormat(locale(), { style: 'currency', currency: (cur || P.cur).toUpperCase() }).format(v);
  const fees = list.reduce((sum, h) => sum + (h.feeFiat && h.cur === P.cur ? h.feeFiat : 0), 0);
  $('#content')!.innerHTML = `
  ${testBanner()}
  <header class="page-head">
    <div>
      <div class="eyebrow">${t('history.eyebrow')}</div>
      <div class="title">${t('history.title')}</div>
    </div>
  </header>
  <div class="stat-row">
    <div class="stat"><small>${t('history.sent')}</small><b>${list.length}</b></div>
    <div class="stat"><small>${t('history.fees')}</small><b>${W.testMode ? t('history.free') : money(fees)}</b></div>
    <div class="stat"><small>${t('history.last')}</small><b>${list[0] ? when(list[0].at) : '—'}</b></div>
  </div>
  <section class="table">
    <div class="table-bar"><div class="eyebrow">${t('history.table')}</div></div>
    <div class="tr th hist"><span>${t('history.col.date')}</span><span>${t('history.col.asset')}</span><span>${t('history.col.amount')}</span><span>${t('history.col.fee')}</span><span></span></div>
    ${list.map((h, i) => `
    <div class="tr hist">
      <span class="dim">${when(h.at)}</span>
      <span><b>${esc(h.symbol)}</b> <small>${netName(h.net)}</small></span>
      <span><b>−${num(h.amount, 9)}</b> <small>${esc(String(h.to).slice(0, 5))}…${esc(String(h.to).slice(-4))}</small></span>
      <span>${h.fee == null ? '—' : `${num(h.fee, 8)} <small>${esc(h.feeSymbol)}</small>${h.feeFiat ? `<small class="block">${money(h.feeFiat, h.cur)}</small>` : ''}`}</span>
      <span><button class="btn ghost sm icon-only" data-tx="${i}" title="${t('receive.explorer')}">${I.ext}</button></span>
    </div>`).join('') || `<div class="empty">${t('history.empty')}</div>`}
  </section>
  <section class="panel explorers">
    <div class="eyebrow">${t('history.explorers')}</div>
    <p class="muted">${t('history.explorers.desc')}</p>
    <div class="row-btns wrap">${(Object.keys(W.NETS) as W.NetId[]).map((k) => `<button class="btn sec sm" data-exp="${k}">${I.ext}${W.NETS[k]!.name}</button>`).join('')}</div>
  </section>`;
  bindTestBanner();
  $$('[data-tx]').forEach((b) => {
    const h = list[Number(b.dataset.tx)];
    b.onclick = () => openLink(W.NETS[h.net]!.txUrl(h.hash));
  });
  $$('[data-exp]').forEach((b) => {
    const net = b.dataset.exp as W.NetId;
    b.onclick = () => openLink(W.NETS[net]!.addrUrl(W.addressFor(acc, net)));
  });
}

async function receiveView(): Promise<void> {
  if (!S.acc) return;
  const acc = S.acc;
  if (!W.NETS[S.recvNet]) S.recvNet = 'sol';
  const net = S.recvNet;
  const n = W.NETS[net]!;
  const address = W.addressFor(acc, net);
  const qr = await QRCode.toDataURL(address, {
    margin: 0,
    width: 520,
    errorCorrectionLevel: 'M',
    color: { dark: '#0a0a0a', light: '#ffffff' },
  });
  if (S.view !== 'receive' || S.recvNet !== net || !$('#content')) return;
  const accepted = visibleAssets().filter((a) => a.net === net);

  $('#content')!.innerHTML = `
  ${testBanner()}
  <header class="page-head"><div><div class="eyebrow">${t('receive.eyebrow')}</div><h2 class="title">${t('receive.title', { name: n.name })}</h2></div></header>
  <div class="tabs">${(Object.entries(W.NETS) as [W.NetId, W.NetworkConfig][])
    .map(([id, x]) => `<button class="tab${id === net ? ' on' : ''}" data-net="${id}">${logo(x.symbol)}${x.name}</button>`)
    .join('')}</div>
  <section class="panel receive">
    <div class="qr"><img src="${qr}" alt="QR code"></div>
    <div class="receive-info">
      <div class="eyebrow">${t('receive.addrLabel', { name: n.name.toUpperCase() })}</div>
      <div class="addr-chunks mono big-addr">${chunk(address)}</div>
      <div class="row-actions">
        <button class="btn pri" id="copy">${I.copy}${t('receive.copy')}</button>
        <button class="btn ghost" id="explorer">${I.ext}${t('receive.explorer')}</button>
      </div>
      <div class="eyebrow">${t('receive.assets')}</div>
      <div class="pills">${accepted.map((a) => `<span class="pill">${coin(a, 20)}${esc(a.symbol)}</span>`).join('')}</div>
      <div class="note">Receber é gratuito. ${
        n.kind === 'sol'
          ? 'Quem enviar precisa escolher a rede <b>Solana</b>. Para USDT e USDC, é o padrão <b>SPL</b>.'
          : n.kind === 'utxo'
          ? `Este endereço recebe apenas <b>${n.symbol}</b> pela rede <b>${n.name}</b>. Envios em Bitcoin e Litecoin levam de 10 a 60 minutos para confirmar.`
          : `Este endereço é o mesmo em Ethereum, BNB Chain e Polygon, mas quem enviar precisa escolher a rede <b>${n.name}</b> para o saldo aparecer aqui.`
      } Ativos enviados por outra rede podem ser perdidos.</div>
    </div>
  </section>`;

  bindTestBanner();
  $$('[data-net]').forEach((b) => {
    b.onclick = () => {
      S.recvNet = b.dataset.net as W.NetId;
      receiveView();
    };
  });
  $('#copy')!.onclick = () => copyText(address, true);
  $('#explorer')!.onclick = () => openLink(n.addrUrl(address));
}

const setRow = (title: string, desc: string, control: string): string =>
  `<div class="set-row"><div class="set-text"><b>${title}</b><small>${desc}</small></div><div class="set-ctl">${control}</div></div>`;

const toggle = (id: string, on: boolean): string =>
  `<input type="checkbox" class="switch" data-pref="${id}" ${on ? 'checked' : ''}>`;

function settingsView(): void {
  if (!S.acc) return;
  const lockOptions: [number, I18nKey][] = [[5, 'lock.5'], [15, 'lock.15'], [30, 'lock.30'], [60, 'lock.60'], [0, 'lock.0']];
  const langOptions: [LangPref, string][] = [
    ['auto', t('settings.lang.auto')],
    ['pt', 'Português'],
    ['en', 'English'],
    ['es', 'Español'],
  ];
  $('#content')!.innerHTML = `
  <header class="page-head"><div><div class="eyebrow">${t('settings.eyebrow')}</div><h2 class="title">${t('settings.title')}</h2></div></header>
  <div class="settings">
    <section class="group">
      <div class="eyebrow">${t('settings.group.test')}</div>
      ${setRow(t('settings.testMode'), t('settings.testMode.desc'), toggle('testMode', W.testMode))}
    </section>
    <section class="group">
      <div class="eyebrow">${t('settings.group.sec')}</div>
      ${S.canRemember ? setRow(t('settings.remember'), t('settings.remember.desc'), toggle('remember', S.remembered)) : ''}
      ${setRow(t('settings.askOnSend'), t('settings.askOnSend.desc'), toggle('askOnSend', P.askOnSend))}
      ${setRow(t('settings.autoLock'), t('settings.autoLock.desc'), `<select id="lockMin">${lockOptions
        .map(([v, k]) => `<option value="${v}" ${P.lockMin === v ? 'selected' : ''}>${t(k)}</option>`)
        .join('')}</select>`)}
      ${setRow(t('settings.shield'), t('settings.shield.desc'), toggle('shield', P.shield))}
      ${setRow(t('settings.clipGuard'), t('settings.clipGuard.desc'), toggle('clipGuard', P.clipGuard))}
    </section>
    <section class="group">
      <div class="eyebrow">${t('settings.group.rec')}</div>
      ${setRow(t('settings.seed'), t('settings.seed.desc'), `<button class="btn sec sm" id="s-seed">${I.eye}${t('settings.seed.btn')}</button>`)}
      ${setRow(t('settings.keyfile'), t('settings.keyfile.desc'), `<div class="row-btns"><button class="btn ghost sm" id="s-import">${I.down}${t('settings.import')}</button><button class="btn sec sm" id="s-backup">${I.save}${t('settings.export')}</button></div>`)}
      ${setRow(t('settings.password'), t('settings.password.desc'), `<button class="btn sec sm" id="s-pass">${t('settings.password.btn')}</button>`)}
    </section>
    <section class="group">
      <div class="eyebrow">${t('settings.group.prefs')}</div>
      ${setRow(t('settings.autostart'), t('settings.autostart.desc'), toggle('autostart', S.autostart))}
      ${setRow(t('settings.language'), t('settings.language.desc'), `<select id="langPref">${langOptions
        .map(([v, l]) => `<option value="${v}" ${P.lang === v ? 'selected' : ''}>${l}</option>`)
        .join('')}</select>`)}
      ${setRow(t('settings.currency'), t('settings.currency.desc'), `<div class="seg">${([['brl', 'BRL'], ['usd', 'USD']] as [store.FiatCurrency, string][])
        .map(([v, l]) => `<button data-cur="${v}" class="${P.cur === v ? 'on' : ''}">${l}</button>`)
        .join('')}</div>`)}
    </section>
    <section class="group">
      <div class="eyebrow">${t('settings.group.addr')}</div>
      ${setRow('Bitcoin', `<span class="mono">${S.acc.addr.btc}</span>`, `<button class="btn ghost icon-only" data-copy="${S.acc.addr.btc}">${I.copy}</button>`)}
      ${setRow('Litecoin', `<span class="mono">${S.acc.addr.ltc}</span>`, `<button class="btn ghost icon-only" data-copy="${S.acc.addr.ltc}">${I.copy}</button>`)}
      ${setRow('Solana', `<span class="mono">${S.acc.addr.sol}</span>`, `<button class="btn ghost icon-only" data-copy="${S.acc.addr.sol}">${I.copy}</button>`)}
      ${setRow('Ethereum · BNB Chain · Polygon', `<span class="mono">${S.acc.addr.evm}</span>`, `<button class="btn ghost icon-only" data-copy="${S.acc.addr.evm}">${I.copy}</button>`)}
    </section>
    <section class="group danger">
      <div class="eyebrow">${t('settings.group.danger')}</div>
      ${setRow(t('settings.wipe'), t('settings.wipe.desc'), `<button class="btn danger sm" id="s-wipe">${I.trash}${t('settings.wipe.btn')}</button>`)}
    </section>
  </div>`;

  $$<HTMLInputElement>('[data-pref]').forEach((el) => {
    el.onchange = () => changePref(el.dataset.pref!, el.checked);
  });
  $<HTMLSelectElement>('#lockMin')!.onchange = (e) => {
    P.lockMin = Number((e.target as HTMLSelectElement).value);
    store.savePrefs();
    toast('Bloqueio automático atualizado', 'ok');
  };
  $<HTMLSelectElement>('#langPref')!.onchange = (e) => {
    P.lang = (e.target as HTMLSelectElement).value as LangPref;
    store.savePrefs();
    document.documentElement.lang = locale();
    toast(t('toast.langSaved'), 'ok');
    render();
  };
  $$('[data-cur]').forEach((b) => {
    b.onclick = () => {
      P.cur = b.dataset.cur as store.FiatCurrency;
      store.savePrefs();
      render();
    };
  });
  $('#s-seed')!.onclick = revealSeed;
  $('#s-backup')!.onclick = exportBackup;
  $('#s-import')!.onclick = restoreView;
  $('#s-pass')!.onclick = changePasswordModal;
  $('#s-wipe')!.onclick = wipeModal;
}

async function changePref(key: string, value: boolean): Promise<void> {
  if (key === 'testMode') {
    P.testMode = value;
    store.savePrefs();
    W.setTestMode(value);
    S.bal = {};
    S.prices = null;
    S.sendId = null;
    S.fee = null;
    S.recvNet = 'sol';
    S.draft = { to: '', amount: '' };
    toast(value ? 'Modo de teste ativado' : 'De volta à rede principal', 'ok');
    render();
    refresh({ force: true });
    return;
  }
  if (key === 'autostart') {
    try {
      await invoke('autostart_set', { on: value });
      S.autostart = value;
      toast(value ? 'A GreenCodes Wallet vai iniciar com o Windows' : 'Início automático desativado', 'ok');
    } catch (err) {
      toast(String(err), 'bad');
      settingsView();
    }
    return;
  }
  if (key === 'remember') {
    if (value) {
      const ok = await confirmPassword('Abrir sem senha', 'Confirme a senha para salvar o acesso neste computador.', 'Ativar');
      if (!ok) return void settingsView();
      await applyRemember(ok.mnemonic, true);
      toast('Acesso sem senha ativado', 'ok');
    } else {
      await applyRemember(null, false);
      toast('Acesso sem senha desativado', 'ok');
    }
    return void settingsView();
  }
  if (key === 'askOnSend' && !value) {
    const ok = await confirmPassword('Envios sem senha', 'Confirme a senha para permitir envios sem confirmação.', 'Desativar');
    if (!ok) return void settingsView();
  }
  if (key === 'askOnSend') P.askOnSend = value;
  else if (key === 'shield') {
    P.shield = value;
    store.setCaptureProtection(value);
  } else if (key === 'clipGuard') {
    P.clipGuard = value;
  }
  store.savePrefs();
  toast('Preferência salva', 'ok');
}

async function revealSeed(): Promise<void> {
  const ok = await confirmPassword('Palavras de recuperação', 'Confirme a senha para exibir as palavras.', 'Mostrar');
  if (!ok) return;
  store.setCaptureProtection(true);
  modal(
    `${dialogHead('Palavras de recuperação', 'CONFIDENCIAL')}
    ${seedGrid(ok.mnemonic)}
    <div class="note">Esta janela não aparece em prints, gravações ou acesso remoto. Anote no papel e guarde em local seguro.</div>
    <div class="dialog-foot"><button class="btn pri" data-close>Ocultar</button></div>`,
    { size: 'md', onClose: () => store.setCaptureProtection(P.shield) },
  );
}

async function exportBackup(): Promise<void> {
  const ok = await confirmPassword('Backup criptografado', 'O backup usa a mesma senha da carteira. Confirme para continuar.', 'Exportar');
  if (!ok) return;
  try {
    if (await store.exportVault()) toast('Backup salvo', 'ok');
  } catch (err) {
    toast(err instanceof Error ? err.message : String(err), 'bad');
  }
}

function changePasswordModal(): void {
  const dlg = modal(`${dialogHead('Alterar senha', 'SEGURANÇA')}
    <div class="field"><label>Senha atual</label><input type="password" id="c0" autocomplete="current-password"></div>
    <div class="field"><label>Nova senha</label><input type="password" id="c1" autocomplete="new-password">
      <div class="meter" id="c-meter" data-score="0"><i></i><i></i><i></i><i></i></div></div>
    <div class="field"><label>Confirmar nova senha</label><input type="password" id="c2" autocomplete="new-password"></div>
    <div class="err" id="c-err"></div>
    <div class="dialog-foot"><button class="btn ghost" data-close>Cancelar</button><button class="btn pri" id="c-go">Salvar</button></div>`);
  const c0 = $<HTMLInputElement>('#c0', dlg)!;
  const c1 = $<HTMLInputElement>('#c1', dlg)!;
  const c2 = $<HTMLInputElement>('#c2', dlg)!;
  bindMeter(c1, $('#c-meter', dlg)!);
  let submitting = false;
  const submit = async () => {
    if (submitting) return;
    const e = $('#c-err', dlg)!;
    const next = c1.value;
    if (next.length < 8) return void (e.textContent = 'Use pelo menos 8 caracteres.');
    if (next !== c2.value) return void (e.textContent = 'As senhas não conferem.');
    submitting = true;
    const btn = $<HTMLButtonElement>('#c-go', dlg);
    setBusy(btn, true);
    try {
      await store.changePassword(c0.value, next);
      closeModal();
      toast('Senha alterada', 'ok');
    } catch (err) {
      submitting = false;
      setBusy(btn, false);
      e.textContent = err instanceof Error ? err.message : String(err);
    }
  };
  $('#c-go', dlg)!.onclick = submit;
  c2.onkeydown = (e) => { if (e.key === 'Enter') submit(); };
}

function wipeModal(): void {
  const dlg = modal(`${dialogHead('Apagar carteira', 'ZONA DE PERIGO')}
    <div class="danger-box">${I.alert}<div>A carteira será removida deste computador. <b>Sem as palavras de recuperação ou um backup, os fundos ficam inacessíveis.</b></div></div>
    <div class="field"><label>Digite APAGAR para confirmar</label><input id="w-cf" autocomplete="off"></div>
    <div class="dialog-foot"><button class="btn ghost" data-close>Cancelar</button><button class="btn danger" id="w-go" disabled>Apagar definitivamente</button></div>`);
  $<HTMLInputElement>('#w-cf', dlg)!.oninput = (e) => {
    $<HTMLButtonElement>('#w-go', dlg)!.disabled = (e.target as HTMLInputElement).value.trim() !== 'APAGAR';
  };
  $('#w-go', dlg)!.onclick = async () => {
    await store.wipe();
    refreshSeq++;
    S.loading = false;
    S.acc = null;
    S.bal = {};
    S.prices = null;
    S.remembered = false;
    closeModal();
    welcome();
  };
}

const VIEWS: Record<ViewName, () => void> = {
  portfolio: portfolioView,
  send: sendView,
  receive: receiveView,
  history: historyView,
  settings: settingsView,
};

root.addEventListener('click', (e) => {
  const target = (e.target as Element | null)?.closest<HTMLElement>('[data-go], [data-asset], [data-copy]');
  if (!target) return;
  if (target.dataset.go) go(target.dataset.go as ViewName);
  else if (target.dataset.asset) {
    const a = findAsset(target.dataset.asset);
    if (a) assetModal(a);
  } else if (target.dataset.copy) copyText(target.dataset.copy, true);
});

export async function start(): Promise<void> {
  document.addEventListener('contextmenu', (e) => {
    if (!(e.target as Element | null)?.closest('input, textarea')) e.preventDefault();
  });
  for (const type of ['pointerdown', 'keydown', 'wheel']) {
    document.addEventListener(type, () => { S.activity = Date.now(); }, { passive: true });
  }
  setInterval(() => {
    if (S.acc && P.lockMin > 0 && Date.now() - S.activity > P.lockMin * 60000 && !isModalLocked()) lock();
  }, 15000);
  setInterval(() => {
    if (S.acc && S.view === 'portfolio' && document.visibilityState === 'visible') refresh();
  }, 90000);
  listen('cofre://lock', () => { if (S.acc) lock(); }).catch(() => {});

  W.setTestMode(!!P.testMode);
  document.documentElement.lang = locale();

  const [canRemember, autostart] = await Promise.all([
    store.rememberSupported(),
    invoke<boolean>('autostart_get').catch(() => false),
    store.init(),
  ]);
  S.canRemember = canRemember;
  S.autostart = autostart;
  store.setCaptureProtection(P.shield);

  if (!store.hasVault()) return welcome();
  const session = await store.rememberGet();
  S.remembered = !!session;
  if (session && W.isValidMnemonic(session)) return enter(session);
  unlockView();
}
