// Measures results honestly. Anything that cannot be worked out yet is null, never zero.
import { mean, sum, isNum, DAY } from './util.js';

const EPS = 1e-12;
/** Brier score for a three-way result: 0 is perfect, 0.667 is a coin-flip across three outcomes. */
export const brier3 = (p, actual) => ['H', 'D', 'A'].reduce((s, k) => s + (p[k] - (k === actual ? 1 : 0)) ** 2, 0);
export const logLoss = (p, actual) => -Math.log(Math.max(EPS, p[actual]));
export const resultOf = (hg, ag) => (hg > ag ? 'H' : hg === ag ? 'D' : 'A');

/** Quality of probability forecasts for settled matches. rows: [{ probs:{H,D,A}, market?, hg, ag }] */
export function forecastMetrics(rows) {
  const r3 = rows.filter((r) => r.probs && isNum(r.probs.H));
  const withMarket = r3.filter((r) => r.market && isNum(r.market.H));
  const ou = rows.filter((r) => isNum(r.probs?.O));
  const score = (list, pick) => ({
    n: list.length,
    brier: list.length ? mean(list.map((r) => brier3(pick(r), resultOf(r.hg, r.ag)))) : null,
    logLoss: list.length ? mean(list.map((r) => logLoss(pick(r), resultOf(r.hg, r.ag)))) : null,
    accuracy: list.length ? (list.filter((r) => { const p = pick(r); return ['H', 'D', 'A'].reduce((b, k) => (p[k] > p[b] ? k : b), 'H') === resultOf(r.hg, r.ag); }).length / list.length) * 100 : null,
  });
  return {
    model: score(r3, (r) => r.probs),
    modelOnMarketMatches: score(withMarket, (r) => r.probs),
    market: score(withMarket, (r) => r.market),
    overUnder: {
      n: ou.length,
      brier: ou.length ? mean(ou.map((r) => (r.probs.O - (r.hg + r.ag > 2.5 ? 1 : 0)) ** 2)) : null,
    },
    calibration: calibrationBins(r3),
  };
}

/** When the model says 60%, does it happen about 60% of the time? Ten equal bins on the home-win chance. */
export function calibrationBins(rows, bins = 5) {
  const out = Array.from({ length: bins }, (_, i) => ({ from: i / bins, to: (i + 1) / bins, n: 0, said: 0, happened: 0 }));
  for (const r of rows) {
    for (const key of ['H', 'D', 'A']) {
      const p = r.probs[key];
      const bin = out[Math.min(bins - 1, Math.floor(p * bins))];
      bin.n += 1; bin.said += p; bin.happened += key === resultOf(r.hg, r.ag) ? 1 : 0;
    }
  }
  return out.filter((b) => b.n > 0).map((b) => ({ from: b.from, to: b.to, n: b.n, said: (b.said / b.n) * 100, happened: (b.happened / b.n) * 100 }));
}

/** Betting results for settled positions. */
export function bettingMetrics(settled, initial) {
  const counted = settled.filter((p) => p.status === 'won' || p.status === 'lost');
  const wins = counted.filter((p) => p.status === 'won');
  const turnover = sum(counted, (p) => p.stake);
  const profit = sum(counted, (p) => p.profit);
  const returns = counted.map((p) => p.profit / p.stake);
  const m = mean(returns);
  const sd = returns.length >= 2 ? Math.sqrt(sum(returns, (r) => (r - m) ** 2) / (returns.length - 1)) : null;
  const clvs = settled.map((p) => p.clv).filter(isNum);
  return {
    bets: counted.length, wins: wins.length, losses: counted.length - wins.length, voids: settled.length - counted.length,
    turnover, profit,
    roiOnBankrollPct: initial > 0 ? (profit / initial) * 100 : null,
    yieldPct: turnover > 0 ? (profit / turnover) * 100 : null,
    hitRatePct: counted.length ? (wins.length / counted.length) * 100 : null,
    averageOdds: counted.length ? mean(counted.map((p) => p.odds)) : null,
    lowerBoundYieldPct: counted.length >= 2 && sd !== null ? (m - 1.96 * sd / Math.sqrt(counted.length)) * 100 : null,
    averageClvPct: clvs.length ? mean(clvs) * 100 : null, clvSamples: clvs.length,
  };
}

function group(settled, keyFn, initial) {
  const keys = [...new Set(settled.map(keyFn))].sort();
  return Object.fromEntries(keys.map((k) => [k, bettingMetrics(settled.filter((p) => keyFn(p) === k), initial)]));
}

/** Everything the report needs, from stored data only. */
export function evaluate(state, config) {
  const settled = [...state.positions.settled].sort((a, b) => a.settledAt - b.settledAt);
  const initial = state.ledger.initial;
  const betting = bettingMetrics(settled, initial);
  const rows = Object.values(state.predictions.items).filter((p) => p.outcome).map((p) => ({
    probs: p.probs, market: p.market?.H !== undefined ? { H: p.market.H, D: p.market.D, A: p.market.A } : null,
    hg: p.outcome.hg, ag: p.outcome.ag,
  }));
  const forecast = forecastMetrics(rows);
  const weekly = group(settled, (p) => new Date(Math.floor(p.settledAt / (7 * DAY)) * 7 * DAY).toISOString().slice(0, 10), initial);
  const need = config.evaluation.minBets;
  const checks = [
    { name: 'enough settled bets', ok: betting.bets >= need, detail: `${betting.bets} of the ${need} needed` },
    { name: 'the bets made money', ok: betting.profit > 0, detail: 'total profit is above zero' },
    { name: 'still positive in a bad-luck case', ok: isNum(betting.lowerBoundYieldPct) && betting.lowerBoundYieldPct > 0, detail: 'the cautious (95%) estimate of the yield is above zero' },
    { name: 'beats the closing price', ok: isNum(betting.averageClvPct) && betting.averageClvPct > 0 && betting.clvSamples >= 50, detail: 'on average the bot got better odds than the final market price (needs 50 bets with closing odds)' },
    { name: 'forecasts are as good as the market', ok: forecast.market.n >= config.evaluation.minPredictions && forecast.modelOnMarketMatches.logLoss <= forecast.market.logLoss, detail: `the model's log loss is no worse than the bookmakers' over at least ${config.evaluation.minPredictions} matches` },
    { name: 'losses stay small', ok: state.ledger.maxDrawdownPct <= 25, detail: 'the biggest fall from the peak stays under 25%' },
  ];
  const enough = betting.bets >= need;
  const verdict = !enough
    ? `Too early to judge: ${betting.bets} settled ${betting.bets === 1 ? 'bet' : 'bets'} so far, and at least ${need} are needed before the results mean anything.`
    : checks.every((c) => c.ok)
      ? 'Passes the paper-trading checks. That is still not proof of future profit and not a reason to use real money.'
      : `NOT PROVEN: enough bets have settled, but ${checks.filter((c) => !c.ok).length} of ${checks.length} checks failed. Do not use real money.`;
  return {
    betting, forecast, checks, verdict, weekly,
    byLeague: group(settled, (p) => p.league, initial), byMarket: group(settled, (p) => p.market, initial),
    maxDrawdownPct: state.ledger.maxDrawdownPct,
  };
}
