// Walk-forward test on past matches: each prediction uses only matches played before it.
// Three periods in time order: warm-up (training only), validation (choose between model versions),
// test (never used to choose anything). Settings are never changed automatically from these results.
import { fitLeague, buildElo } from './models/strength.js';
import { predictFixture, evaluateFixture } from './selection.js';
import { fairProbabilities } from './odds.js';
import { forecastMetrics } from './evaluation.js';
import { outcomeOf } from './engine.js';
import { DAY, HOUR, isNum, mean, sum } from './util.js';

export const VARIANTS = {
  'goals model only': (c) => ({ ...c, model: { ...c.model, eloWeight: 0, marketTrust: 0 } }),
  'goals model + Elo': (c) => ({ ...c, model: { ...c.model, marketTrust: 0 } }),
  'live setting (goals + Elo + market)': (c) => c,
};

function simulateBets(rows, variantConfig, name) {
  let n = 0;
  let wins = 0;
  const returns = [];
  for (const r of rows) {
    const pred = r.preds[name];
    if (!pred) continue;
    for (const c of evaluateFixture({ fixture: r.fixture, pred, fit: r.fit, elo: r.elo, config: variantConfig, now: r.fixture.t - 24 * HOUR })) {
      if (c.decision !== 'ACCEPT') continue;
      const result = outcomeOf(c.market, c.selection, r.hg, r.ag);
      n += 1;
      if (result === 'won') wins += 1;
      returns.push(result === 'won' ? c.odds - 1 : -1);
    }
  }
  const m = mean(returns);
  const sd = returns.length >= 2 ? Math.sqrt(sum(returns, (x) => (x - m) ** 2) / (returns.length - 1)) : null;
  return {
    bets: n, hitRatePct: n ? (wins / n) * 100 : null,
    yieldPct: n ? m * 100 : null,
    lowerBoundYieldPct: n >= 2 && sd !== null ? (m - 1.96 * sd / Math.sqrt(n)) * 100 : null,
  };
}

export function runBacktest({ matches, config, now = Date.now() }) {
  const sorted = [...matches].filter((m) => isNum(m.hg) && isNum(m.ag)).sort((a, b) => a.t - b.t);
  const bt = config.backtest;
  if (sorted.length < 800) return { ok: false, reason: `only ${sorted.length} past matches are stored; at least 800 are needed for a fair test`, generatedAt: now };
  const t0 = sorted[0].t;
  const t1 = sorted.at(-1).t;
  const warmEnd = t0 + (t1 - t0) * bt.warmupFraction;
  const valEnd = warmEnd + (t1 - t0) * bt.validationFraction;
  const configs = Object.fromEntries(Object.entries(VARIANTS).map(([k, f]) => [k, f(config)]));

  const elo = buildElo(sorted.filter((m) => m.t < warmEnd), { k: config.model.eloK, homeAdvantage: config.model.eloHomeAdvantage });
  const rows = [];
  const step = bt.stepDays * DAY;
  for (let ws = warmEnd; ws <= t1; ws += step) {
    const window = sorted.filter((m) => m.t >= ws && m.t < ws + step);
    const frozenElo = snapshotElo(elo);
    const fits = new Map();
    for (const m of window) {
      if (!fits.has(m.div)) {
        const past = sorted.filter((x) => x.div === m.div && x.t < ws && x.t >= ws - config.model.lookbackDays * DAY).map((x) => ({ h: x.h, a: x.a, hg: x.hg, ag: x.ag, t: x.t, hst: x.stats?.hst, ast: x.stats?.ast }));
        fits.set(m.div, past.length >= config.model.minLeagueMatches ? fitLeague(past, ws, config.model) : null);
      }
      const fit = fits.get(m.div);
      if (!fit) continue;
      const fixture = { id: m.id, div: m.div, t: m.t, h: m.h, a: m.a, odds: m.odds };
      const preds = {};
      for (const [name, c] of Object.entries(configs)) preds[name] = predictFixture({ fit, elo, fixture, config: c });
      if (!Object.values(preds).every(Boolean)) continue;
      const f1 = fairProbabilities({ H: m.odds?.H ?? null, D: m.odds?.D ?? null, A: m.odds?.A ?? null });
      rows.push({ t: m.t, fixture, fit, elo: frozenElo, preds, hg: m.hg, ag: m.ag, market: f1?.probs ?? null });
    }
    for (const m of window) elo.update(m);
  }

  const periods = { validation: rows.filter((r) => r.t < valEnd), test: rows.filter((r) => r.t >= valEnd) };
  const variants = {};
  for (const [name, c] of Object.entries(configs)) {
    variants[name] = {};
    for (const [period, list] of Object.entries(periods)) {
      const forecast = forecastMetrics(list.map((r) => ({ probs: r.preds[name].probs, market: r.market, hg: r.hg, ag: r.ag })));
      variants[name][period] = { forecast: { model: forecast.model, onMarketMatches: forecast.modelOnMarketMatches, market: forecast.market, overUnderBrier: forecast.overUnder.brier }, betting: simulateBets(list, c, name) };
    }
  }
  const live = 'live setting (goals + Elo + market)';
  const bestOnValidation = Object.keys(variants).reduce((best, k) => ((variants[k].validation.forecast.onMarketMatches.logLoss ?? Infinity) < (variants[best].validation.forecast.onMarketMatches.logLoss ?? Infinity) ? k : best), live);
  const liveTest = variants[live].test;
  return {
    ok: true, generatedAt: now, modelVersion: config.model.version,
    matchesStored: sorted.length, predictionsTested: rows.length,
    range: { from: t0, warmUpEnds: warmEnd, validationEnds: valEnd, to: t1 },
    periodSizes: { validation: periods.validation.length, test: periods.test.length },
    variants, bestOnValidation,
    liveMatchesMarketOnTest: isNum(liveTest.forecast.onMarketMatches.logLoss) && isNum(liveTest.forecast.market.logLoss)
      ? liveTest.forecast.onMarketMatches.logLoss <= liveTest.forecast.market.logLoss : null,
    caveats: [
      'Past odds are an average of several bookmakers, not a price anyone was sure to get.',
      'No injury, suspension or line-up information is available, so the model cannot see them.',
      'A good backtest does not prove future profit; only live paper results over many bets can say more.',
    ],
  };
}

/** A frozen copy of the Elo table so later updates do not change an earlier prediction. */
export function snapshotElo(elo) {
  const copy = Object.create(Object.getPrototypeOf(elo));
  Object.assign(copy, elo);
  copy.ratings = new Map(elo.ratings);
  return copy;
}

/**
 * May the bot place pretend bets? Only if the last backtest shows that, on matches it never used for
 * choosing anything, the live setting forecast at least as well as the bookmakers. Otherwise it keeps
 * predicting and scoring itself, but does not bet.
 */
export function validationStatus(backtest, config) {
  if (!config.selection.requireValidation) return { ok: true, reason: 'validation is switched off in the settings' };
  if (!backtest) return { ok: false, reason: 'no backtest has been run yet' };
  if (!backtest.ok) return { ok: false, reason: `the backtest could not run (${backtest.reason})` };
  if (backtest.modelVersion !== config.model.version) return { ok: false, reason: 'the model changed since the last backtest' };
  const live = backtest.variants['live setting (goals + Elo + market)'];
  if (backtest.periodSizes.test < 100) return { ok: false, reason: `only ${backtest.periodSizes.test} unseen test matches, at least 100 are needed` };
  if (backtest.liveMatchesMarketOnTest !== true) return { ok: false, reason: 'on unseen matches the model forecasts worse than the bookmakers' };
  return { ok: true, reason: `on ${backtest.periodSizes.test} unseen matches the model forecasts at least as well as the bookmakers (log loss ${live.test.forecast.onMarketMatches.logLoss.toFixed(3)} against ${live.test.forecast.market.logLoss.toFixed(3)})` };
}
