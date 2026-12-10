import test from 'node:test';
import assert from 'node:assert/strict';
import { runTuning } from '../src/tuning.js';
import { fitLeague } from '../src/models/strength.js';
import { diagnoseFixtures } from '../src/adapters/footballdata.js';
import { parseResults } from '../src/adapters/footballdata.js';
import { buildReport } from '../src/reporter.js';
import { newState } from '../src/persistence.js';
import { syntheticSetup, NOW } from './helpers.js';

const matchesOf = (world) => world.divs.flatMap((d) => ['2324', '2425', '2526'].flatMap((c) => { try { return parseResults(world.seasonCsv(c, d), d); } catch { return []; } }));
const small = (c) => { c.tuning = { stepDays: 14, halfLifeDays: [120, 400], shrinkGoals: [2, 6], shotWeight: [0], eloWeight: [0, 0.2], marketTrust: [0, 0.5] }; };

test('tuning picks settings using the validation period and reports the unseen test period separately', () => {
  const { world, config } = syntheticSetup({ change: small });
  const before = config.model.halfLifeDays;
  const result = runTuning({ matches: matchesOf(world), config, now: NOW });
  assert.equal(result.ok, true);
  assert.equal(result.combinationsTried, 8);
  assert.ok(result.suggested.testMatches > 50);
  assert.ok(result.suggested.testLogLossBookmakers > 0.5 && result.suggested.testLogLossBookmakers < 1.5);
  assert.match(result.note, /Nothing has been applied/);
  assert.equal(config.model.halfLifeDays, before, 'settings are never changed by tuning');
});

test('tuning cannot see the test period when choosing: changing test results does not change the choice', () => {
  const { world, config } = syntheticSetup({ change: small });
  const matches = matchesOf(world);
  const base = runTuning({ matches, config, now: NOW });
  const t = matches.map((m) => m.t).sort((a, b) => a - b);
  const t0 = t[0];
  const t1 = t.at(-1);
  const valEnd = t0 + (t1 - t0) * (config.backtest.warmupFraction + config.backtest.validationFraction);
  const tampered = matches.map((m) => (m.t >= valEnd + 14 * 86400000 ? { ...m, hg: 7, ag: 0 } : m));
  const again = runTuning({ matches: tampered, config, now: NOW });
  assert.deepEqual({ ...again.suggested, testLogLossModelOnly: 0, testLogLossWithMarket: 0, testLogLossBookmakers: 0, testMatches: 0 }, { ...base.suggested, testLogLossModelOnly: 0, testLogLossWithMarket: 0, testLogLossBookmakers: 0, testMatches: 0 });
});

test('tuning refuses to run on too little data', () => {
  const { config } = syntheticSetup();
  assert.equal(runTuning({ matches: [], config, now: NOW }).ok, false);
});

test('the shots feature changes the fit only when shots are present, and never invents them', () => {
  const rows = [];
  for (let i = 0; i < 120; i += 1) {
    const t = NOW - (i + 1) * 86400000;
    rows.push({ h: `T${i % 6}`, a: `T${(i + 1 + (i % 4)) % 6}`, hg: i % 3, ag: (i + 1) % 3, t, hst: 3 + (i % 5), ast: 2 + (i % 4) });
  }
  const plain = fitLeague(rows, NOW, { shotWeight: 0 });
  const shots = fitLeague(rows, NOW, { shotWeight: 0.5 });
  assert.notDeepEqual(plain.att, shots.att);
  const noShots = rows.map(({ hst, ast, ...rest }) => rest);
  assert.deepEqual(fitLeague(noShots, NOW, { shotWeight: 0.5 }).att, fitLeague(noShots, NOW, { shotWeight: 0 }).att);
});

test('the fixture file check explains an empty result', () => {
  const text = ['Div,Date,Time,HomeTeam,AwayTeam,AvgH', 'E0,12/12/2026,15:00,A,B,2.0', 'E0,bad,15:00,C,D,2.1', 'XX,12/12/2026,15:00,E,F,3.0'].join('\n');
  const d = diagnoseFixtures(text, ['E0']);
  assert.equal(d.rows, 3);
  assert.equal(d.inOurLeagues, 2);
  assert.equal(d.badDates, 1);
  assert.equal(d.withOdds, 2);
  assert.match(d.divisionsSeen, /E0:2/);
});

test('the report shows tuning suggestions and the fixture check without inventing numbers', () => {
  const { world, config } = syntheticSetup({ change: small });
  const tuning = runTuning({ matches: matchesOf(world), config, now: NOW });
  const state = newState(config, NOW);
  state.performance.runtime.last = { at: NOW, fixturesSeen: 0, candidates: 0, opened: 0, rejectedReasons: [], top: [], notes: [], skipped: [], errors: [], fixturesFresh: true, diag: { rows: 0, inOurLeagues: 0, withOdds: 0, badDates: 0, divisionsSeen: '', from: null, to: null } };
  const text = buildReport(state, config, { tuning });
  assert.match(text, /Searching for better settings/);
  assert.match(text, /Fixture file check: 0 rows/);
  assert.doesNotMatch(text, /undefined|NaN|Infinity/);
});
