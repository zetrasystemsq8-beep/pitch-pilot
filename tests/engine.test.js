import test from 'node:test';
import assert from 'node:assert/strict';
import { runCycle } from '../src/engine.js';
import { newState, saveState, loadState } from '../src/persistence.js';
import { checkInvariant, equity } from '../src/ledger.js';
import { syntheticSetup, tempDir, NOW } from './helpers.js';
import { validationStatus } from '../src/backtest.js';
import { DAY } from '../src/util.js';

async function weeks(count, over) {
  const setup = syntheticSetup(over);
  const state = newState(setup.config, NOW);
  const results = [];
  for (let i = 0; i < count; i += 1) {
    const t = NOW + i * 7 * DAY;
    const { world, config, sources } = syntheticSetup({ now: t, change: over?.change });
    void world; void config;
    results.push(await runCycle({ state, sources, config: setup.config, now: t }));
  }
  return { state, config: setup.config, results };
}

test('every bet the engine places obeys the rules, and the books always balance', async () => {
  const { state, config } = await weeks(4);
  assert.ok(state.positions.open.length + state.positions.settled.length > 0, 'the synthetic world should produce some bets');
  const s = config.selection;
  for (const p of [...state.positions.open, ...state.positions.settled]) {
    assert.ok(p.ev >= s.minEv - 1e-9, 'expected profit above the minimum');
    assert.ok(p.odds <= s.maxOdds && p.prob >= s.minProb);
    assert.ok(p.stake >= config.staking.minStake && p.stake <= 0.02 * 1000 * 1.5);
    assert.ok(p.kickoff - p.openedAt >= s.minLeadHours * 3600000 - 1, 'never bets when kick-off is too close');
  }
  const ids = [...state.positions.open, ...state.positions.settled].map((p) => `${p.matchId}|${p.market}`);
  assert.equal(new Set(ids).size, ids.length, 'no duplicate positions');
  assert.ok(checkInvariant(state));
  assert.ok(state.ledger.cash >= 0);
});

test('settled bets match the real final scores', async () => {
  const { state } = await weeks(4);
  for (const p of state.positions.settled.filter((x) => x.status !== 'void')) {
    const [hg, ag] = p.finalScore.split('-').map(Number);
    const win = p.market === '1X2' ? (p.selection === 'H' ? hg > ag : p.selection === 'D' ? hg === ag : hg < ag) : (p.selection === 'O' ? hg + ag > 2 : hg + ag < 3);
    assert.equal(p.status === 'won', win);
    assert.equal(p.payout, p.status === 'won' ? Number((p.stake * p.odds).toFixed(2)) : 0);
  }
});

test('a prediction is frozen the first time it is seen', async () => {
  const setup = syntheticSetup();
  const state = newState(setup.config, NOW);
  await runCycle({ state, sources: setup.sources, config: setup.config, now: NOW });
  const first = JSON.stringify(Object.values(state.predictions.items).map((p) => [p.id, p.probs, p.madeAt]));
  assert.ok(Object.keys(state.predictions.items).length > 0);
  await runCycle({ state, sources: setup.sources, config: setup.config, now: NOW + 3600000 });
  const second = Object.values(state.predictions.items).filter((p) => p.madeAt === NOW).map((p) => [p.id, p.probs, p.madeAt]);
  assert.ok(first.startsWith(JSON.stringify(second).slice(0, -1)) || JSON.stringify(second) === first);
});

test('no bets are placed on old odds when the fixture list cannot be fetched', async () => {
  const setup = syntheticSetup();
  const state = newState(setup.config, NOW);
  const broken = { fd: { season: setup.sources.fd.season, fixtures: async () => { throw new Error('offline'); } } };
  const result = await runCycle({ state, sources: broken, config: setup.config, now: NOW });
  assert.equal(result.opened.length, 0);
  assert.match(result.errors.join(), /fixtures: offline/);
  assert.equal(state.ledger.cash, 1000);
});

test('missing odds mean REJECT, never a guess', async () => {
  const setup = syntheticSetup();
  const state = newState(setup.config, NOW);
  const noOdds = { fd: { season: setup.sources.fd.season, fixtures: async (d) => (await setup.sources.fd.fixtures(d)).map((f) => ({ ...f, odds: null })) } };
  const result = await runCycle({ state, sources: noOdds, config: setup.config, now: NOW });
  assert.equal(result.opened.length, 0);
  assert.ok(result.candidates.length > 0 && result.candidates.every((c) => c.decision === 'REJECT' && /no reliable bookmaker odds/.test(c.reason)));
});

test('a team with too little history is not bet on', async () => {
  const setup = syntheticSetup({ change: (c) => { c.selection.minTeamGames = 500; } });
  const state = newState(setup.config, NOW);
  const result = await runCycle({ state, sources: setup.sources, config: setup.config, now: NOW });
  assert.equal(result.opened.length, 0);
  assert.ok(result.candidates.some((c) => /match history/.test(c.reason)));
});

test('the bot does not bet while the model is not validated, but keeps predicting', async () => {
  const setup = syntheticSetup();
  const state = newState(setup.config, NOW);
  const result = await runCycle({ state, sources: setup.sources, config: setup.config, now: NOW, validation: { ok: false, reason: 'test reason' } });
  assert.equal(result.opened.length, 0);
  assert.ok(Object.keys(state.predictions.items).length > 0);
  assert.match(state.performance.runtime.last.rejectedReasons.map((r) => r[0]).join(), /not validated/);
  const strict = { ...setup.config, selection: { ...setup.config.selection, requireValidation: true } };
  assert.equal(validationStatus(null, strict).ok, false);
  assert.equal(validationStatus({ ok: false, reason: 'x' }, strict).ok, false);
  assert.equal(validationStatus(null, setup.config).ok, true, 'switched off in the settings');
});

test('a match with no result after the waiting period is voided and the stake returned', async () => {
  const setup = syntheticSetup();
  const state = newState(setup.config, NOW);
  const r = await runCycle({ state, sources: setup.sources, config: setup.config, now: NOW });
  assert.ok(r.opened.length > 0);
  const stakes = state.positions.open.reduce((s, p) => s + p.stake, 0);
  const cashBefore = state.ledger.cash;
  const empty = { fd: { season: async () => [], fixtures: async () => [] } };
  const later = await runCycle({ state, sources: empty, config: setup.config, now: NOW + 12 * DAY });
  assert.equal(later.settled.length, r.opened.length);
  assert.ok(later.settled.every((p) => p.status === 'void'));
  assert.equal(state.ledger.cash, cashBefore + stakes);
  assert.equal(equity(state), 1000);
});

test('state survives a restart: saved, loaded and run again gives the same books', async () => {
  const { state, config } = await weeks(3);
  const dir = await tempDir();
  await saveState(dir, state);
  const loaded = await loadState(dir, config, NOW);
  assert.equal(loaded.fresh, false);
  assert.deepEqual(loaded.state.ledger, state.ledger);
  assert.deepEqual(loaded.state.positions, state.positions);
  assert.ok(checkInvariant(loaded.state));
});
