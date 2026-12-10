export const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const sum = (list, fn = (x) => x) => list.reduce((acc, x) => acc + fn(x), 0);
export const mean = (list) => (list.length ? sum(list) / list.length : null);
export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
export const dayKey = (ms) => new Date(ms).toISOString().slice(0, 10);
export const DAY = 86400000;
export const HOUR = 3600000;

/** Missing data stays null; it is never turned into 0. */
export function num(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/** Text from outside is shortened and stripped of control and markup characters before display. */
export function cleanText(value, max = 40) {
  if (typeof value !== 'string') return '';
  return value
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/g, '')
    .replace(/[`|<>[\]*_#\\]/g, '')
    .replace(/:\/\//g, ' ')
    .trim()
    .slice(0, max);
}

/** Money for people, in naira with the symbol from the settings. */
export const naira = (v, symbol = '₦') => {
  if (!isNum(v)) return 'n/a';
  const sign = v < 0 ? '-' : '';
  const a = Math.abs(v);
  return `${sign}${symbol}${a.toLocaleString('en-US', { minimumFractionDigits: a % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;
};
export const pctText = (v, dp = 1) => (isNum(v) ? `${v.toFixed(dp)}%` : 'n/a');
export const signedPct = (v, dp = 1) => (isNum(v) ? `${v >= 0 ? '+' : ''}${v.toFixed(dp)}%` : 'n/a');

/** Small deterministic random generator (mulberry32) so simulations and tests repeat exactly. */
export function seededRng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
