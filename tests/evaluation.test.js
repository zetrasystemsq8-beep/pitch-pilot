import test from 'node:test';
import assert from 'node:assert/strict';
import { brier3, logLoss, forecastMetrics, bettingMetrics, evaluate } from '../src/evaluation.js';
import { runBacktest, VARIANTS } from '../src/backtest.js';
import { newState } from '../src/persistence.js';
import { buildReport } from '../src/reporter.js';
import { parseResults } from '../src/adapters/footballdata.js';
import { syntheticSetup, testConfig, NOW } from './helpers.js';
import { DAY } from '../src/util.js';

test('Brier score and log loss on known cases', () => {
  const certain = { H: 1, D: 0, A: 0 };
  assert.equal(brier3(certain, 'H'), 0);
  assert.equal(brier3(certain, 'A'), 2);
  const flat = { H: 1 / 3, D: 1 / 3, A: 1 / 3 };
  assert.ok(Math.abs(brier3(flat, 'D') - 2 / 3) < 1e-12);
  assert.ok(Math.abs(logLoss(flat, 'H') - Math.log(3)) < 1e-12);
  assert.ok(Number.isFinite(logLoss(certain, 'A')), 'a confident miss is large but finite');
});

test('forecast metrics compare the model with the market on the same matches', () => {
  const rows = [
    { probs: { H: 0.6, D: 0.2, A: 0.2 }, market: { H: 0.5, D: 0.25, A: 0.25 }, hg: 2, ag: 0 },
    { probs: { H: 0.2, D: 0.2, A: 0.6 }, market: { H: 0.3, D: 0.3, A: 0.4 }, hg: 0, ag: 1 },
    { probs: { H: 0.4, D: 0.3, A: 0.3 }, market: null, hg: 1, ag: 1 },
  ];
  const m = forecastMetrics(rows);
  assert.equal(m.model.n, 3);
  assert.equal(m.market.n, 2);
  assert.equal(m.modelOnMarketMatches.n, 2);
  assert.ok(m.modelOnMarketMatches.logLoss < m.market.logLoss);
});

test('betting metrics: empty is null, not zero; voids are not counted as bets', () => {
  const none = bettingMetrics([], 1000);
  assert.equal(none.bets, 0);
  assert.equal(none.yieldPct, null);
  assert.equal(none.lowerBoundYieldPct, null);
  const settled = [
    { status: 'won', stake: 20, odds: 3, profit: 40, clv: 0.05 },
    { status: 'lost', stake: 20, odds: 2, profit: -20, clv: -0.01 },
    { status: 'void', stake: 20, odds: 2, profit: 0 },
  ];
  const m = bettingMetrics(settled, 1000);
  assert.equal(m.bets, 2);
  assert.equal(m.voids, 1);
  assert.equal(m.profit, 20);
  assert.equal(m.turnover, 40);
  assert.equal(m.yieldPct, 50);
  assert.ok(Math.abs(m.averageClvPct - 2) < 1e-9);
});

test('a strategy with too few bets is "too early", never "proven"', () => {
  const config = testConfig();
  const state = newState(config, NOW);
  const e = evaluate(state, config);
  assert.match(e.verdict, /Too early to judge/);
  assert.ok(e.checks.some((c) => !c.ok));
});

const allMatches = (world, divs) => divs.flatMap((d) => ['2324', '2425', '2526'].flatMap((c) => { try { return parseResults(world.seasonCsv(c, d), d); } catch { return []; } }));

test('the backtest runs on past matches and reports each model version', () => {
  const { world, config } = syntheticSetup();
  const result = runBacktest({ matches: allMatches(world, world.divs), config, now: NOW });
  assert.equal(result.ok, true);
  assert.deepEqual(Object.keys(result.variants), Object.keys(VARIANTS));
  assert.ok(result.periodSizes.validation > 50 && result.periodSizes.test > 50);
  for (const v of Object.values(result.variants)) {
    assert.ok(v.test.forecast.model.logLoss > 0.5 && v.test.forecast.model.logLoss < 1.5);
  }
  assert.ok(result.range.from < result.range.warmUpEnds && result.range.warmUpEnds < result.range.validationEnds);
});

test('the backtest cannot see the future: changing later results does not change earlier forecasts', () => {
  const { world, config } = syntheticSetup();
  const matches = allMatches(world, world.divs);
  const base = runBacktest({ matches, config, now: NOW });
  const cut = base.range.validationEnds;
  const tampered = matches.map((m) => (m.t >= cut ? { ...m, hg: m.ag + 3, ag: 0 } : m));
  const again = runBacktest({ matches: tampered, config, now: NOW });
  for (const name of Object.keys(VARIANTS)) {
    assert.deepEqual(again.variants[name].validation.forecast, base.variants[name].validation.forecast);
  }
});

test('the backtest refuses to run on too little data instead of guessing', () => {
  const { config } = syntheticSetup();
  const result = runBacktest({ matches: [], config, now: NOW });
  assert.equal(result.ok, false);
  assert.match(result.reason, /at least 800/);
});

test('the report is honest and readable', () => {
  const { config } = syntheticSetup();
  const state = newState(config, NOW);
  const text = buildReport(state, config);
  assert.match(text, /PRACTICE ONLY/);
  assert.match(text, /Too early to judge/);
  assert.match(text, /Not covered: Champions League/);
  assert.doesNotMatch(text, /undefined|NaN|Infinity|\[object/);
  assert.match(text, /No backtest has been run yet/);
});

test('settings reject unsafe values', async () => {
  const { validateConfig } = await import('../src/config.js');
  const good = testConfig();
  const bad = (f) => { const c = JSON.parse(JSON.stringify(good)); f(c); return () => validateConfig(c); };
  assert.throws(bad((c) => { c.staking.maxStakePct = 50; }), /maxStakePct/);
  assert.throws(bad((c) => { c.initialBankroll = -5; }), /initialBankroll/);
  assert.throws(bad((c) => { c.selection.markets = ['corners']; }), /markets/);
  assert.throws(bad((c) => { c.sources.footballdata.baseUrl = 'http://x'; }), /https/);
  assert.throws(bad((c) => { delete c.selection.requireValidation; }), /requireValidation/);
});

test('no live-betting or credential code exists in the project', async () => {
  const { readdir, readFile } = await import('node:fs/promises');
  const files = [];
  const walk = async (dir) => { for (const e of await readdir(dir, { withFileTypes: true })) { const p = `${dir}/${e.name}`; if (e.isDirectory()) await walk(p); else if (p.endsWith('.js')) files.push(p); } };
  await walk('src');
  for (const f of files) {
    const text = await readFile(f, 'utf8');
    assert.doesNotMatch(text, /process\.env\.[A-Z_]*(KEY|SECRET|TOKEN|PASSWORD)/i, f);
    assert.doesNotMatch(text, /placeBet|apiKey|privateKey|signTransaction/i, f);
  }
  void DAY;
});
