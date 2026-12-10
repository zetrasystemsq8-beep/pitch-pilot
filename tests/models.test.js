import test from 'node:test';
import assert from 'node:assert/strict';
import { scoreMatrix, marketProbabilities, totalCheck } from '../src/models/poisson.js';
import { fitLeague, expectedGoals, Elo } from '../src/models/strength.js';
import { fairProbabilities, expectedValue, kellyFraction } from '../src/odds.js';
import { parseResults } from '../src/adapters/footballdata.js';
import { syntheticSetup, NOW } from './helpers.js';

test('score chances add up to one and the markets agree with each other', () => {
  const m = scoreMatrix(1.6, 1.1, -0.1, 10);
  assert.ok(Math.abs(totalCheck(m) - 1) < 1e-9);
  const p = marketProbabilities(m);
  assert.ok(Math.abs(p.home + p.draw + p.away - 1) < 1e-9);
  assert.ok(p.over[0.5] > p.over[1.5] && p.over[1.5] > p.over[2.5] && p.over[2.5] > p.over[3.5]);
  assert.ok(Math.abs(p.doubleChance.homeOrDraw - (p.home + p.draw)) < 1e-12);
  assert.ok(Math.abs(p.drawNoBet.home + p.drawNoBet.away - 1) < 1e-12);
  assert.ok(p.home > p.away, 'the side expected to score more is more likely to win');
});

test('equal teams give equal win chances, and the low-score correction moves 0-0', () => {
  const even = marketProbabilities(scoreMatrix(1.3, 1.3, 0, 10));
  assert.ok(Math.abs(even.home - even.away) < 1e-9);
  const plain = scoreMatrix(1.3, 1.3, 0, 10)[0][0];
  const corrected = scoreMatrix(1.3, 1.3, -0.15, 10)[0][0];
  assert.notEqual(plain, corrected);
});

const history = (world, div, now) => ['2324', '2425', '2526'].flatMap((code) => { try { return parseResults(world.seasonCsv(code, div), div); } catch { return []; } })
  .filter((m) => m.t < now).map((m) => ({ h: m.h, a: m.a, hg: m.hg, ag: m.ag, t: m.t }));

test('the fit uses only matches before the cut-off date', () => {
  const { world } = syntheticSetup();
  const all = history(world, 'S0', NOW + 30 * 86400000);
  const cut = NOW - 60 * 86400000;
  const base = fitLeague(all, cut, {});
  const tampered = all.map((m) => (m.t >= cut ? { ...m, hg: 9, ag: 0 } : m));
  const again = fitLeague(tampered, cut, {});
  assert.deepEqual(base.att, again.att);
  assert.equal(base.home, again.home);
});

test('the fit ranks strong and weak teams sensibly and gives believable goal numbers', () => {
  const { world } = syntheticSetup();
  const fit = fitLeague(history(world, 'S0', NOW), NOW, {});
  const names = Object.keys(fit.att);
  const mean = (k) => names.reduce((s, n) => s + fit[k][n], 0) / names.length;
  assert.ok(Math.abs(mean('att') - 1) < 1e-6);
  assert.ok(fit.home > 1 && fit.home < 2);
  assert.ok(fit.rho >= -0.25 && fit.rho <= 0.1);
  const xg = expectedGoals(fit, names[0], names[1]);
  assert.ok(xg.lambda > 0.3 && xg.lambda < 4 && xg.mu > 0.3 && xg.mu < 4);
  assert.equal(expectedGoals(fit, 'Nobody', names[0]), null);
  assert.equal(fitLeague([], NOW, {}), null);
});

test('Elo moves points from the loser to the winner and nothing else', () => {
  const elo = new Elo({ k: 20, homeAdvantage: 60 });
  const before = elo.get('E0', 'A') + elo.get('E0', 'B');
  elo.update({ div: 'E0', h: 'A', a: 'B', hg: 3, ag: 0 });
  assert.ok(elo.get('E0', 'A') > 1500 && elo.get('E0', 'B') < 1500);
  assert.ok(Math.abs(elo.get('E0', 'A') + elo.get('E0', 'B') - before) < 1e-9);
  assert.ok(elo.expected('E0', 'A', 'B') > 0.5);
});

test('odds maths: margin removal, expected value and Kelly', () => {
  const fair = fairProbabilities({ H: 2.0, D: 3.5, A: 4.0 });
  assert.ok(Math.abs(Object.values(fair.probs).reduce((a, b) => a + b, 0) - 1) < 1e-12);
  assert.ok(fair.margin > 0);
  assert.equal(fairProbabilities({ H: 2.0, D: null, A: 4.0 }), null, 'a missing price means no fair chances');
  assert.equal(fairProbabilities({ H: 0.9, D: 3, A: 3 }), null);
  assert.ok(Math.abs(expectedValue(0.5, 2.2) - 0.1) < 1e-12);
  assert.equal(kellyFraction(0.4, 2.0), 0, 'no edge, no stake');
  assert.ok(kellyFraction(0.6, 2.0) > 0);
});
