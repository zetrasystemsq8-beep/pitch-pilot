import { evaluate } from './evaluation.js';
import { equity } from './ledger.js';
import { glossaryLines } from './glossary.js';
import { naira, pctText, signedPct, cleanText, isNum, dayKey, sum } from './util.js';

const when = (ms) => new Date(ms).toISOString().slice(0, 16).replace('T', ' ');
const num2 = (v, dp = 3) => (isNum(v) ? v.toFixed(dp) : 'not enough data yet');
const teams = (p) => `${cleanText(p.home, 30)} v ${cleanText(p.away, 30)}`;
const leagueName = (config, div) => config.leagues.find((l) => l.div === div)?.name ?? div;

function backtestLines(bt) {
  if (!bt) return ['No backtest has been run yet. It runs when asked ("backtest") and needs the past seasons the bot downloads on its first run.'];
  if (!bt.ok) return [`The last backtest could not run: ${bt.reason}.`];
  const live = bt.variants['live setting (goals + Elo + market)'];
  const lines = [
    `Tested ${bt.predictionsTested} past matches in time order (${bt.periodSizes.validation} for validation, ${bt.periodSizes.test} unseen test). Model version ${bt.modelVersion}, run ${when(bt.generatedAt)}.`,
    '',
    '| Model version | Test: forecast score (log loss) | Bookmakers on the same matches | Test: simulated bets | Test: yield |',
    '|---|---|---|---|---|',
  ];
  for (const [name, v] of Object.entries(bt.variants)) {
    const t = v.test;
    lines.push(`| ${name} | ${num2(t.forecast.onMarketMatches.logLoss)} | ${num2(t.forecast.market.logLoss)} | ${t.betting.bets} | ${isNum(t.betting.yieldPct) ? signedPct(t.betting.yieldPct) : 'n/a'} |`);
  }
  lines.push('', `Best on the validation period: ${bt.bestOnValidation}.`);
  if (bt.liveMatchesMarketOnTest === true) lines.push('On the unseen test matches the live setting forecast at least as well as the bookmakers.');
  else if (bt.liveMatchesMarketOnTest === false) lines.push('On the unseen test matches the live setting forecast WORSE than the bookmakers. Its bets should not be trusted until that changes.');
  const lb = live.test.betting.lowerBoundYieldPct;
  if (live.test.betting.bets < 100) lines.push(`Only ${live.test.betting.bets} simulated test bets: too few to say anything about profit.`);
  else if (isNum(lb) && lb <= 0) lines.push('Even if the simulated test bets made money, the cautious (95%) estimate is not above zero, so it could be luck.');
  lines.push('', ...bt.caveats.map((c) => `- ${c}`));
  return lines;
}

function tuningLines(t) {
  if (!t) return ['No tuning has been run. Start the workflow with the command "tune" to search for better settings (it takes a few minutes).'];
  if (!t.ok) return [`The last tuning could not run: ${t.reason}.`];
  const s = t.suggested;
  const lines = [
    `Tried ${t.combinationsTried} combinations on the validation period, then checked the winner once on ${s.testMatches} unseen test matches (${when(t.generatedAt)}).`,
    `- Suggested: memory half-life ${s.halfLifeDays} days, shrink ${s.shrinkGoals}, shots weight ${s.shotWeight}, Elo weight ${s.eloWeight}, market trust ${Math.round(s.marketTrust * 100)}%.`,
    `- Unseen test forecast score (log loss, lower is better): model alone ${num2(s.testLogLossModelOnly)}, model plus market ${num2(s.testLogLossWithMarket)}, bookmakers ${num2(s.testLogLossBookmakers)}.`,
  ];
  if (t.currentSetting) lines.push(`- Current setting on the same test matches: ${num2(t.currentSetting.testLogLoss)}.`);
  lines.push(t.beatsBookmakersOnTest ? '- On the unseen matches the suggestion forecast better than the bookmakers. That is a good sign but still not proof, and it has NOT been applied.' : '- On the unseen matches the suggestion did not beat the bookmakers, so the bot should stay out of betting.');
  return lines;
}

export function buildReport(state, config, { backtest = null, tuning = null } = {}) {
  const sym = config.currencySymbol;
  const money = (v) => naira(v, sym);
  const ev = evaluate(state, config);
  const l = state.ledger;
  const e = equity(state);
  const rt = state.performance.runtime;
  const last = rt.last ?? null;
  const b = ev.betting;
  const open = state.positions.open;
  const recent = [...state.positions.settled].sort((x, y) => y.settledAt - x.settledAt).slice(0, 10);
  const netPct = ((e - l.initial) / l.initial) * 100;
  const lines = [
    '# PitchPilot report',
    '',
    `**PRACTICE ONLY (PAPER TRADING ONLY).** No bookmaker account and no real money is used. Pretend bets use bookmaker average odds that a real bettor might not get. Last run: ${rt.lastRunAt ? `${when(rt.lastRunAt)} UTC` : 'never'}. The bot has run ${rt.cycle} times.`,
    '',
    '## In plain words',
    `- Your pretend bankroll is ${money(e)}. You started with ${money(l.initial)}, so that is ${signedPct(netPct)}.`,
    `- ${open.length} ${open.length === 1 ? 'bet is' : 'bets are'} open (waiting for the match). ${b.bets} ${b.bets === 1 ? 'bet has' : 'bets have'} finished: ${b.wins} won, ${b.losses} lost${b.voids ? `, ${b.voids} void` : ''}.`,
  ];
  if (last) {
    lines.push(`- This run looked at ${last.fixturesSeen} coming matches and priced ${last.candidates} possible bets. ${last.opened ? `It placed ${last.opened} new pretend ${last.opened === 1 ? 'bet' : 'bets'}.` : '**NO QUALIFIED OPPORTUNITY** this run: nothing passed every check, so nothing was bet. That is normal and correct.'}`);
    if (last.rejectedReasons.length) lines.push(`- The most common reasons for saying no: ${last.rejectedReasons.map(([r, n]) => `${r} (${n})`).join('; ')}.`);
    if (last.validation && !last.validation.ok) lines.push(`- **The bot is not betting yet:** the model is not validated (${last.validation.reason}). It keeps predicting and scoring itself so the evidence builds up. Settings are never loosened automatically.`);
    else if (last.validation?.reason && !state.performance.runtime.cycle) lines.push(`- Model validated: ${last.validation.reason}.`);
    if (!last.fixturesFresh) lines.push('- The fixture list could not be refreshed this run, so the bot placed no bets on old odds.');
  } else lines.push('- The bot has not completed a run yet.');
  lines.push(`- ${ev.verdict}`, '', '## Your pretend bankroll');
  lines.push(
    `- Started with: ${money(l.initial)}`,
    `- Total now: ${money(e)} (${signedPct(netPct)})`,
    `- Cash available: ${money(l.cash)}. Staked on open bets: ${money(sum(open, (p) => p.stake))}.`,
    `- Biggest fall from the highest bankroll: ${ev.maxDrawdownPct.toFixed(1)}%`,
    `- Books check: start ${money(l.initial)} plus every ledger line (${l.transactions.length}) equals cash ${money(l.cash)}. It balances.`,
  );

  lines.push('', '## Open bets');
  if (!open.length) lines.push('None.');
  for (const p of [...open].sort((x, y) => x.kickoff - y.kickoff)) {
    lines.push(`- ${teams(p)} (${leagueName(config, p.league)}, ${when(p.kickoff)} UTC): ${p.pick}. Staked ${money(p.stake)} at odds ${p.odds.toFixed(2)}. Bot's chance ${pctText(p.prob * 100, 0)}, expected profit ${signedPct(p.ev * 100)}, confidence ${p.confidence}.`);
  }

  lines.push('', '## Finished bets (newest first)');
  if (!recent.length) lines.push('None yet.');
  for (const p of recent) {
    const word = p.status === 'won' ? 'WON' : p.status === 'lost' ? 'LOST' : 'VOID (stake returned)';
    lines.push(`- ${word}: ${teams(p)}: ${p.pick} at ${p.odds.toFixed(2)}, staked ${money(p.stake)}, ${p.status === 'void' ? 'no result' : `result ${p.finalScore}`}, profit ${money(p.profit)}${isNum(p.clv) ? `, price versus closing odds ${signedPct(p.clv * 100)}` : ''}.`);
  }

  lines.push('', '## Best candidates this run');
  const top = (last?.top ?? []).slice(0, 5);
  if (!top.length) lines.push('No matches with usable odds were found.');
  for (const c of top) {
    lines.push(`- **${c.decision}** ${teams(c)} (${leagueName(config, c.league)}, ${when(c.kickoff)} UTC): ${c.pick} at ${c.odds?.toFixed?.(2)}. ${c.reason}.`);
    lines.push(`  - Why: ${c.factors.join('; ')}.`);
    lines.push(`  - Uncertain: ${c.uncertainties.join('; ')}.`);
  }

  lines.push('', '## Scorecard: is the strategy any good?', `**${ev.verdict}**`);
  lines.push(
    `- Profit or loss on finished bets: ${money(b.profit)} on ${money(b.turnover)} staked`,
    `- Yield (profit per amount staked): ${isNum(b.yieldPct) ? signedPct(b.yieldPct) : 'not enough data yet'}. ROI on the starting bankroll: ${isNum(b.roiOnBankrollPct) ? signedPct(b.roiOnBankrollPct) : 'n/a'}`,
    `- Hit rate: ${isNum(b.hitRatePct) ? pctText(b.hitRatePct, 0) : 'n/a'}. Average odds: ${isNum(b.averageOdds) ? b.averageOdds.toFixed(2) : 'n/a'}`,
    `- Cautious estimate of the yield (95% sure it is at least this): ${isNum(b.lowerBoundYieldPct) ? signedPct(b.lowerBoundYieldPct) : 'not enough data yet'}`,
    `- Price versus the closing odds (positive is good): ${isNum(b.averageClvPct) ? `${signedPct(b.averageClvPct)} over ${b.clvSamples} bets` : 'not enough data yet'}`,
  );
  const f = ev.forecast;
  lines.push(
    `- Forecast quality on ${f.model.n} finished matches: Brier ${num2(f.model.brier)}, log loss ${num2(f.model.logLoss)}, picked the right result ${isNum(f.model.accuracy) ? pctText(f.model.accuracy, 0) : 'n/a'} of the time.`,
    `- Against the bookmakers on the ${f.market.n} matches that had odds: model log loss ${num2(f.modelOnMarketMatches.logLoss)}, bookmakers ${num2(f.market.logLoss)} (lower wins).`,
    '- Checks that must all pass before the strategy counts as proven:',
    ...ev.checks.map((c) => `  - ${c.ok ? 'passed' : 'not yet'}: ${c.name} (${c.detail})`),
  );
  const leagues = Object.entries(ev.byLeague);
  if (leagues.length) {
    lines.push('- By league:', ...leagues.map(([k, v]) => `  - ${leagueName(config, k)}: ${v.bets} bets, profit ${money(v.profit)}`));
    lines.push('- By market:', ...Object.entries(ev.byMarket).map(([k, v]) => `  - ${k === '1X2' ? 'Match result' : 'Over/under 2.5 goals'}: ${v.bets} bets, profit ${money(v.profit)}`));
  }

  lines.push('', '## Model health (backtest on past matches)', ...backtestLines(backtest));

  lines.push('', '## Searching for better settings (suggestions only)', ...tuningLines(tuning));

  lines.push('', '## Data health');
  const names = config.leagues.map((x) => x.name).join(', ');
  lines.push(
    `- Covered: ${names}. Source: football-data.co.uk (free results and odds files).`,
    '- Not covered: Champions League, Europa League, Conference League, African competitions, corners and cards markets, injuries, suspensions, line-ups and expected goals. This free source does not provide them, so the bot does not pretend to know them.',
    `- Results stored: ${Object.keys(state.matches.byId).length} matches. Fixture list refreshed: ${state.fixtures.fetchedAt ? `${when(state.fixtures.fetchedAt)} UTC` : 'never'}.`,
  );
  const d = last?.diag;
  if (d) lines.push(`- Fixture file check: ${d.rows} rows, ${d.inOurLeagues} in our leagues, ${d.withOdds} with odds${d.badDates ? `, ${d.badDates} with unreadable dates` : ''}${d.from ? `, dates ${when(d.from).slice(0, 10)} to ${when(d.to).slice(0, 10)}` : ''}. Leagues in the file: ${d.divisionsSeen || 'none'}.`);
  for (const x of last?.notes ?? []) lines.push(`- Note: ${x}`);
  for (const x of last?.skipped ?? []) lines.push(`- Skipped: ${x}`);
  if (last?.errors?.length) lines.push('', '## Warnings (problems the bot ran into)', ...last.errors.map((x) => `- ${x}`));

  lines.push('', '## Words explained', ...glossaryLines(config), '');
  return lines.join('\n');
}

export function shortSummary(state, config) {
  const e = equity(state);
  const b = evaluate(state, config).betting;
  return `PitchPilot (paper): bankroll ${naira(e, config.currencySymbol)} (${signedPct(((e - state.ledger.initial) / state.ledger.initial) * 100)}), ${state.positions.open.length} open, ${b.bets} finished (${b.wins} won).`;
}

export const reportDay = (ms) => dayKey(ms);
