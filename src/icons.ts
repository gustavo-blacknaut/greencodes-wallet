const stroke = (paths: string): string =>
  `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>`;

export const I = {
  grid: stroke('<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>'),
  up: stroke('<path d="M7 17 17 7"/><path d="M8 7h9v9"/>'),
  down: stroke('<path d="M17 7 7 17"/><path d="M16 17H7V8"/>'),
  gear: stroke('<path d="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"/>'),
  clock: stroke('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),
  lock: stroke('<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>'),
  refresh: stroke('<path d="M3 12a9 9 0 0 1 15.5-6.2L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-15.5 6.2L3 16"/><path d="M3 21v-5h5"/>'),
  copy: stroke('<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/>'),
  ext: stroke('<path d="M14 4h6v6"/><path d="M10 14 20 4"/><path d="M19 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h4"/>'),
  check: stroke('<path d="M20 6 9 17l-5-5"/>'),
  x: stroke('<path d="M18 6 6 18"/><path d="m6 6 12 12"/>'),
  chev: stroke('<path d="m6 9 6 6 6-6"/>'),
  key: stroke('<circle cx="8" cy="15" r="4"/><path d="m10.8 12.2 8.7-8.7"/><path d="m16 6 3 3"/><path d="m14 8 2 2"/>'),
  save: stroke('<path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/>'),
  alert: stroke('<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4"/><path d="M12 17h.01"/>'),
  shield: stroke('<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z"/>'),
  eye: stroke('<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>'),
  star: stroke('<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/>'),
  search: stroke('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>'),
  plus: stroke('<path d="M12 5v14"/><path d="M5 12h14"/>'),
  flask: stroke('<path d="M9 3h6"/><path d="M10 3v6L4.5 18.5A1.7 1.7 0 0 0 6 21h12a1.7 1.7 0 0 0 1.5-2.5L14 9V3"/><path d="M7 15h10"/>'),
  trash: stroke('<path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/>'),
} as const;

export type IconName = keyof typeof I;

export const COLOR: Record<string, string> = {
  BTC: '#f7931a',
  LTC: '#345d9d',
  SOL: '#9b6bff',
  ETH: '#627eea',
  BNB: '#f3ba2f',
  POL: '#8247e5',
  USDT: '#26a17b',
  USDC: '#2775ca',
};

const LOGOS: Record<string, string> = {
  BTC: `<circle cx="16" cy="16" r="16" fill="#f7931a"/><path fill="#fff" d="M22.2 14c.3-2-1.2-3-3.3-3.8l.7-2.7-1.6-.4-.7 2.6-1.3-.3.7-2.6-1.6-.4-.7 2.7-1-.3-2.3-.5-.4 1.7s1.2.3 1.2.3c.7.2.8.6.8 1l-.8 3.1.2.1-.2-.1-1.1 4.4c-.1.2-.3.5-.8.4 0 0-1.2-.3-1.2-.3l-.8 1.8 2.1.5 1.2.3-.7 2.7 1.6.4.7-2.7 1.3.3-.7 2.7 1.6.4.7-2.7c2.8.5 4.9.3 5.8-2.2.7-2-.1-3.2-1.5-3.9 1-.2 1.8-.9 2-2.4zm-3.7 5.2c-.5 2-3.9.9-5 .7l.9-3.6c1.1.3 4.6.8 4.1 2.9zm.5-5.3c-.5 1.8-3.3.9-4.2.7l.8-3.2c.9.2 3.9.6 3.4 2.5z"/>`,
  LTC: `<circle cx="16" cy="16" r="16" fill="#345d9d"/><path fill="#fff" d="m10.4 19.6-1.6.6.8-3.1 1.6-.6L13.5 8h5.6l-1.7 6.3 1.6-.6-.8 3.1-1.6.6-1.2 4.4h8.5l-1 3.6H8.6z"/>`,
  SOL: `<circle cx="16" cy="16" r="16" fill="#101010"/><defs><linearGradient id="lg-sol" x1="8" y1="24" x2="24" y2="8" gradientUnits="userSpaceOnUse"><stop stop-color="#9945ff"/><stop offset="1" stop-color="#14f195"/></linearGradient></defs><g fill="url(#lg-sol)"><path d="M10.6 19.4a.7.7 0 0 1 .5-.2h12.4c.3 0 .5.4.2.6l-2.4 2.4a.7.7 0 0 1-.5.2H8.4c-.3 0-.5-.4-.2-.6z"/><path d="M10.6 9.8a.7.7 0 0 1 .5-.2h12.4c.3 0 .5.4.2.6l-2.4 2.4a.7.7 0 0 1-.5.2H8.4c-.3 0-.5-.4-.2-.6z"/><path d="M21.4 14.6a.7.7 0 0 0-.5-.2H8.5c-.3 0-.5.4-.2.6l2.4 2.4a.7.7 0 0 0 .5.2h12.4c.3 0 .5-.4.2-.6z"/></g>`,
  ETH: `<circle cx="16" cy="16" r="16" fill="#627eea"/><g fill="#fff"><path fill-opacity=".6" d="M16.5 4v8.87l7.5 3.35z"/><path d="M16.5 4 9 16.22l7.5-3.35z"/><path fill-opacity=".6" d="M16.5 21.97V28L24 17.62z"/><path d="M16.5 28v-6.03L9 17.62z"/><path fill-opacity=".2" d="m16.5 20.57 7.5-4.35-7.5-3.35z"/><path fill-opacity=".6" d="m9 16.22 7.5 4.35v-7.7z"/></g>`,
  BNB: `<circle cx="16" cy="16" r="16" fill="#f3ba2f"/><path fill="#fff" d="M12.12 14.47 16 10.6l3.89 3.89 2.26-2.26L16 6.07l-6.14 6.14zM6.07 16l2.26-2.26L10.6 16l-2.26 2.26zm6.05 1.53L16 21.4l3.89-3.89 2.26 2.26L16 25.93l-6.14-6.14zM21.4 16l2.26-2.26L25.93 16l-2.26 2.26zm-3.11 0L16 13.71 14.31 15.4l-.2.19-.4.41L16 18.29z"/>`,
  POL: `<circle cx="16" cy="16" r="16" fill="#8247e5"/><path fill="#fff" d="M21.1 12.9a1.3 1.3 0 0 0-1.2 0l-2.8 1.7-1.9 1-2.8 1.7a1.3 1.3 0 0 1-1.2 0l-2.2-1.3a1.2 1.2 0 0 1-.6-1v-2.6a1.2 1.2 0 0 1 .6-1l2.2-1.3a1.3 1.3 0 0 1 1.2 0l2.2 1.3a1.2 1.2 0 0 1 .6 1v1.7l1.9-1.1V10a1.2 1.2 0 0 0-.6-1l-4.1-2.4a1.3 1.3 0 0 0-1.2 0L7 9a1.2 1.2 0 0 0-.6 1v4.8a1.2 1.2 0 0 0 .6 1l4.2 2.4a1.3 1.3 0 0 0 1.2 0l2.8-1.6 1.9-1.1 2.8-1.6a1.3 1.3 0 0 1 1.2 0l2.2 1.3a1.2 1.2 0 0 1 .6 1v2.6a1.2 1.2 0 0 1-.6 1l-2.2 1.3a1.3 1.3 0 0 1-1.2 0l-2.2-1.3a1.2 1.2 0 0 1-.6-1v-1.6l-1.9 1.1v1.7a1.2 1.2 0 0 0 .6 1l4.2 2.4a1.3 1.3 0 0 0 1.2 0l4.2-2.4a1.2 1.2 0 0 0 .6-1v-4.9a1.2 1.2 0 0 0-.6-1z"/>`,
  USDT: `<circle cx="16" cy="16" r="16" fill="#26a17b"/><path fill="#fff" d="M17.92 17.38v-.01c-.11.01-.68.04-1.95.04-1.02 0-1.73-.03-1.99-.04v.01c-3.9-.17-6.82-.85-6.82-1.67s2.92-1.49 6.82-1.67v2.65c.26.02.99.06 2 .06 1.21 0 1.82-.05 1.93-.06v-2.65c3.9.18 6.8.86 6.8 1.67s-2.9 1.5-6.8 1.67m0-3.6v-2.37h5.44V7.8H8.56v3.61H14v2.37c-4.42.2-7.75 1.08-7.75 2.13s3.33 1.92 7.75 2.13v7.6h3.92v-7.6c4.41-.2 7.73-1.08 7.73-2.13s-3.32-1.93-7.73-2.13"/>`,
  USDC: `<circle cx="16" cy="16" r="16" fill="#2775ca"/><g fill="#fff"><path d="M20.4 18.3c0-2.3-1.4-3.1-4.1-3.4-2-.3-2.4-.8-2.4-1.7s.7-1.5 2-1.5c1.2 0 1.8.4 2.2 1.4.1.2.2.3.4.3h1c.2 0 .4-.2.4-.4v-.1a3.3 3.3 0 0 0-3-2.7V8.9c0-.2-.2-.4-.5-.5h-1c-.2 0-.4.2-.5.5v1.4c-2 .3-3.2 1.6-3.2 3.3 0 2.2 1.3 3 4.1 3.4 1.8.3 2.4.7 2.4 1.8s-.9 1.8-2.2 1.8c-1.7 0-2.3-.7-2.5-1.7-.1-.3-.3-.4-.5-.4h-1.1c-.2 0-.4.2-.4.4v.1c.3 1.6 1.3 2.7 3.4 3v1.5c0 .2.2.4.5.5h1c.2 0 .4-.2.5-.5V21c2-.4 3.3-1.7 3.3-3.6z"/><path d="M12.6 25a8.7 8.7 0 0 1 0-16.4c.3-.1.4-.3.4-.6v-.9c0-.2-.1-.4-.4-.5h-.1a10.4 10.4 0 0 0 0 19.8c.2.1.5 0 .5-.2v-1c0-.1-.1-.3-.4-.4zm6.8-18.5c-.2-.1-.5 0-.5.2v1c0 .2.2.4.4.5a8.7 8.7 0 0 1 0 16.4c-.3.1-.4.3-.4.6v.9c0 .2.1.4.4.5h.1a10.4 10.4 0 0 0 0-19.8z"/></g>`,
};

export const logo = (symbol: string): string => `<svg viewBox="0 0 32 32">${LOGOS[symbol] ?? ''}</svg>`;

export const hasLogo = (symbol: string): boolean => Object.hasOwn(LOGOS, symbol);

export function colorFor(symbol: string): string {
  if (COLOR[symbol]) return COLOR[symbol];
  let hue = 0;
  for (const ch of symbol) hue = (hue * 31 + ch.charCodeAt(0)) % 360;
  return `hsl(${hue} 50% 52%)`;
}

export const avatar = (symbol: string): string =>
  `<svg viewBox="0 0 32 32"><circle cx="16" cy="16" r="16" fill="${colorFor(symbol)}"/><text x="16" y="20" text-anchor="middle" font-size="${
    symbol.length > 3 ? 9 : 11
  }" font-weight="700" fill="#fff" font-family="Inter Variable, sans-serif">${symbol.slice(0, 4)}</text></svg>`;
