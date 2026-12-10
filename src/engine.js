// One run of PitchPilot: refresh data, settle finished matches, predict, decide, record.
// PAPER TRADING ONLY. Nothing here talks to a bookmaker or holds real money.
import { fitLeague, buildElo } from './models/strength.js';
import { predictFixture, evaluateFixture } from './selection.js';
import { fairProbabilities } from './odds.js';
import { openPosition, settlePosition, stakeFor, exposureProblem, LedgerError } from './ledger.js';
import { seasonCode, previousSeasonCode } from './adapters/footballdata.js';
import { DAY, HOUR } from './util.js';

/** What actually happened, for each market the bot can bet on. */
export function outcomeOf(market, selection, hg, ag) {
  if (market === '1X2') return (selection === 'H' ? hg > ag : selection === 'D' ? hg === ag : hg < ag) ? 'won' : 'lost';
  if (market === 'OU2.5') return (selection === 'O' ? hg + ag > 2.5 : hg + ag < 2.5) ? 'won' : 'lost';
  throw new Error(`unknown market ${market}`);
}

async function refreshResults({ state, sources, config, now, notes, errors }) {
  const cur = seasonCode(now);
  const hours = config.refresh.currentSeasonResultsHours;
  const codes = [cur];
  for (let i = 0; i < config.refresh.historySeasons; i += 1) codes.push(previousSeasonCode(codes.at(-1)));
  for (const league of config.leagues) {
    for (const code of codes) {
      const key = `${league.div}|${code}`;
      const last = state.matches.fetched[key];
      if (last !== undefined && (code !== cur || now - last < hours * HOUR)) continue;
      try {
        for (const m of await sources.fd.season(code, league.div)) state.matches.byId[m.id] = m;
        state.matches.fetched[key] = now;
      } catch (error) {
        if (error.kind === 'not-found') notes.push(`${league.name}: no results file published yet for season ${code}`);
        else errors.push(`results ${league.div} ${code}: ${error.message}`);
        if (['rate-limit', 'deadline', 'budget'].includes(error.kind)) return;
      }
    }
  }
}

async function refreshFixtures({ state, sources, config, now, errors }) {
  // Odds move, so the fixture list is fetched on every run. A bet is only placed on odds fetched in this run.
  try {
    state.fixtures.list = await sources.fd.fixtures(config.leagues.map((l) => l.div));
    state.fixtures.fetchedAt = now;
    return true;
  } catch (error) {
    errors.push(`fixtures: ${error.message}`);
    return false;
  }
}

function settleAll({ state, config, now }) {
  const settled = [];
  for (const position of [...state.positions.open]) {
    const m = state.matches.byId[position.matchId];
    if (m) {
      const result = outcomeOf(position.market, position.selection, m.hg, m.ag);
      const closing = m.closing?.[position.selection] ?? null;
      settled.push(settlePosition(state, position, result, now, {
        finalScore: `${m.hg}-${m.ag}`, closingOdds: closing, clv: closing ? position.odds / closing - 1 : null,
      }));
    } else if (now - position.kickoff > config.settlement.voidAfterDays * DAY) {
      settled.push(settlePosition(state, position, 'void', now, { finalScore: null, voidReason: 'no final result was published, treated as postponed or cancelled' }));
    }
  }
  return settled;
}

function scorePredictions(state) {
  let scored = 0;
  for (const p of Object.values(state.predictions.items)) {
    if (p.outcome) continue;
    const m = state.matches.byId[p.id];
    if (m) { p.outcome = { hg: m.hg, ag: m.ag }; scored += 1; }
  }
  return scored;
}

export async function runCycle({ state, sources, config, now, validation = { ok: true, reason: '' } }) {
  const notes = [];
  const errors = [];
  const rt = state.performance.runtime;
  rt.cycle += 1;
  rt.lastRunAt = now;
  const ctx = { state, sources, config, now, notes, errors };
  await refreshResults(ctx);
  const fixturesFresh = await refreshFixtures(ctx);
  const settled = settleAll(ctx);
  const scored = scorePredictions(state);

  const lookbackFrom = now - config.model.lookbackDays * DAY;
  const known = Object.values(state.matches.byId).filter((m) => m.t < now);
  const elo = buildElo(known, { k: config.model.eloK, homeAdvantage: config.model.eloHomeAdvantage });
  const fits = new Map();
  const names = Object.fromEntries(config.leagues.map((l) => [l.div, l.name]));
  const fitFor = (div) => {
    if (!fits.has(div)) {
      const rows = known.filter((m) => m.div === div && m.t >= lookbackFrom).map((m) => ({ h: m.h, a: m.a, hg: m.hg, ag: m.ag, t: m.t, hst: m.stats?.hst, ast: m.stats?.ast }));
      fits.set(div, rows.length >= config.model.minLeagueMatches ? fitLeague(rows, now, config.model) : null);
    }
    return fits.get(div);
  };

  const candidates = [];
  const skipped = [];
  const horizon = now + config.selection.maxLeadHours * HOUR;
  const upcoming = state.fixtures.list.filter((f) => f.t > now && f.t <= horizon + 3 * DAY);
  for (const fixture of upcoming) {
    const fit = fitFor(fixture.div);
    if (!fit) { skipped.push(`${names[fixture.div] ?? fixture.div}: not enough past results to build a model`); continue; }
    const pred = predictFixture({ fit, elo, fixture, config });
    if (!pred) { skipped.push(`${fixture.h} v ${fixture.a}: a team has no past results in the data`); continue; }
    // The prediction is frozen the first time it is seen, so it cannot be improved with hindsight.
    if (!state.predictions.items[fixture.id]) {
      const fair1 = fairProbabilities({ H: fixture.odds?.H ?? null, D: fixture.odds?.D ?? null, A: fixture.odds?.A ?? null });
      const fair2 = fairProbabilities({ O: fixture.odds?.O ?? null, U: fixture.odds?.U ?? null });
      state.predictions.items[fixture.id] = {
        id: fixture.id, div: fixture.div, h: fixture.h, a: fixture.a, t: fixture.t, madeAt: now, modelVersion: config.model.version,
        probs: pred.probs, lambda: pred.lambda, mu: pred.mu,
        extra: { btts: pred.extra.btts, over15: pred.extra.over[1.5], over35: pred.extra.over[3.5], score: pred.extra.mostLikelyScore },
        market: { ...(fair1?.probs ?? {}), ...(fair2?.probs ?? {}) }, outcome: null,
      };
    }
    candidates.push(...evaluateFixture({ fixture, pred, fit, elo, config, now }));
  }

  const opened = [];
  const refused = [];
  const accepted = candidates.filter((c) => c.decision === 'ACCEPT').sort((a, b) => b.ev - a.ev);
  for (const c of accepted) {
    if (!validation.ok) { c.decision = 'REJECT'; c.reason = `the model is not validated yet: ${validation.reason}`; refused.push(c); continue; }
    if (!fixturesFresh) { c.decision = 'REJECT'; c.reason = 'the odds were not refreshed in this run, so the bot will not bet on old prices'; refused.push(c); continue; }
    const stake = stakeFor(state, c, config);
    if (stake <= 0) { c.decision = 'REJECT'; c.reason = 'the suggested stake is below the minimum'; refused.push(c); continue; }
    const problem = exposureProblem(state, c, stake, config, now);
    if (problem) { c.decision = 'REJECT'; c.reason = problem; refused.push(c); continue; }
    try {
      opened.push(openPosition(state, c, stake, now, config));
    } catch (error) {
      if (!(error instanceof LedgerError)) throw error;
      c.decision = 'REJECT'; c.reason = error.message; refused.push(c);
    }
  }

  const shown = [...candidates].filter((c) => c.ev !== undefined)
    .sort((a, b) => (b.decision === 'ACCEPT') - (a.decision === 'ACCEPT') || b.ev - a.ev).slice(0, 25);
  const diag = sources.fd.lastFixtureDiag ?? null;
  rt.last = {
    diag, at: now, fixturesSeen: upcoming.length, fixturesFresh, candidates: candidates.length,
    accepted: accepted.length, opened: opened.length, settled: settled.length, scored,
    validation, rejectedReasons: countReasons(candidates), top: shown.map(compact), notes: [...new Set(notes)].slice(0, 10),
    skipped: [...new Set(skipped)].slice(0, 10), errors: [...new Set(errors)].slice(0, 10),
  };
  return { opened, settled, candidates, notes, errors, scored, fixturesFresh };
}

const compact = (c) => ({
  matchId: c.matchId, league: c.league, home: c.home, away: c.away, kickoff: c.kickoff, market: c.market, pick: c.pick,
  odds: c.odds, modelProb: c.modelProb, marketProb: c.marketProb, prob: c.prob, ev: c.ev, completeness: c.completeness,
  confidence: c.confidence, decision: c.decision, reason: c.reason, factors: c.factors, uncertainties: c.uncertainties,
});

const REASON_GROUPS = [
  [/no reliable bookmaker odds/, 'no odds published yet'],
  [/expected profit .* is below/, 'expected profit too small'],
  [/disagree/, 'model and bookmakers disagree too much'],
  [/below the .* minimum/, 'chance too small'],
  [/above the .* limit/, 'odds too long'],
  [/at risk today|bankroll in open|on one match|already holds/, 'a risk limit was reached'],
  [/stake is below/, 'stake too small'],
  [/match history/, 'not enough past matches'],
  [/kick-off is less/, 'kick-off too close'],
  [/kick-off is more/, 'kick-off too far away'],
  [/not refreshed/, 'odds were not refreshed'],
  [/not validated/, 'the model is not validated yet'],
];

/** Group rejection reasons so a report can say "most common reasons". Each candidate counts once per reason. */
function countReasons(candidates) {
  const counts = {};
  for (const c of candidates) {
    if (c.decision !== 'REJECT') continue;
    const groups = new Set(REASON_GROUPS.filter(([pattern]) => pattern.test(String(c.reason))).map(([, name]) => name));
    for (const g of groups.size ? groups : ['other reasons']) counts[g] = (counts[g] ?? 0) + 1;
  }
  return Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 5);
}
