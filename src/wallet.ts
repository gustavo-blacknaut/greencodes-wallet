import { generateMnemonic, mnemonicToSeedSync, validateMnemonic } from '@scure/bip39';
import { wordlist } from '@scure/bip39/wordlists/english';
import { hmac } from '@noble/hashes/hmac';
import { sha512 } from '@noble/hashes/sha512';
import { Connection, Keypair, PublicKey, SystemProgram, Transaction } from '@solana/web3.js';
import {
  getAssociatedTokenAddressSync,
  createAssociatedTokenAccountIdempotentInstruction,
  createTransferCheckedInstruction,
} from '@solana/spl-token';
import { Wallet, HDNodeWallet, JsonRpcProvider, Contract, parseUnits, formatUnits, isAddress, getAddress } from 'ethers';
import { invoke } from '@tauri-apps/api/core';
import { HDKey } from '@scure/bip32';
import { Transaction as BtcTransaction, p2wpkh, Address, OutScript, NETWORK as BTC_NETWORK } from '@scure/btc-signer';
import { hex } from '@scure/base';

export type NetId = 'btc' | 'ltc' | 'sol' | 'eth' | 'bsc' | 'pol';
export type UtxoNetId = 'btc' | 'ltc';
export type EvmNetId = 'eth' | 'bsc' | 'pol';
export type NetKind = 'utxo' | 'sol' | 'evm';

interface UtxoParams {
  bech32: string;
  pubKeyHash: number;
  scriptHash: number;
  wif: number;
}

export interface NetworkConfig {
  name: string;
  kind: NetKind;
  symbol: string;
  coin: string;
  decimals: number;
  cg: string | null;
  platform: string | null;
  chainId?: number;
  rpc?: string;
  api?: string;
  network?: UtxoParams;
  path?: string;
  addrUrl: (address: string) => string;
  txUrl: (hash: string) => string;
}

export interface NativeRef {
  net: NetId;
  native: true;
}

export interface TokenRef {
  net: NetId;
  native?: false;
  symbol: string;
  name: string;
  address: string;
  decimals: number | null;
  cg: string | null;
  image?: string | null;
  unverified?: boolean;
}

export type AssetRef = NativeRef | TokenRef;

export interface Asset {
  id: string;
  net: NetId;
  symbol: string;
  name: string;
  decimals: number;
  cg: string | null;
  native: boolean;
  address?: string;
  image?: string | null;
  unverified?: boolean;
}

export interface Accounts {
  sol: Keypair;
  evm: HDNodeWallet;
  utxo: Record<UtxoNetId, HDKey>;
  addr: {
    sol: string;
    evm: string;
    btc: string;
    ltc: string;
  };
}

export type PriceMap = Record<string, Record<string, number>>;

export interface CoinSearchItem {
  id: string;
  symbol: string;
  name: string;
  thumb?: string;
  market_cap_rank?: number | null;
}

export interface TokenMeta {
  symbol?: string | null;
  name?: string | null;
  decimals: number;
}

interface UtxoAddressInfo {
  chain_stats: { funded_txo_sum: number; spent_txo_sum: number };
  mempool_stats: { funded_txo_sum: number; spent_txo_sum: number };
}

interface UtxoCoin {
  txid: string;
  vout: number;
  value: number;
}

interface CoinGeckoDetail {
  id: string;
  symbol: string;
  name: string;
  image?: { small?: string; thumb?: string };
  detail_platforms?: Record<string, { contract_address?: string; decimal_place?: number | null }>;
}

const LTC_NETWORK: UtxoParams = { bech32: 'ltc', pubKeyHash: 0x30, scriptHash: 0x32, wif: 0xb0 };

const MAINNET: Record<NetId, NetworkConfig> = {
  btc: {
    name: 'Bitcoin', kind: 'utxo', symbol: 'BTC', coin: 'Bitcoin', decimals: 8, cg: 'bitcoin', platform: null,
    api: 'https://mempool.space/api', network: BTC_NETWORK, path: "m/84'/0'/0'/0/0",
    addrUrl: (a) => `https://mempool.space/address/${a}`,
    txUrl: (h) => `https://mempool.space/tx/${h}`,
  },
  ltc: {
    name: 'Litecoin', kind: 'utxo', symbol: 'LTC', coin: 'Litecoin', decimals: 8, cg: 'litecoin', platform: null,
    api: 'https://litecoinspace.org/api', network: LTC_NETWORK, path: "m/84'/2'/0'/0/0",
    addrUrl: (a) => `https://litecoinspace.org/address/${a}`,
    txUrl: (h) => `https://litecoinspace.org/tx/${h}`,
  },
  sol: {
    name: 'Solana', kind: 'sol', symbol: 'SOL', coin: 'Solana', decimals: 9, cg: 'solana', platform: 'solana',
    rpc: 'https://api.mainnet-beta.solana.com',
    addrUrl: (a) => `https://solscan.io/account/${a}`,
    txUrl: (h) => `https://solscan.io/tx/${h}`,
  },
  eth: {
    name: 'Ethereum', kind: 'evm', chainId: 1, symbol: 'ETH', coin: 'Ether', decimals: 18, cg: 'ethereum', platform: 'ethereum',
    rpc: 'https://ethereum-rpc.publicnode.com',
    addrUrl: (a) => `https://etherscan.io/address/${a}`,
    txUrl: (h) => `https://etherscan.io/tx/${h}`,
  },
  bsc: {
    name: 'BNB Chain', kind: 'evm', chainId: 56, symbol: 'BNB', coin: 'BNB', decimals: 18, cg: 'binancecoin', platform: 'binance-smart-chain',
    rpc: 'https://bsc-rpc.publicnode.com',
    addrUrl: (a) => `https://bscscan.com/address/${a}`,
    txUrl: (h) => `https://bscscan.com/tx/${h}`,
  },
  pol: {
    name: 'Polygon', kind: 'evm', chainId: 137, symbol: 'POL', coin: 'Polygon', decimals: 18, cg: 'polygon-ecosystem-token', platform: 'polygon-pos',
    rpc: 'https://polygon-bor-rpc.publicnode.com',
    addrUrl: (a) => `https://polygonscan.com/address/${a}`,
    txUrl: (h) => `https://polygonscan.com/tx/${h}`,
  },
};

const TESTNET: Partial<Record<NetId, NetworkConfig>> = {
  sol: {
    name: 'Solana Devnet', kind: 'sol', symbol: 'SOL', coin: 'Solana de teste', decimals: 9, cg: null, platform: null,
    rpc: 'https://api.devnet.solana.com',
    addrUrl: (a) => `https://solscan.io/account/${a}?cluster=devnet`,
    txUrl: (h) => `https://solscan.io/tx/${h}?cluster=devnet`,
  },
};

export let NETS: Partial<Record<NetId, NetworkConfig>> = MAINNET;
export let testMode = false;

export const token = (t: TokenRef): Asset => ({
  ...t,
  decimals: t.decimals ?? 0,
  native: false,
  id: `${t.net}:${t.address}`,
});

export function nativeAsset(net: NetId): Asset {
  const n = NETS[net];
  if (!n) throw new Error(`Rede ${net} indisponível`);
  return { id: `${net}:native`, net, symbol: n.symbol, name: n.coin, decimals: n.decimals, cg: n.cg, native: true };
}

export const resolveAsset = (ref: AssetRef): Asset => (ref.native ? nativeAsset(ref.net) : token(ref));

export const DEFAULT_FAVORITES: AssetRef[] = [
  { net: 'sol', native: true },
  { net: 'sol', symbol: 'USDT', name: 'Tether', address: 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB', decimals: 6, cg: 'tether' },
  { net: 'sol', symbol: 'USDC', name: 'USDC', address: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', decimals: 6, cg: 'usd-coin' },
  { net: 'eth', native: true },
  { net: 'eth', symbol: 'USDT', name: 'Tether', address: '0xdAC17F958D2ee523a2206206994597C13D831ec7', decimals: 6, cg: 'tether' },
  { net: 'eth', symbol: 'USDC', name: 'USDC', address: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48', decimals: 6, cg: 'usd-coin' },
];

export const TEST_ASSETS: AssetRef[] = [
  { net: 'sol', native: true },
  { net: 'sol', symbol: 'USDC', name: 'USDC de teste', address: '4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU', decimals: 6, cg: null },
];

export const normalize = (m: string): string => m.trim().toLowerCase().split(/\s+/).join(' ');
export const newMnemonic = (): string => generateMnemonic(wordlist, 256);
export const isValidMnemonic = (m: string): boolean => validateMnemonic(normalize(m), wordlist);

const encoder = new TextEncoder();

function slip10(seed: Uint8Array, path: string): Uint8Array {
  let digest = hmac(sha512, encoder.encode('ed25519 seed'), seed);
  let key = digest.slice(0, 32);
  let chain = digest.slice(32);
  for (const segment of path.split('/').slice(1)) {
    const data = new Uint8Array(37);
    data.set(key, 1);
    new DataView(data.buffer).setUint32(33, (parseInt(segment, 10) + 0x80000000) >>> 0);
    digest = hmac(sha512, chain, data);
    key = digest.slice(0, 32);
    chain = digest.slice(32);
  }
  return key;
}

export function deriveAccounts(mnemonic: string): Accounts {
  const phrase = normalize(mnemonic);
  const seed = mnemonicToSeedSync(phrase);
  const sol = Keypair.fromSeed(slip10(seed, "m/44'/501'/0'/0'"));
  const evm = Wallet.fromPhrase(phrase);
  const root = HDKey.fromMasterSeed(seed);
  const btcKey = root.derive(MAINNET.btc.path!);
  const ltcKey = root.derive(MAINNET.ltc.path!);
  const utxo: Record<UtxoNetId, HDKey> = { btc: btcKey, ltc: ltcKey };
  const addr = {
    sol: sol.publicKey.toBase58(),
    evm: evm.address,
    btc: p2wpkh(btcKey.publicKey!, MAINNET.btc.network).address!,
    ltc: p2wpkh(ltcKey.publicKey!, MAINNET.ltc.network).address!,
  };
  return { sol, evm, utxo, addr };
}

export function addressFor(acc: Accounts, net: NetId): string {
  const kind = NETS[net]?.kind;
  if (kind === 'sol') return acc.addr.sol;
  if (kind === 'utxo') return acc.addr[net as UtxoNetId];
  return acc.addr.evm;
}

async function chainApi(net: UtxoNetId, path: string, init?: RequestInit): Promise<string> {
  const res = await fetch(MAINNET[net].api! + path, init);
  const text = await res.text();
  if (!res.ok) throw new Error(text.slice(0, 160) || `Servidor da rede ${MAINNET[net].name} indisponível`);
  return text;
}

const chainJson = async <T>(net: UtxoNetId, path: string): Promise<T> => JSON.parse(await chainApi(net, path)) as T;

async function utxoBalance(net: UtxoNetId, address: string): Promise<number> {
  const info = await chainJson<UtxoAddressInfo>(net, `/address/${address}`);
  const c = info.chain_stats;
  const m = info.mempool_stats;
  return c.funded_txo_sum - c.spent_txo_sum + m.funded_txo_sum - m.spent_txo_sum;
}

async function feeRate(net: UtxoNetId): Promise<number> {
  const fees = await chainJson<{ halfHourFee?: number; hourFee?: number }>(net, '/v1/fees/recommended').catch(() => null);
  return Math.max(1, Number(fees?.halfHourFee) || Number(fees?.hourFee) || 2);
}

const utxoVbytes = (inputs: number, outputs: number): number => Math.ceil(10.5 + inputs * 68 + outputs * 31);

async function proxyFetch(url: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const body = typeof init.body === 'string' ? init.body : '';
  const text = await invoke<string>('rpc_post', { url: String(url), body });
  return new Response(text, { status: 200, headers: { 'Content-Type': 'application/json' } });
}

const connect = (url: string): Connection =>
  new Connection(url, { commitment: 'confirmed', fetch: proxyFetch, disableRetryOnRateLimit: true });

let solana = connect(MAINNET.sol.rpc!);

export function setTestMode(on: boolean): void {
  testMode = on;
  NETS = on ? TESTNET : MAINNET;
  solana = connect(NETS.sol!.rpc!);
}

const ERC20 = [
  'function balanceOf(address) view returns (uint256)',
  'function transfer(address,uint256) returns (bool)',
];
const ERC20_META = [
  'function symbol() view returns (string)',
  'function name() view returns (string)',
  'function decimals() view returns (uint8)',
];

const providers: Partial<Record<EvmNetId, JsonRpcProvider>> = {};
const provider = (net: EvmNetId): JsonRpcProvider =>
  (providers[net] ??= new JsonRpcProvider(MAINNET[net].rpc, MAINNET[net].chainId, { staticNetwork: true }));

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export async function getBalance(asset: Asset, acc: Accounts): Promise<number> {
  const n = NETS[asset.net];
  if (!n) throw new Error(`Rede ${asset.net} indisponível`);
  if (n.kind === 'utxo') return (await utxoBalance(asset.net as UtxoNetId, acc.addr[asset.net as UtxoNetId])) / 1e8;
  if (n.kind === 'sol') {
    const owner = new PublicKey(acc.addr.sol);
    if (asset.native) return (await solana.getBalance(owner)) / 1e9;
    const ata = getAssociatedTokenAddressSync(new PublicKey(asset.address!), owner, true);
    const res = await solana.getParsedAccountInfo(ata);
    const parsed = res.value?.data;
    if (parsed && 'parsed' in parsed) {
      return Number(parsed.parsed?.info?.tokenAmount?.uiAmount) || 0;
    }
    return 0;
  }
  const rpc = provider(asset.net as EvmNetId);
  if (asset.native) return Number(formatUnits(await rpc.getBalance(acc.addr.evm), 18));
  const contract = new Contract(asset.address!, ERC20, rpc);
  return Number(formatUnits(await contract.balanceOf(acc.addr.evm), asset.decimals));
}

async function coingecko<T>(path: string): Promise<T> {
  const res = await fetch(`https://api.coingecko.com/api/v3${path}`);
  if (res.status === 429) throw new Error('Muitas consultas seguidas. Aguarde alguns segundos.');
  if (!res.ok) throw new Error('Serviço de cotações indisponível');
  return res.json() as Promise<T>;
}

export async function getPrices(ids: (string | null)[]): Promise<PriceMap> {
  const list = [...new Set(ids.filter((id): id is string => !!id))];
  if (!list.length) return {};
  return coingecko<PriceMap>(`/simple/price?ids=${list.join(',')}&vs_currencies=brl,usd&include_24hr_change=true`);
}

function validUtxo(net: UtxoNetId, a: string): boolean {
  try {
    OutScript.encode(Address(MAINNET[net].network).decode(a));
    return true;
  } catch {
    return false;
  }
}

export function validAddress(net: NetId, address: string): boolean {
  const a = address.trim();
  const kind = NETS[net]?.kind;
  if (kind === 'utxo') return validUtxo(net as UtxoNetId, a);
  if (kind === 'sol') {
    if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(a)) return false;
    try {
      new PublicKey(a);
      return true;
    } catch {
      return false;
    }
  }
  return isAddress(a);
}

export const looksLikeAddress = (text: string): boolean =>
  validAddress('sol', text) || isAddress(text.trim()) || validUtxo('btc', text.trim()) || validUtxo('ltc', text.trim());

export function sameAddress(net: NetId, a: string, b: string): boolean {
  const x = String(a ?? '').trim();
  const y = String(b ?? '').trim();
  if (!x || !y) return false;
  if (['eth', 'bsc', 'pol'].includes(net)) return x.toLowerCase() === y.toLowerCase();
  if ((net === 'btc' || net === 'ltc') && /^(bc1|ltc1|tb1|tltc1)/i.test(x) && /^(bc1|ltc1|tb1|tltc1)/i.test(y)) {
    return x.toLowerCase() === y.toLowerCase();
  }
  return x === y;
}

export async function tokenInfo(net: NetId, address: string): Promise<TokenMeta> {
  if (MAINNET[net].kind === 'sol') {
    const res = await solana.getParsedAccountInfo(new PublicKey(address));
    const data = res.value?.data;
    const parsed = data && 'parsed' in data ? data.parsed : null;
    if (parsed?.type !== 'mint') throw new Error('Este endereço não é um token da Solana');
    return { decimals: Number(parsed.info.decimals) };
  }
  const contract = new Contract(address, ERC20_META, provider(net as EvmNetId));
  const [symbol, name, decimals] = await Promise.all([
    contract.symbol().catch(() => null),
    contract.name().catch(() => null),
    contract.decimals(),
  ]);
  return { symbol, name, decimals: Number(decimals) };
}

const PLATFORM_NET: Record<string, NetId> = Object.fromEntries(
  (Object.entries(MAINNET) as [NetId, NetworkConfig][])
    .filter(([, n]) => !!n.platform)
    .map(([net, n]) => [n.platform!, net]),
);

function tokensFromCoin(coin: CoinGeckoDetail): TokenRef[] {
  return Object.entries(PLATFORM_NET).flatMap(([platform, net]): TokenRef[] => {
    const detail = coin.detail_platforms?.[platform];
    if (!detail?.contract_address) return [];
    const address = MAINNET[net].kind === 'sol' ? detail.contract_address : getAddress(detail.contract_address);
    return [
      {
        net,
        symbol: coin.symbol.toUpperCase(),
        name: coin.name,
        address,
        decimals: detail.decimal_place ?? null,
        cg: coin.id,
        image: coin.image?.small || coin.image?.thumb || null,
      },
    ];
  });
}

async function withDecimals(t: TokenRef): Promise<TokenRef> {
  if (t.decimals != null) return t;
  return { ...t, decimals: (await tokenInfo(t.net, t.address)).decimals };
}

export async function searchCoins(query: string): Promise<CoinSearchItem[]> {
  const res = await coingecko<{ coins?: CoinSearchItem[] }>(`/search?query=${encodeURIComponent(query)}`);
  return (res.coins || []).slice(0, 8);
}

export async function coinAssets(id: string): Promise<AssetRef[]> {
  const coin = await coingecko<CoinGeckoDetail>(
    `/coins/${encodeURIComponent(id)}?localization=false&tickers=false&market_data=false&community_data=false&developer_data=false`,
  );
  const natives: NativeRef[] = (Object.keys(MAINNET) as NetId[])
    .filter((net) => MAINNET[net].cg === coin.id)
    .map((net) => ({ net, native: true }));
  const tokens = await Promise.all(tokensFromCoin(coin).map(withDecimals));
  return [...natives, ...tokens];
}

export function detectNets(address: string): NetId[] {
  const a = address.trim();
  if (isAddress(a)) return ['eth', 'bsc', 'pol'];
  if (validAddress('sol', a)) return ['sol'];
  if (validUtxo('btc', a)) return ['btc'];
  if (validUtxo('ltc', a)) return ['ltc'];
  return [];
}

export async function tokenByContract(net: NetId, address: string): Promise<TokenRef> {
  const platform = MAINNET[net].platform;
  const key = MAINNET[net].kind === 'sol' ? address : address.toLowerCase();
  const coin = platform ? await coingecko<CoinGeckoDetail>(`/coins/${platform}/contract/${key}`).catch(() => null) : null;
  const found = coin && tokensFromCoin(coin).find((t) => t.net === net);
  if (found) return withDecimals(found);
  const info = await tokenInfo(net, address);
  return {
    net,
    symbol: (info.symbol || 'TOKEN').toUpperCase(),
    name: info.name || `Token ${address.slice(0, 4)}…${address.slice(-4)}`,
    address: MAINNET[net].kind === 'sol' ? address : getAddress(address),
    decimals: info.decimals,
    cg: null,
    unverified: true,
  };
}

export async function estimateFee(asset: Asset, to: string): Promise<number> {
  const n = NETS[asset.net];
  if (!n) throw new Error(`Rede ${asset.net} indisponível`);
  if (n.kind === 'utxo') {
    const rate = await feeRate(asset.net as UtxoNetId);
    return (utxoVbytes(2, 2) * rate) / 1e8;
  }
  if (n.kind === 'sol') {
    let fee = 0.000005;
    if (!asset.native) {
      const ata = getAssociatedTokenAddressSync(new PublicKey(asset.address!), new PublicKey(to.trim()), true);
      if (!(await solana.getAccountInfo(ata))) fee += 0.00203928;
    }
    return fee;
  }
  const data = await provider(asset.net as EvmNetId).getFeeData();
  const price = data.maxFeePerGas ?? data.gasPrice;
  if (price == null) throw new Error('Taxa indisponível');
  return Number(formatUnits(price * (asset.native ? 21000n : 70000n), 18));
}

async function confirmSolana(signature: string, lastValidBlockHeight = Number.MAX_SAFE_INTEGER): Promise<string> {
  for (let i = 0; i < 60; i++) {
    await sleep(1500);
    let status = null;
    try {
      status = (await solana.getSignatureStatuses([signature])).value[0];
    } catch {
      continue;
    }
    if (status?.err) throw new Error('A rede rejeitou a transação');
    if (status && status.confirmationStatus && ['confirmed', 'finalized'].includes(status.confirmationStatus)) {
      return signature;
    }
    let height: number;
    try {
      height = await solana.getBlockHeight();
    } catch {
      continue;
    }
    if (height > lastValidBlockHeight) {
      throw new Error('A transação expirou. Tente novamente.');
    }
  }
  throw new Error('A transação foi enviada, mas demorou para confirmar. Verifique no explorador.');
}

export async function airdrop(acc: Accounts): Promise<string> {
  if (!testMode) throw new Error('Disponível apenas no modo de teste');
  try {
    const signature = await solana.requestAirdrop(acc.sol.publicKey, 1e9);
    return await confirmSolana(signature);
  } catch {
    throw new Error('O faucet da Devnet recusou o pedido agora. Tente pelo site faucet.solana.com.');
  }
}

export async function send(asset: Asset, to: string, amountText: string, acc: Accounts): Promise<string> {
  const dest = to.trim();
  const amount = parseUnits(amountText, asset.decimals);
  if (amount <= 0n) throw new Error('Valor inválido');
  const n = NETS[asset.net];
  if (!n) throw new Error(`Rede ${asset.net} indisponível`);

  if (n.kind === 'utxo') return sendUtxo(asset.net as UtxoNetId, dest, amount, acc);

  if (n.kind === 'sol') {
    const signer = acc.sol;
    const recipient = new PublicKey(dest);
    const tx = new Transaction();
    if (asset.native) {
      tx.add(SystemProgram.transfer({ fromPubkey: signer.publicKey, toPubkey: recipient, lamports: amount }));
    } else {
      const mint = new PublicKey(asset.address!);
      const source = getAssociatedTokenAddressSync(mint, signer.publicKey);
      const target = getAssociatedTokenAddressSync(mint, recipient, true);
      tx.add(createAssociatedTokenAccountIdempotentInstruction(signer.publicKey, target, recipient, mint));
      tx.add(createTransferCheckedInstruction(source, mint, target, signer.publicKey, amount, asset.decimals));
    }
    const { blockhash, lastValidBlockHeight } = await solana.getLatestBlockhash('confirmed');
    tx.recentBlockhash = blockhash;
    tx.feePayer = signer.publicKey;
    tx.sign(signer);
    const signature = await solana.sendRawTransaction(tx.serialize(), { maxRetries: 5 });
    return confirmSolana(signature, lastValidBlockHeight);
  }

  const signer = acc.evm.connect(provider(asset.net as EvmNetId));
  const tx = asset.native
    ? await signer.sendTransaction({ to: dest, value: amount })
    : await new Contract(asset.address!, ERC20, signer).transfer(dest, amount);
  await tx.wait(1);
  return tx.hash;
}

async function sendUtxo(net: UtxoNetId, dest: string, amount: bigint, acc: Accounts): Promise<string> {
  const dust = 546n;
  if (amount < dust) throw new Error('Valor muito pequeno para esta rede');
  const n = MAINNET[net];
  const key = acc.utxo[net];
  if (!key.privateKey || !key.publicKey) throw new Error('Chave UTXO indisponível');
  const own = p2wpkh(key.publicKey, n.network);
  const coins = (await chainJson<UtxoCoin[]>(net, `/address/${own.address}/utxo`)).sort((a, b) => b.value - a.value);
  if (!coins.length) throw new Error('Sem saldo disponível nesta rede');
  const rate = await feeRate(net);
  const picked: UtxoCoin[] = [];
  let total = 0n;
  let fee = 0n;
  for (const c of coins) {
    picked.push(c);
    total += BigInt(c.value);
    fee = BigInt(utxoVbytes(picked.length, 2) * rate);
    if (total >= amount + fee) break;
  }
  if (total < amount + fee) {
    const feeOnly = BigInt(utxoVbytes(picked.length, 1) * rate);
    if (total >= amount + feeOnly) fee = feeOnly;
    else throw new Error('O saldo não cobre valor e taxa. Use MAX.');
  }
  const tx = new BtcTransaction();
  for (const c of picked) {
    tx.addInput({ txid: c.txid, index: c.vout, witnessUtxo: { script: own.script, amount: BigInt(c.value) } });
  }
  tx.addOutputAddress(dest, amount, n.network);
  const change = total - amount - fee;
  if (change >= dust) tx.addOutputAddress(own.address!, change, n.network);
  tx.sign(key.privateKey);
  tx.finalize();
  const txid = await chainApi(net, '/tx', { method: 'POST', body: hex.encode(tx.extract()) });
  return txid.trim();
}
