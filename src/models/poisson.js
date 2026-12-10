// Goal-count maths: Poisson scores with the Dixon-Coles correction for low scores.
import { sum } from '../util.js';

const factorials = [1];
for (let i = 1; i <= 25; i += 1) factorials[i] = factorials[i - 1] * i;
export const poisson = (k, lambda) => Math.exp(-lambda) * lambda ** k / factorials[k];

/** Dixon-Coles adjustment: real 0-0, 1-0, 0-1 and 1-1 scores do not follow plain Poisson. */
export function tau(x, y, lambda, mu, rho) {
  if (x === 0 && y === 0) return 1 - lambda * mu * rho;
  if (x === 0 && y === 1) return 1 + lambda * rho;
  if (x === 1 && y === 0) return 1 + mu * rho;
  if (x === 1 && y === 1) return 1 - rho;
  return 1;
}

/** matrix[h][a] = chance of that exact score. Rows add up to one after normalising. */
export function scoreMatrix(lambda, mu, rho = 0, maxGoals = 10) {
  const m = [];
  let total = 0;
  for (let h = 0; h <= maxGoals; h += 1) {
    m[h] = [];
    for (let a = 0; a <= maxGoals; a += 1) {
      const p = Math.max(0, poisson(h, lambda) * poisson(a, mu) * tau(h, a, lambda, mu, rho));
      m[h][a] = p;
      total += p;
    }
  }
  return m.map((row) => row.map((p) => p / total));
}

const cells = (m, test) => {
  let s = 0;
  for (let h = 0; h < m.length; h += 1) for (let a = 0; a < m[h].length; a += 1) if (test(h, a)) s += m[h][a];
  return s;
};

/** Every market this model can price from a score matrix. */
export function marketProbabilities(m) {
  const home = cells(m, (h, a) => h > a);
  const draw = cells(m, (h, a) => h === a);
  const away = cells(m, (h, a) => h < a);
  const over = (line) => cells(m, (h, a) => h + a > line);
  const out = {
    home, draw, away,
    doubleChance: { homeOrDraw: home + draw, awayOrDraw: away + draw, homeOrAway: home + away },
    drawNoBet: { home: home / (home + away), away: away / (home + away) },
    over: { 0.5: over(0.5), 1.5: over(1.5), 2.5: over(2.5), 3.5: over(3.5) },
    btts: cells(m, (h, a) => h > 0 && a > 0),
    teamTotals: {
      homeOver0_5: cells(m, (h) => h > 0.5), homeOver1_5: cells(m, (h) => h > 1.5),
      awayOver0_5: cells(m, (h, a) => a > 0.5), awayOver1_5: cells(m, (h, a) => a > 1.5),
    },
  };
  let best = { h: 0, a: 0, p: 0 };
  for (let h = 0; h < m.length; h += 1) for (let a = 0; a < m[h].length; a += 1) if (m[h][a] > best.p) best = { h, a, p: m[h][a] };
  out.mostLikelyScore = best;
  return out;
}
export const totalCheck = (m) => sum(m.flat());
