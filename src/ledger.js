// The paper-money ledger. Every movement is an immutable line; balances can always be re-derived from them.
import { isNum, sum, dayKey } from './util.js';

export class LedgerError extends Error {}

export function newLedger(config, now) {
  return {
    initial: config.initialBankroll, cash: config.initialBankroll, createdAt: now,
    transactions: [], peakEquity: config.initialBankroll, maxDrawdownPct: 0, nextId: 1,
  };
}
export const newPositions = () => ({ open: [], settled: [] });

const stakedOpen = (positions) => sum(positions.open, (p) => p.stake);
/** Total paper value: cash plus the stakes still riding on open positions (valued at cost, never marked up). */
export const equity = (state) => state.ledger.cash + stakedOpen(state.positions);

function addTx(ledger, tx) {
  ledger.transactions.push({ id: `t${ledger.nextId}`, ...tx });
  ledger.nextId += 1;
  ledger.cash = Number((ledger.cash + tx.amount).toFixed(2));
}

function track(state) {
  const e = equity(state);
  const l = state.ledger;
  l.peakEquity = Math.max(l.peakEquity, e);
  if (l.peakEquity > 0) l.maxDrawdownPct = Math.max(l.maxDrawdownPct, ((l.peakEquity - e) / l.peakEquity) * 100);
}

/** Why a stake may not be placed, or null when it may. */
export function exposureProblem(state, candidate, stake, config, now) {
  const st = config.staking;
  const e = equity(state);
  if (!isNum(stake) || stake <= 0) return 'stake is not a positive amount';
  if (stake > state.ledger.cash) return 'not enough available money';
  if (state.positions.open.some((p) => p.matchId === candidate.matchId && p.market === candidate.market)) return 'already holds a position on this market of this match';
  const sameMatch = sum(state.positions.open.filter((p) => p.matchId === candidate.matchId), (p) => p.stake);
  if (sameMatch + stake > (st.maxMatchExposurePct / 100) * e) return `would put more than ${st.maxMatchExposurePct}% of the bankroll on one match`;
  const today = dayKey(now);
  const todays = sum(state.positions.open.filter((p) => dayKey(p.openedAt) === today), (p) => p.stake)
    + sum(state.positions.settled.filter((p) => dayKey(p.openedAt) === today), (p) => p.stake);
  if (todays + stake > (st.maxDailyExposurePct / 100) * e) return `would put more than ${st.maxDailyExposurePct}% of the bankroll at risk today`;
  if (stakedOpen(state.positions) + stake > (st.maxOpenExposurePct / 100) * e) return `would put more than ${st.maxOpenExposurePct}% of the bankroll in open positions`;
  return null;
}

/** Stake in naira: a quarter of Kelly (by default), capped, rounded down, never more than the cash left. */
export function stakeFor(state, candidate, config) {
  const st = config.staking;
  const e = equity(state);
  const full = candidate.prob > 0 && candidate.odds > 1 ? Math.max(0, (candidate.prob * candidate.odds - 1) / (candidate.odds - 1)) : 0;
  const raw = Math.min(full * st.kellyFraction * e, (st.maxStakePct / 100) * e, state.ledger.cash);
  const rounded = Math.floor(raw / st.roundTo) * st.roundTo;
  return rounded >= st.minStake ? rounded : 0;
}

export function openPosition(state, candidate, stake, now, config) {
  const problem = exposureProblem(state, candidate, stake, config, now);
  if (problem) throw new LedgerError(problem);
  const id = `p${state.ledger.nextId}`;
  const position = {
    id, openedAt: now, matchId: candidate.matchId, league: candidate.league, home: candidate.home, away: candidate.away,
    kickoff: candidate.kickoff, market: candidate.market, selection: candidate.selection, pick: candidate.pick,
    stake, odds: candidate.odds, prob: candidate.prob, modelProb: candidate.modelProb, marketProb: candidate.marketProb,
    ev: candidate.ev, confidence: candidate.confidence, completeness: candidate.completeness, modelVersion: config.model.version,
    oddsSnapshotAt: now, status: 'open',
  };
  addTx(state.ledger, { time: now, type: 'stake', amount: -stake, ref: id, note: `${candidate.home} v ${candidate.away}: ${candidate.pick}` });
  state.positions.open.push(position);
  track(state);
  return position;
}

/** result: 'won' | 'lost' | 'void'. The position moves to the settled list; nothing already written is edited. */
export function settlePosition(state, position, result, now, extra = {}) {
  const index = state.positions.open.findIndex((p) => p.id === position.id);
  if (index < 0) throw new LedgerError('position is not open');
  state.positions.open.splice(index, 1);
  let payout = 0;
  if (result === 'won') payout = Number((position.stake * position.odds).toFixed(2));
  else if (result === 'void') payout = position.stake;
  if (payout > 0) addTx(state.ledger, { time: now, type: result === 'void' ? 'refund' : 'payout', amount: payout, ref: position.id, note: `${position.home} v ${position.away}` });
  const settled = { ...position, ...extra, status: result, settledAt: now, payout, profit: Number((payout - position.stake).toFixed(2)) };
  state.positions.settled.push(settled);
  track(state);
  return settled;
}

/** The books must always balance: cash = start + every line, and never below zero. */
export function checkInvariant(state) {
  const l = state.ledger;
  const fromLines = Number((l.initial + sum(l.transactions, (t) => t.amount)).toFixed(2));
  if (Math.abs(fromLines - l.cash) > 0.011) throw new LedgerError(`books do not balance: cash ${l.cash} but the ledger lines add up to ${fromLines}`);
  if (l.cash < -0.001) throw new LedgerError('cash is negative');
  const staked = sum(state.positions.open, (p) => p.stake);
  const spent = -sum(l.transactions.filter((t) => t.type === 'stake'), (t) => t.amount);
  const returned = sum(state.positions.settled, (p) => p.stake);
  if (Math.abs(staked - (spent - returned)) > 0.011) throw new LedgerError('open stakes do not match the ledger');
  return true;
}
