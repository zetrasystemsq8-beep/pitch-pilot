#!/usr/bin/env node
import { mkdir, readFile, mkdtemp } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { loadConfig } from './config.js';
import { createHttpClient } from './http.js';
import { createFootballData, parseResults, parseFixtures, seasonCode } from './adapters/footballdata.js';
import { runCycle } from './engine.js';
import { runBacktest, validationStatus } from './backtest.js';
import { runTuning } from './tuning.js';
import { loadState, saveState, withLock, writeFileAtomic, newState, StateError } from './persistence.js';
import { buildReport, shortSummary } from './reporter.js';
import { makeWorld, fakeSources, sampleConfig } from './sample.js';
import { DAY, dayKey } from './util.js';

const dataDir = () => process.env.PITCHPILOT_DATA_DIR || 'data';
const BACKTEST_FILE = 'backtest.json';
const TUNING_FILE = 'tuning.json';
const BACKTEST_EVERY_DAYS = 7;

export function liveSources(config, deps = {}) {
  const now = deps.clock ?? Date.now;
  const http = createHttpClient(config, deps);
  return { http, fd: createFootballData(http, now) };
}

async function readBacktest(dir, file = BACKTEST_FILE) {
  try {
    return JSON.parse(await readFile(join(dir, file), 'utf8'));
  } catch {
    return null;
  }
}

export async function backtestNow({ state, config, dir, now }) {
  const result = runBacktest({ matches: Object.values(state.matches.byId), config, now });
  await mkdir(dir, { recursive: true });
  await writeFileAtomic(join(dir, BACKTEST_FILE), `${JSON.stringify(result)}\n`);
  return result;
}

async function writeReports(dir, state, config, now, backtest) {
  const reports = join(dir, 'reports');
  await mkdir(reports, { recursive: true });
  const text = buildReport(state, config, { backtest, tuning: await readBacktest(dir, TUNING_FILE) });
  const monday = new Date(Math.floor((now - 4 * DAY) / (7 * DAY)) * 7 * DAY + 4 * DAY);
  await writeFileAtomic(join(reports, 'latest.md'), text);
  await writeFileAtomic(join(reports, `daily-${dayKey(now)}.md`), text);
  await writeFileAtomic(join(reports, `weekly-${dayKey(monday.getTime())}.md`), text);
  return text;
}

export async function runOnce({ config, dir = dataDir(), sources, now = Date.now(), log = console.log, forceBacktest = false }) {
  return withLock(dir, async () => {
    const { state } = await loadState(dir, config, now);
    let backtest = await readBacktest(dir);
    const validation = validationStatus(backtest, config);
    const result = await runCycle({ state, sources: sources ?? liveSources(config), config, now, validation });
    await saveState(dir, state); // Save first, then talk about it.
    const stale = !backtest || now - backtest.generatedAt > BACKTEST_EVERY_DAYS * DAY || backtest.modelVersion !== config.model.version;
    if ((forceBacktest || stale) && Object.keys(state.matches.byId).length >= 800) {
      try {
        backtest = await backtestNow({ state, config, dir, now });
      } catch (error) {
        log(`backtest failed: ${error.message}`);
      }
    }
    await writeReports(dir, state, config, now, backtest);
    log(shortSummary(state, config));
    return { state, result, backtest };
  });
}

async function doctor(config, log = console.log) {
  const { fd } = liveSources(config);
  let ok = true;
  const step = async (name, fn) => {
    try {
      log(`ok   ${name}: ${await fn()}`);
    } catch (error) {
      ok = false;
      log(`FAIL ${name}: ${error.message}`);
    }
  };
  await step('Fixture list (football-data.co.uk)', async () => {
    const list = await fd.fixtures(config.leagues.map((l) => l.div));
    const withOdds = list.filter((f) => f.odds?.H && f.odds?.D && f.odds?.A).length;
    return `${list.length} coming matches, ${withOdds} with match-result odds`;
  });
  await step('Results file for the Premier League', async () => {
    const code = seasonCode(Date.now());
    const list = await fd.season(code, 'E0');
    return `${list.length} played matches in season ${code}`;
  });
  return ok;
}

async function sample(config, log = console.log) {
  const start = Date.UTC(2025, 11, 3, 12);
  const world = makeWorld({ now: start });
  const cfg = sampleConfig(config, world);
  cfg.selection.requireValidation = false; // so the demo can show how bets and the ledger work
  const dir = await mkdtemp(join(tmpdir(), 'pitchpilot-sample-'));
  log('SYNTHETIC DEMO: every team, score and price below is invented. It only shows how the software works.');
  let t = start;
  for (let week = 0; week < 5; week += 1) {
    const sources = fakeSources(makeWorld({ now: t }), { parseResults, parseFixtures });
    await runOnce({ config: cfg, dir, sources, now: t, log: () => {}, forceBacktest: week === 4 });
    t += 7 * DAY;
  }
  const { state } = await loadState(dir, cfg, t);
  log(buildReport(state, cfg, { backtest: await readBacktest(dir) }));
  return true;
}

export async function main(argv = process.argv.slice(2)) {
  const [command = 'run', ...flags] = argv;
  const config = await loadConfig(process.env.PITCHPILOT_CONFIG || 'config/settings.json');
  switch (command) {
    case 'validate': console.log('Settings are valid.'); return 0;
    case 'run': await runOnce({ config }); return 0;
    case 'backtest': {
      const dir = dataDir();
      await withLock(dir, async () => {
        const { state } = await loadState(dir, config, Date.now());
        const result = await backtestNow({ state, config, dir, now: Date.now() });
        console.log(result.ok ? `Backtest done on ${result.predictionsTested} past matches.` : `Backtest could not run: ${result.reason}`);
        await writeReports(dir, state, config, Date.now(), result);
      });
      return 0;
    }
    case 'tune': {
      const dir = dataDir();
      await withLock(dir, async () => {
        const { state } = await loadState(dir, config, Date.now());
        const result = runTuning({ matches: Object.values(state.matches.byId), config, now: Date.now() });
        await mkdir(dir, { recursive: true });
        await writeFileAtomic(join(dir, TUNING_FILE), `${JSON.stringify(result)}\n`);
        console.log(result.ok ? `Tuning done: ${result.combinationsTried} combinations tried. Nothing was applied.` : `Tuning could not run: ${result.reason}`);
        await writeReports(dir, state, config, Date.now(), await readBacktest(dir));
      });
      return 0;
    }
    case 'report': {
      const dir = dataDir();
      const { state } = await loadState(dir, config, Date.now());
      console.log(buildReport(state, config, { backtest: await readBacktest(dir), tuning: await readBacktest(dir, TUNING_FILE) }));
      return 0;
    }
    case 'doctor': return (await doctor(config)) ? 0 : 1;
    case 'sample': return (await sample(config)) ? 0 : 1;
    case 'reset': {
      if (!flags.includes('--confirm')) { console.error('This erases the pretend portfolio. Run again with --confirm to do it.'); return 1; }
      const dir = dataDir();
      await saveState(dir, newState(config, Date.now()));
      console.log('Paper portfolio reset to the starting bankroll.');
      return 0;
    }
    default: console.error(`Unknown command ${command}`); return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then((code) => { process.exitCode = code; }).catch((error) => {
    console.error(error instanceof StateError ? `State problem: ${error.message}` : `Error: ${error.message}`);
    process.exitCode = 1;
  });
}
