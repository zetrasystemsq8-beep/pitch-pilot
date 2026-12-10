// Turns a fixture into a prediction and a list of candidate selections, each with a decision and a reason.
import { clamp, HOUR, isNum } from './util.js';
import { scoreMatrix, marketProbabilities } from './models/poisson.js';
import { expectedGoals } from './models/strength.js';
import { fairProbabilities, expectedValue } from './odds.js';

export const MARKETS = {
  '1X2': { label: 'Match result', picks: { H: 'home win', D: 'draw', A: 'away win' } },
  'OU2.5': { label: 'Goals over/under 2.5', picks: { O: 'over 2.5 goals', U: 'under 2.5 goals' } },
};

/** Model probabilities for one fixture, or null when a team is unknown to the fit. */
export function predictFixture({ fit, elo, fixture, config }) {
  const xg = expectedGoals(fit, fixture.h, fixture.a);
  if (!xg) return null;
  const matrix = scoreMatrix(xg.lambda, xg.mu, fit.rho, config.model.maxGoals);
  const all = marketProbabilities(matrix);
  let { home, draw, away } = all;
  const w = config.model.eloWeight;
  if (elo && w > 0 && elo.ratings.has(`${fixture.div}|${fixture.h}`) && elo.ratings.has(`${fixture.div}|${fixture.a}`)) {
    const blended = (1 - w) * (home + 0.5 * draw) + w * elo.expected(fixture.div, fixture.h, fixture.a);
    home = clamp(blended - 0.5 * draw, 0.001, 1 - draw - 0.001);
    away = 1 - draw - home;
  }
  return {
    lambda: xg.lambda, mu: xg.mu, rho: fit.rho,
    probs: { H: home, D: draw, A: away, O: all.over[2.5], U: 1 - all.over[2.5] },
    extra: { btts: all.btts, over: all.over, doubleChance: all.doubleChance, drawNoBet: all.drawNoBet, teamTotals: all.teamTotals, mostLikelyScore: all.mostLikelyScore },
  };
}

/** Pull the model towards the market price: markets are hard to beat, so the model must earn trust. */
export const blend = (model, market, trust) => (1 - trust) * model + trust * market;

const plainPct = (p) => `${(p * 100).toFixed(0)}%`;

/** All selections for a fixture that have real odds, each marked ACCEPT or REJECT with the reason. */
export function evaluateFixture({ fixture, pred, fit, elo, config, now }) {
  const s = config.selection;
  const out = [];
  const lead = (fixture.t - now) / HOUR;
  const homeGames = fit.games[fixture.h] ?? 0;
  const awayGames = fit.games[fixture.a] ?? 0;
  const minGames = Math.min(homeGames, awayGames);
  for (const market of s.markets) {
    const def = MARKETS[market];
    const keys = Object.keys(def.picks);
    const prices = Object.fromEntries(keys.map((k) => [k, fixture.odds?.[k] ?? null]));
    const fair = fairProbabilities(prices);
    for (const key of keys) {
      const odds = prices[key];
      const modelProb = pred.probs[key];
      const base = {
        matchId: fixture.id, league: fixture.div, home: fixture.h, away: fixture.a, kickoff: fixture.t,
        market, selection: key, pick: def.picks[key], modelProb, odds,
      };
      if (!fair || !isNum(odds)) { out.push({ ...base, decision: 'REJECT', reason: 'no reliable bookmaker odds yet, so there is nothing to compare the model with', completeness: null }); continue; }
      const marketProb = fair.probs[key];
      const prob = blend(modelProb, marketProb, config.model.marketTrust);
      const ev = expectedValue(prob, odds);
      const checks = [
        homeGames >= s.minTeamGames, awayGames >= s.minTeamGames,
        elo.ratings.has(`${fixture.div}|${fixture.h}`) && elo.ratings.has(`${fixture.div}|${fixture.a}`),
        fit.matches >= config.model.minLeagueMatches, true,
      ];
      const completeness = checks.filter(Boolean).length / checks.length;
      const gap = Math.abs(modelProb - marketProb);
      const reasons = [];
      if (lead < s.minLeadHours) reasons.push(`kick-off is less than ${s.minLeadHours} hour away`);
      if (lead > s.maxLeadHours) reasons.push(`kick-off is more than ${Math.round(s.maxLeadHours / 24)} days away, odds will still move`);
      if (completeness < s.minCompleteness) reasons.push(`not enough match history (${minGames} recent games for the team with the least, ${s.minTeamGames} needed)`);
      if (odds > s.maxOdds) reasons.push(`odds of ${odds.toFixed(2)} are above the ${s.maxOdds} limit (long shots are too unreliable)`);
      if (prob < s.minProb) reasons.push(`chance of ${plainPct(prob)} is below the ${plainPct(s.minProb)} minimum`);
      if (ev < s.minEv) reasons.push(`expected profit ${(ev * 100).toFixed(1)}% is below the ${(s.minEv * 100).toFixed(0)}% needed`);
      if (gap > s.maxDisagreement) reasons.push(`the model and the market disagree by ${(gap * 100).toFixed(0)} points, which usually means the model is missing something`);
      const accept = reasons.length === 0;
      out.push({
        ...base, marketProb, prob, ev, completeness, disagreement: gap, minGames,
        confidence: accept ? (gap <= 0.06 && minGames >= 15 ? 'high' : 'medium') : 'low',
        factors: [
          `expected goals ${pred.lambda.toFixed(2)} for ${fixture.h} against ${pred.mu.toFixed(2)} for ${fixture.a}`,
          `model says ${plainPct(modelProb)}, market says ${plainPct(marketProb)} (margin removed), bot uses ${plainPct(prob)}`,
          `Elo ratings ${Math.round(elo.get(fixture.div, fixture.h))} against ${Math.round(elo.get(fixture.div, fixture.a))}`,
        ],
        uncertainties: [
          'injuries, suspensions and line-ups are not visible to this model',
          ...(gap > 0.06 ? [`model and market differ by ${(gap * 100).toFixed(0)} points`] : []),
          ...(minGames < 15 ? [`only ${minGames} recent games for one of the teams`] : []),
        ],
        decision: accept ? 'ACCEPT' : 'REJECT',
        reason: accept ? `expected profit ${(ev * 100).toFixed(1)}% at odds ${odds.toFixed(2)}` : reasons.join('; '),
      });
    }
  }
  return out;
}
