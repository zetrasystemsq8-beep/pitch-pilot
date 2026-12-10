import test from 'node:test';
import assert from 'node:assert/strict';
import { newState } from '../src/persistence.js';
import { openPosition, settlePosition, stakeFor, exposureProblem, checkInvariant, equity, LedgerError } from '../src/ledger.js';
import { testConfig, NOW } from './helpers.js';

const config = testConfig();
const cand = (over = {}) => ({ matchId: 'E0|2025-12-06|a|b', league: 'E0', home: 'A', away: 'B', kickoff: NOW + 86400000, market: '1X2', selection: 'H', pick: 'home win', odds: 3, prob: 0.4, modelProb: 0.42, marketProb: 0.36, ev: 0.2, confidence: 'medium', completeness: 1, ...over });

test('a new ledger starts at the configured bankroll and balances', () => {
  const state = newState(config, NOW);
  assert.equal(state.ledger.cash, 1000);
  assert.equal(equity(state), 1000);
  assert.ok(checkInvariant(state));
});

test('stakes are a fraction of Kelly, capped, rounded down and never below the minimum', () => {
  const state = newState(config, NOW);
  assert.equal(stakeFor(state, cand({ prob: 0.3, odds: 3 }), config), 0, 'no edge, no stake');
  const small = stakeFor(state, cand({ prob: 0.36, odds: 3 }), config);
  assert.ok(small === 0 || small >= config.staking.minStake);
  const big = stakeFor(state, cand({ prob: 0.9, odds: 3 }), config);
  assert.equal(big, 20, 'capped at 2% of 1000');
  assert.equal(stakeFor(state, cand({ prob: 0.5, odds: 1 }), config), 0);
});

test('a won bet pays stake times odds, a lost bet pays nothing, a void bet returns the stake', () => {
  const state = newState(config, NOW);
  const a = openPosition(state, cand({ matchId: 'm1' }), 20, NOW, config);
  assert.equal(state.ledger.cash, 980);
  settlePosition(state, a, 'won', NOW + 1, {});
  assert.equal(state.ledger.cash, 1040);
  const b = openPosition(state, cand({ matchId: 'm2' }), 20, NOW + 2, config);
  settlePosition(state, b, 'lost', NOW + 3, {});
  assert.equal(state.ledger.cash, 1020);
  const c = openPosition(state, cand({ matchId: 'm3' }), 20, NOW + 4, config);
  const voided = settlePosition(state, c, 'void', NOW + 5, {});
  assert.equal(state.ledger.cash, 1020);
  assert.equal(voided.profit, 0);
  assert.ok(checkInvariant(state));
  assert.equal(state.positions.open.length, 0);
  assert.equal(state.positions.settled.length, 3);
});

test('cash can never go negative and exposure limits are enforced', () => {
  const state = newState(config, NOW);
  assert.throws(() => openPosition(state, cand(), 5000, NOW, config), LedgerError);
  assert.match(exposureProblem(state, cand(), 41, config, NOW), /one match/);
  openPosition(state, cand({ matchId: 'm1' }), 40, NOW, config);
  assert.match(exposureProblem(state, cand({ matchId: 'm1' }), 10, config, NOW), /already holds/);
  openPosition(state, cand({ matchId: 'm2' }), 40, NOW, config);
  openPosition(state, cand({ matchId: 'm3' }), 20, NOW, config);
  assert.match(exposureProblem(state, cand({ matchId: 'm4' }), 10, config, NOW), /today/);
  assert.equal(exposureProblem(state, cand({ matchId: 'm4' }), 10, config, NOW + 2 * 86400000), null, 'a new day has a fresh daily allowance');
  assert.throws(() => openPosition(state, cand({ matchId: 'm5' }), 0, NOW, config), LedgerError);
});

test('the same match and market cannot be bet twice, but another market on it can', () => {
  const state = newState(config, NOW);
  openPosition(state, cand({ market: '1X2' }), 20, NOW, config);
  assert.throws(() => openPosition(state, cand({ market: '1X2', selection: 'D' }), 20, NOW, config), /already holds/);
  openPosition(state, cand({ market: 'OU2.5', selection: 'O' }), 20, NOW, config);
  assert.equal(state.positions.open.length, 2);
});

test('tampering with the ledger is detected, and settled lines are never rewritten by settling', () => {
  const state = newState(config, NOW);
  const p = openPosition(state, cand(), 20, NOW, config);
  const before = JSON.stringify(state.ledger.transactions);
  settlePosition(state, p, 'lost', NOW + 1, {});
  assert.ok(JSON.stringify(state.ledger.transactions).startsWith(before.slice(0, -1)), 'earlier lines are untouched');
  state.ledger.cash += 100;
  assert.throws(() => checkInvariant(state), /do not balance/);
});
