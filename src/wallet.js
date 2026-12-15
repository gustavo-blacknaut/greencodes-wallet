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
import { Wallet, JsonRpcProvider, Contract, parseUnits, formatUnits, isAddress, getAddress } from 'ethers';
import { invoke } from '@tauri-apps/api/core';
import { HDKey } from '@scure/bip32';
import { Transaction as BtcTransaction, p2wpkh, Address, OutScript, NETWORK as BTC_NETWORK } from '@scure/btc-signer';
import { hex } from '@scure/base';

const LTC_NETWORK = { bech32: 'ltc', pubKeyHash: 0x30, scriptHash: 0x32, wif: 0xb0 };

const MAINNET = {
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

const TESTNET = {
  sol: {
    name: 'Solana Devnet', kind: 'sol', symbol: 'SOL', coin: 'Solana de teste', decimals: 9, cg: null, platform: null,
    rpc: 'https://api.devnet.solana.com',
    addrUrl: (a) => `https://solscan.io/account/${a}?cluster=devnet`,
    txUrl: (h) => `https://solscan.io/tx/${h}?cluster=devnet`,
  },
};

export let NETS = MAINNET;
export let testMode = false;

export const token = (t) => ({ ...t, native: false, id: `${t.net}:${t.address}` });

export function nativeAsset(net) {
  const n = NETS[net];
  return { id: `${net}:native`, net, symbol: n.symbol, name: n.coin, decimals: n.decimals, cg: n.cg, native: true };
}

export const resolveAsset = (ref) => (ref.native ? nativeAsset(ref.net) : token(ref));

export const DEFAULT_FAVORITES = [
  { net: 'sol', native: true },
  { net: 'sol', symbol: 'USDT', name: 'Tether', address: 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB', decimals: 6, cg: 'tether' },
  { net: 'sol', symbol: 'USDC', name: 'USDC', address: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', decimals: 6, cg: 'usd-coin' },
  { net: 'eth', native: true },
  { net: 'eth', symbol: 'USDT', name: 'Tether', address: '0xdAC17F958D2ee523a2206206994597C13D831ec7', decimals: 6, cg: 'tether' },
  { net: 'eth', symbol: 'USDC', name: 'USDC', address: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48', decimals: 6, cg: 'usd-coin' },
];

export const TEST_ASSETS = [
  { net: 'sol', native: true },
  { net: 'sol', symbol: 'USDC', name: 'USDC de teste', address: '4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU', decimals: 6, cg: null },
];

export const normalize = (m) => m.trim().toLowerCase().split(/\s+/).join(' ');
export const newMnemonic = () => generateMnemonic(wordlist, 256);
export const isValidMnemonic = (m) => validateMnemonic(normalize(m), wordlist);

const encoder = new TextEncoder();

function slip10(seed, path) {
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

export function deriveAccounts(mnemonic) {
  const phrase = normalize(mnemonic);
  const seed = mnemonicToSeedSync(phrase);
  const sol = Keypair.fromSeed(slip10(seed, "m/44'/501'/0'/0'"));
  const evm = Wallet.fromPhrase(phrase);
  const root = HDKey.fromMasterSeed(seed);
  const utxo = {};
  const addr = { sol: sol.publicKey.toBase58(), evm: evm.address };
  for (const net of ['btc', 'ltc']) {
    const key = root.derive(MAINNET[net].path);
    utxo[net] = key;
    addr[net] = p2wpkh(key.publicKey, MAINNET[net].network).address;
  }
  return { sol, evm, utxo, addr };
}

export function addressFor(acc, net) {
  const kind = NETS[net].kind;
  if (kind === 'sol') return acc.addr.sol;
  if (kind === 'utxo') return acc.addr[net];
  return acc.addr.evm;
}

async function chainApi(net, path, init) {
  const res = await fetch(MAINNET[net].api + path, init);
  const text = await res.text();
  if (!res.ok) throw new Error(text.slice(0, 160) || `Servidor da rede ${MAINNET[net].name} indisponível`);
  return text;
}

const chainJson = async (net, path) => JSON.parse(await chainApi(net, path));

async function utxoBalance(net, address) {
  const info = await chainJson(net, `/address/${address}`);
  const c = info.chain_stats;
  const m = info.mempool_stats;
  return c.funded_txo_sum - c.spent_txo_sum + m.funded_txo_sum - m.spent_txo_sum;
}

async function feeRate(net) {
  const fees = await chainJson(net, '/v1/fees/recommended').catch(() => null);
  return Math.max(1, Number(fees?.halfHourFee) || Number(fees?.hourFee) || 2);
}

const utxoVbytes = (inputs, outputs) => Math.ceil(10.5 + inputs * 68 + outputs * 31);

async function proxyFetch(url, init = {}) {
  const text = await invoke('rpc_post', { url: String(url), body: String(init.body ?? '') });
  return new Response(text, { status: 200, headers: { 'Content-Type': 'application/json' } });
}

const connect = (url) => new Connection(url, { commitment: 'confirmed', fetch: proxyFetch, disableRetryOnRateLimit: true });
let solana = connect(MAINNET.sol.rpc);

export function setTestMode(on) {
  testMode = on;
  NETS = on ? TESTNET : MAINNET;
  solana = connect(NETS.sol.rpc);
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

const providers = {};
const provider = (net) =>
  (providers[net] ||= new JsonRpcProvider(MAINNET[net].rpc, MAINNET[net].chainId, { staticNetwork: true }));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function getBalance(asset, acc) {
  if (NETS[asset.net].kind === 'utxo') return (await utxoBalance(asset.net, acc.addr[asset.net])) / 1e8;
  if (NETS[asset.net].kind === 'sol') {
    const owner = new PublicKey(acc.addr.sol);
    if (asset.native) return (await solana.getBalance(owner)) / 1e9;
    const ata = getAssociatedTokenAddressSync(new PublicKey(asset.address), owner, true);
    const res = await solana.getParsedAccountInfo(ata);
    return res.value?.data?.parsed?.info?.tokenAmount?.uiAmount || 0;
  }
  const rpc = provider(asset.net);
  if (asset.native) return Number(formatUnits(await rpc.getBalance(acc.addr.evm), 18));
  const contract = new Contract(asset.address, ERC20, rpc);
  return Number(formatUnits(await contract.balanceOf(acc.addr.evm), asset.decimals));
}

async function coingecko(path) {
  const res = await fetch(`https://api.coingecko.com/api/v3${path}`);
  if (res.status === 429) throw new Error('Muitas consultas seguidas. Aguarde alguns segundos.');
  if (!res.ok) throw new Error('Serviço de cotações indisponível');
  return res.json();
}

export async function getPrices(ids) {
  const list = [...new Set(ids.filter(Boolean))];
  if (!list.length) return {};
  return coingecko(`/simple/price?ids=${list.join(',')}&vs_currencies=brl,usd&include_24hr_change=true`);
}

function validUtxo(net, a) {
  try {
    OutScript.encode(Address(MAINNET[net].network).decode(a));
    return true;
  } catch {
    return false;
  }
}

export function validAddress(net, address) {
  const a = address.trim();
  if (NETS[net].kind === 'utxo') return validUtxo(net, a);
  if (NETS[net].kind === 'sol') {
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

export const looksLikeAddress = (text) =>
  validAddress('sol', text) || isAddress(text.trim()) || validUtxo('btc', text.trim()) || validUtxo('ltc', text.trim());

export function sameAddress(net, a, b) {
  const x = String(a ?? '').trim();
  const y = String(b ?? '').trim();
  if (!x || !y) return false;
  if (['eth', 'bsc', 'pol'].includes(net)) return x.toLowerCase() === y.toLowerCase();
  if ((net === 'btc' || net === 'ltc') && /^(bc1|ltc1|tb1|tltc1)/i.test(x) && /^(bc1|ltc1|tb1|tltc1)/i.test(y)) {
    return x.toLowerCase() === y.toLowerCase();
  }
  return x === y;
}

export async function tokenInfo(net, address) {
  if (MAINNET[net].kind === 'sol') {
    const res = await solana.getParsedAccountInfo(new PublicKey(address));
    const parsed = res.value?.data?.parsed;
    if (parsed?.type !== 'mint') throw new Error('Este endereço não é um token da Solana');
    return { decimals: parsed.info.decimals };
  }
  const contract = new Contract(address, ERC20_META, provider(net));
  const [symbol, name, decimals] = await Promise.all([
    contract.symbol().catch(() => null),
    contract.name().catch(() => null),
    contract.decimals(),
  ]);
  return { symbol, name, decimals: Number(decimals) };
}

const PLATFORM_NET = Object.fromEntries(Object.entries(MAINNET).filter(([, n]) => n.platform).map(([net, n]) => [n.platform, net]));

function tokensFromCoin(coin) {
  return Object.entries(PLATFORM_NET).flatMap(([platform, net]) => {
    const detail = coin.detail_platforms?.[platform];
    if (!detail?.contract_address) return [];
    const address = MAINNET[net].kind === 'sol' ? detail.contract_address : getAddress(detail.contract_address);
    return [{
      net,
      symbol: coin.symbol.toUpperCase(),
      name: coin.name,
      address,
      decimals: detail.decimal_place ?? null,
      cg: coin.id,
      image: coin.image?.small || coin.image?.thumb || null,
    }];
  });
}

async function withDecimals(t) {
  if (t.decimals != null) return t;
  return { ...t, decimals: (await tokenInfo(t.net, t.address)).decimals };
}

export async function searchCoins(query) {
  const res = await coingecko(`/search?query=${encodeURIComponent(query)}`);
  return (res.coins || []).slice(0, 8);
}

export async function coinAssets(id) {
  const coin = await coingecko(
    `/coins/${encodeURIComponent(id)}?localization=false&tickers=false&market_data=false&community_data=false&developer_data=false`,
  );
  const natives = Object.keys(MAINNET).filter((net) => MAINNET[net].cg === coin.id).map((net) => ({ net, native: true }));
  const tokens = await Promise.all(tokensFromCoin(coin).map(withDecimals));
  return [...natives, ...tokens];
}

export function detectNets(address) {
  const a = address.trim();
  if (isAddress(a)) return ['eth', 'bsc', 'pol'];
  if (validAddress('sol', a)) return ['sol'];
  if (validUtxo('btc', a)) return ['btc'];
  if (validUtxo('ltc', a)) return ['ltc'];
  return [];
}

export async function tokenByContract(net, address) {
  const platform = MAINNET[net].platform;
  const key = MAINNET[net].kind === 'sol' ? address : address.toLowerCase();
  const coin = await coingecko(`/coins/${platform}/contract/${key}`).catch(() => null);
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

export async function estimateFee(asset, to) {
  if (NETS[asset.net].kind === 'utxo') {
    const rate = await feeRate(asset.net);
    return (utxoVbytes(2, 2) * rate) / 1e8;
  }
  if (NETS[asset.net].kind === 'sol') {
    let fee = 0.000005;
    if (!asset.native) {
      const ata = getAssociatedTokenAddressSync(new PublicKey(asset.address), new PublicKey(to.trim()), true);
      if (!(await solana.getAccountInfo(ata))) fee += 0.00203928;
    }
    return fee;
  }
  const data = await provider(asset.net).getFeeData();
  const price = data.maxFeePerGas ?? data.gasPrice;
  if (price == null) throw new Error('Taxa indisponível');
  return Number(formatUnits(price * (asset.native ? 21000n : 70000n), 18));
}

async function confirmSolana(signature, lastValidBlockHeight = Number.MAX_SAFE_INTEGER) {
  for (let i = 0; i < 60; i++) {
    await sleep(1500);
    let status = null;
    try {
      status = (await solana.getSignatureStatuses([signature])).value[0];
    } catch {
      continue;
    }
    if (status?.err) throw new Error('A rede rejeitou a transação');
    if (status && ['confirmed', 'finalized'].includes(status.confirmationStatus)) return signature;
    let height = null;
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

export async function airdrop(acc) {
  if (!testMode) throw new Error('Disponível apenas no modo de teste');
  try {
    const signature = await solana.requestAirdrop(acc.sol.publicKey, 1e9);
    return await confirmSolana(signature);
  } catch {
    throw new Error('O faucet da Devnet recusou o pedido agora. Tente pelo site faucet.solana.com.');
  }
}

export async function send(asset, to, amountText, acc) {
  const dest = to.trim();
  const amount = parseUnits(amountText, asset.decimals);
  if (amount <= 0n) throw new Error('Valor inválido');

  if (NETS[asset.net].kind === 'utxo') return sendUtxo(asset.net, dest, amount, acc);

  if (NETS[asset.net].kind === 'sol') {
    const signer = acc.sol;
    const recipient = new PublicKey(dest);
    const tx = new Transaction();
    if (asset.native) {
      tx.add(SystemProgram.transfer({ fromPubkey: signer.publicKey, toPubkey: recipient, lamports: amount }));
    } else {
      const mint = new PublicKey(asset.address);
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

  const signer = acc.evm.connect(provider(asset.net));
  const tx = asset.native
    ? await signer.sendTransaction({ to: dest, value: amount })
    : await new Contract(asset.address, ERC20, signer).transfer(dest, amount);
  await tx.wait(1);
  return tx.hash;
}

async function sendUtxo(net, dest, amount, acc) {
  const dust = 546n;
  if (amount < dust) throw new Error('Valor muito pequeno para esta rede');
  const n = MAINNET[net];
  const key = acc.utxo[net];
  const own = p2wpkh(key.publicKey, n.network);
  const coins = (await chainJson(net, `/address/${own.address}/utxo`)).sort((a, b) => b.value - a.value);
  if (!coins.length) throw new Error('Sem saldo disponível nesta rede');
  const rate = await feeRate(net);
  const picked = [];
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
  if (change >= dust) tx.addOutputAddress(own.address, change, n.network);
  tx.sign(key.privateKey);
  tx.finalize();
  const txid = await chainApi(net, '/tx', { method: 'POST', body: hex.encode(tx.extract()) });
  return txid.trim();
}
