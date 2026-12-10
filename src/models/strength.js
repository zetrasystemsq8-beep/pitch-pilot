// Team strength: a time-weighted Dixon-Coles style fit, and Elo ratings.
import { DAY, sum } from '../util.js';
import { tau } from './poisson.js';

const EPS = 1e-9;

/**
 * Fit attack and defence strengths for one league.
 * matches: [{ h, a, hg, ag, t }] known before `now` only. Newer matches count more (half-life in days).
 * Teams with few matches are pulled towards the league average (shrinkGoals acts like extra average games).
 */
export function fitLeague(matches, now, { halfLifeDays = 200, shrinkGoals = 4, iterations = 200, shotWeight = 0 } = {}) {
  const usable = matches.filter((m) => m.t < now);
  if (!usable.length) return null;
  const xi = Math.log(2) / halfLifeDays;
  const rows = usable.map((m) => ({ ...m, w: Math.exp(-xi * Math.max(0, now - m.t) / DAY) }));
  // Optional: part of each match's "goals" is replaced by shots on target times the league's usual goals per
  // shot on target. Shots are less lucky than goals, so this can make strength estimates steadier.
  let conversion = null;
  if (shotWeight > 0) {
    const withShots = rows.filter((m) => Number.isFinite(m.hst) && Number.isFinite(m.ast));
    const shots = sum(withShots, (m) => m.w * (m.hst + m.ast));
    if (withShots.length >= 50 && shots > 0) conversion = sum(withShots, (m) => m.w * (m.hg + m.ag)) / shots;
  }
  for (const m of rows) {
    const useShots = conversion !== null && Number.isFinite(m.hst) && Number.isFinite(m.ast);
    m.eh = useShots ? (1 - shotWeight) * m.hg + shotWeight * m.hst * conversion : m.hg;
    m.ea = useShots ? (1 - shotWeight) * m.ag + shotWeight * m.ast * conversion : m.ag;
  }
  const names = [...new Set(rows.flatMap((m) => [m.h, m.a]))];
  const att = Object.fromEntries(names.map((n) => [n, 1]));
  const def = Object.fromEntries(names.map((n) => [n, 1]));
  const totalW = sum(rows, (m) => m.w);
  const awayAvg = sum(rows, (m) => m.w * m.ea) / totalW;
  const homeAvg = sum(rows, (m) => m.w * m.eh) / totalW;
  for (const n of names) def[n] = Math.max(awayAvg, 0.2);
  let home = homeAvg / Math.max(awayAvg, 0.2);

  for (let it = 0; it < iterations; it += 1) {
    const num = {};
    const den = {};
    const dnum = {};
    const dden = {};
    for (const n of names) { num[n] = shrinkGoals; den[n] = shrinkGoals; dnum[n] = shrinkGoals * awayAvg; dden[n] = shrinkGoals; }
    let hn = 0;
    let hd = 0;
    for (const m of rows) {
      // Home side: expected goals = home * att[h] * def[a]. Away side: att[a] * def[h].
      num[m.h] += m.w * m.eh; den[m.h] += m.w * home * def[m.a];
      num[m.a] += m.w * m.ea; den[m.a] += m.w * def[m.h];
      dnum[m.a] += m.w * m.eh; dden[m.a] += m.w * home * att[m.h];
      dnum[m.h] += m.w * m.ea; dden[m.h] += m.w * att[m.a];
      hn += m.w * m.eh; hd += m.w * att[m.h] * def[m.a];
    }
    // Half-way steps (geometric mean of old and new) keep the back-and-forth updates from oscillating.
    let change = 0;
    for (const n of names) {
      const a = Math.sqrt(att[n] * Math.max(num[n] / Math.max(den[n], EPS), 0.05));
      const d = Math.sqrt(def[n] * Math.max(dnum[n] / Math.max(dden[n], EPS), 0.05));
      change = Math.max(change, Math.abs(a - att[n]), Math.abs(d - def[n]));
      att[n] = a;
      def[n] = d;
    }
    home = Math.sqrt(home * (hn / Math.max(hd, EPS)));
    const scale = sum(names, (n) => att[n]) / names.length;
    for (const n of names) { att[n] /= scale; def[n] *= scale; }
    if (change < 1e-7) break;
  }

  const lambdaOf = (m) => home * att[m.h] * def[m.a];
  const muOf = (m) => att[m.a] * def[m.h];
  // The low-score correction is chosen by maximum likelihood over a small grid.
  let rho = 0;
  let bestLl = -Infinity;
  for (let r = -0.25; r <= 0.1001; r += 0.025) {
    let ll = 0;
    for (const m of rows) {
      const t = tau(m.hg, m.ag, lambdaOf(m), muOf(m), r);
      if (t <= 0) { ll = -Infinity; break; }
      ll += m.w * Math.log(t);
    }
    if (ll > bestLl) { bestLl = ll; rho = r; }
  }
  const games = {};
  const recent = now - 365 * DAY;
  for (const m of usable) {
    if (m.t >= recent) { games[m.h] = (games[m.h] ?? 0) + 1; games[m.a] = (games[m.a] ?? 0) + 1; }
  }
  return { att, def, home, rho: Number(rho.toFixed(3)), games, matches: usable.length, avgHome: homeAvg, avgAway: awayAvg };
}

/** Expected goals for one fixture, or null if either team is unknown to the fit. */
export function expectedGoals(fit, home, away) {
  if (!fit || !(home in fit.att) || !(away in fit.att)) return null;
  return { lambda: fit.home * fit.att[home] * fit.def[away], mu: fit.att[away] * fit.def[home] };
}

/** Elo ratings, updated match by match in date order. Key = division|team. */
export class Elo {
  constructor({ k = 20, homeAdvantage = 60 } = {}) {
    this.k = k;
    this.homeAdvantage = homeAdvantage;
    this.ratings = new Map();
  }

  get(div, team) { return this.ratings.get(`${div}|${team}`) ?? 1500; }

  /** Expected score (win = 1, draw = 0.5) for the home side. */
  expected(div, home, away) {
    return 1 / (1 + 10 ** (-(this.get(div, home) + this.homeAdvantage - this.get(div, away)) / 400));
  }

  update(m) {
    const e = this.expected(m.div, m.h, m.a);
    const actual = m.hg > m.ag ? 1 : m.hg === m.ag ? 0.5 : 0;
    const diff = Math.abs(m.hg - m.ag);
    const bigWin = diff <= 1 ? 1 : diff === 2 ? 1.5 : (11 + diff) / 8;
    const change = this.k * bigWin * (actual - e);
    this.ratings.set(`${m.div}|${m.h}`, this.get(m.div, m.h) + change);
    this.ratings.set(`${m.div}|${m.a}`, this.get(m.div, m.a) - change);
  }
}

export function buildElo(matches, options) {
  const elo = new Elo(options);
  for (const m of [...matches].sort((a, b) => a.t - b.t)) elo.update(m);
  return elo;
}
