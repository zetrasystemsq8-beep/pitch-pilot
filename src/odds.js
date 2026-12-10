// Odds maths: removing the bookmaker margin, expected value and stake size.
import { isNum } from './util.js';

/** Chances implied by decimal odds with the margin removed proportionally. Null if any price is missing. */
export function fairProbabilities(prices) {
  const keys = Object.keys(prices);
  if (!keys.length || keys.some((k) => !isNum(prices[k]) || prices[k] <= 1)) return null;
  const raw = Object.fromEntries(keys.map((k) => [k, 1 / prices[k]]));
  const total = keys.reduce((s, k) => s + raw[k], 0);
  return { probs: Object.fromEntries(keys.map((k) => [k, raw[k] / total])), margin: total - 1 };
}

/** Expected profit per 1 staked: probability times odds, minus 1. */
export const expectedValue = (prob, odds) => prob * odds - 1;

/** Full Kelly fraction of the bankroll; 0 when there is no edge. */
export const kellyFraction = (prob, odds) => (odds > 1 ? Math.max(0, (prob * odds - 1) / (odds - 1)) : 0);
