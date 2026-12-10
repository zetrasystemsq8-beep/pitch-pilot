// Looks for better model settings WITHOUT touching the newest matches.
//   1. Each combination of settings is scored on the validation period only.
//   2. The best one is then scored once on the untouched test period, next to the bookmakers.
// Nothing is applied automatically. The result is a suggestion for a person to approve.
import { fitLeague, buildElo } from './models/strength.js';
import { predictFixture } from './selection.js';
import { fairProbabilities } from './odds.js';
import { logLoss, resultOf } from './evaluation.js';
import { DAY, mean, isNum } from './util.js';
import { snapshotElo } from './backtest.js';

const ll = (probs, hg, ag) => logLoss(probs, resultOf(hg, ag));
const mix = (model, market, t) => ({ H: (1 - t) * model.H + t * market.H, D: (1 - t) * model.D + t * market.D, A: (1 - t) * model.A + t * market.A });

export function runTuning({ matches, config, now = Date.now() }) {
  const sorted = [...matches].filter((m) => isNum(m.hg) && isNum(m.ag)).sort((a, b) => a.t - b.t);
  const bt = config.backtest;
  const g = config.tuning;
  if (sorted.length < 800) return { ok: false, reason: `only ${sorted.length} past matches are stored; at least 800 are needed`, generatedAt: now };
  const t0 = sorted[0].t;
  const t1 = sorted.at(-1).t;
  const warmEnd = t0 + (t1 - t0) * bt.warmupFraction;
  const valEnd = warmEnd + (t1 - t0) * bt.validationFraction;
  const elo = buildElo(sorted.filter((m) => m.t < warmEnd), { k: config.model.eloK, homeAdvantage: config.model.eloHomeAdvantage });
  const lookback = config.model.lookbackDays * DAY;

  // The time windows are the same for every combination, so they are prepared once.
  const windows = [];
  for (let ws = warmEnd; ws <= t1; ws += g.stepDays * DAY) {
    const window = sorted.filter((m) => m.t >= ws && m.t < ws + g.stepDays * DAY);
    const frozen = snapshotElo(elo);
    const past = new Map();
    for (const m of window) {
      if (!past.has(m.div)) past.set(m.div, sorted.filter((x) => x.div === m.div && x.t < ws && x.t >= ws - lookback).map((x) => ({ h: x.h, a: x.a, hg: x.hg, ag: x.ag, t: x.t, hst: x.stats?.hst, ast: x.stats?.ast })));
    }
    windows.push({ ws, window, frozen, past });
    for (const m of window) elo.update(m);
  }

  const results = [];
  for (const halfLifeDays of g.halfLifeDays) for (const shrinkGoals of g.shrinkGoals) for (const shotWeight of g.shotWeight) {
    const rowsByElo = Object.fromEntries(g.eloWeight.map((w) => [w, []]));
    for (const w of windows) {
      const fits = new Map();
      for (const m of w.window) {
        const market = fairProbabilities({ H: m.odds?.H ?? null, D: m.odds?.D ?? null, A: m.odds?.A ?? null });
        if (!market) continue; // only matches with real odds can be compared with the bookmakers
        if (!fits.has(m.div)) {
          const past = w.past.get(m.div);
          fits.set(m.div, past.length >= config.model.minLeagueMatches ? fitLeague(past, w.ws, { halfLifeDays, shrinkGoals, shotWeight }) : null);
        }
        const fit = fits.get(m.div);
        if (!fit) continue;
        const fixture = { id: m.id, div: m.div, t: m.t, h: m.h, a: m.a, odds: m.odds };
        for (const eloWeight of g.eloWeight) {
          const pred = predictFixture({ fit, elo: w.frozen, fixture, config: { ...config, model: { ...config.model, eloWeight } } });
          if (pred) rowsByElo[eloWeight].push({ t: m.t, p: { H: pred.probs.H, D: pred.probs.D, A: pred.probs.A }, market: market.probs, hg: m.hg, ag: m.ag });
        }
      }
    }
    for (const eloWeight of g.eloWeight) {
      const rows = rowsByElo[eloWeight];
      const val = rows.filter((r) => r.t < valEnd);
      const test = rows.filter((r) => r.t >= valEnd);
      if (val.length < 100 || test.length < 100) continue;
      results.push({ halfLifeDays, shrinkGoals, shotWeight, eloWeight, rows, val, test });
    }
  }
  if (!results.length) return { ok: false, reason: 'no combination had enough matches with odds to compare', generatedAt: now };

  const modelLoss = (r, set) => mean(r[set].map((x) => ll(x.p, x.hg, x.ag)));
  const marketLoss = (list) => mean(list.map((x) => ll(x.market, x.hg, x.ag)));
  results.forEach((r) => { r.valLoss = modelLoss(r, 'val'); });
  results.sort((a, b) => a.valLoss - b.valLoss);
  const best = results[0];
  // Then choose how much to lean on the bookmakers, again using the validation period only.
  const trusts = g.marketTrust.map((t) => ({ t, valLoss: mean(best.val.map((x) => ll(mix(x.p, x.market, t), x.hg, x.ag))) })).sort((a, b) => a.valLoss - b.valLoss);
  const trust = trusts[0].t;
  const testModel = modelLoss(best, 'test');
  const testBlend = mean(best.test.map((x) => ll(mix(x.p, x.market, trust), x.hg, x.ag)));
  const testMarket = marketLoss(best.test);
  const current = results.find((r) => r.halfLifeDays === config.model.halfLifeDays && r.shrinkGoals === config.model.shrinkGoals && r.shotWeight === config.model.shotWeight && r.eloWeight === config.model.eloWeight);
  const slim = (r) => ({ halfLifeDays: r.halfLifeDays, shrinkGoals: r.shrinkGoals, shotWeight: r.shotWeight, eloWeight: r.eloWeight, validationLogLoss: r.valLoss });
  return {
    ok: true, generatedAt: now, modelVersion: config.model.version, combinationsTried: results.length,
    suggested: { ...slim(best), marketTrust: trust, testLogLossModelOnly: testModel, testLogLossWithMarket: testBlend, testLogLossBookmakers: testMarket, testMatches: best.test.length },
    currentSetting: current ? { ...slim(current), testLogLoss: modelLoss(current, 'test') } : null,
    top: results.slice(0, 5).map(slim),
    beatsBookmakersOnTest: testBlend < testMarket,
    note: 'Chosen on the validation period only. The test numbers are from matches that were not used to choose anything. Nothing has been applied.',
  };
}
