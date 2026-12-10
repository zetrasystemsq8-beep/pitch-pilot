import { readFile } from 'node:fs/promises';
import { isNum } from './util.js';

export class ConfigError extends Error {}

const n = (min = 0, max = Number.MAX_SAFE_INTEGER) => ['number', min, max];
const SCHEMA = {
  initialBankroll: n(1, 1e12),
  refresh: { currentSeasonResultsHours: n(0.1), historySeasons: n(0, 8) },
  model: {
    halfLifeDays: n(7, 3650), shrinkGoals: n(0, 100), maxGoals: n(6, 20), lookbackDays: n(30, 3650), minLeagueMatches: n(10),
    eloK: n(0, 100), eloHomeAdvantage: n(0, 300), eloWeight: n(0, 1), shotWeight: n(0, 1), marketTrust: n(0, 1),
  },
  selection: {
    minEv: n(0, 10), minProb: n(0, 1), maxOdds: n(1.1, 1000), minLeadHours: n(0), maxLeadHours: n(1),
    minTeamGames: n(0), minCompleteness: n(0, 1), maxDisagreement: n(0, 1),
  },
  staking: {
    kellyFraction: n(0, 1), maxStakePct: n(0, 100), minStake: n(0), roundTo: n(0.01),
    maxMatchExposurePct: n(0, 100), maxDailyExposurePct: n(0, 100), maxOpenExposurePct: n(0, 100),
  },
  settlement: { voidAfterDays: n(1, 60) },
  evaluation: { minBets: n(1), minPredictions: n(1) },
  tuning: { stepDays: n(1, 60) },
  backtest: { warmupFraction: n(0.1, 0.9), validationFraction: n(0.05, 0.5), stepDays: n(1, 60), minBets: n(1) },
  http: { timeoutMs: n(1000), maxRetries: n(0, 10), backoffBaseMs: n(0), maxBackoffMs: n(0), runDeadlineMs: n(1000) },
};

function check(rule, value, path, errors) {
  if (Array.isArray(rule)) {
    const [, min, max] = rule;
    if (!isNum(value) || value < min || value > max) errors.push(`${path} must be a number from ${min} to ${max}`);
    return;
  }
  if (value === null || typeof value !== 'object') { errors.push(`${path} is missing`); return; }
  for (const [k, r] of Object.entries(rule)) check(r, value[k], `${path}.${k}`, errors);
}

export function validateConfig(config) {
  const errors = [];
  check(SCHEMA, config, 'settings', errors);
  if (!Array.isArray(config.leagues) || !config.leagues.length || !config.leagues.every((l) => /^[A-Z0-9]{2,4}$/.test(l.div) && typeof l.name === 'string')) errors.push('leagues must be a list of { div, name }');
  if (typeof config.selection?.requireValidation !== 'boolean') errors.push('selection.requireValidation must be true or false');
  if (!Array.isArray(config.selection?.markets) || !config.selection.markets.every((m) => ['1X2', 'OU2.5'].includes(m))) errors.push('selection.markets may only contain 1X2 and OU2.5');
  const s = config.sources?.footballdata;
  if (!s || typeof s.baseUrl !== 'string' || !s.baseUrl.startsWith('https://')) errors.push('sources.footballdata.baseUrl must be an https address');
  if (config.staking && config.staking.maxStakePct > config.staking.maxMatchExposurePct) errors.push('staking.maxStakePct cannot be above staking.maxMatchExposurePct');
  if (errors.length) throw new ConfigError(`Invalid settings:\n- ${errors.join('\n- ')}`);
  return config;
}

export async function loadConfig(path = 'config/settings.json') {
  let config;
  try {
    config = JSON.parse(await readFile(path, 'utf8'));
  } catch (error) {
    throw new ConfigError(`Cannot read ${path}: ${error.message}`);
  }
  return validateConfig(config);
}
