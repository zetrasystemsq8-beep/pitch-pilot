import { mkdir, readFile, writeFile, rename, rm, open, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { newLedger, newPositions, checkInvariant } from './ledger.js';

export class StateError extends Error {}

const FILES = {
  ledger: 'ledger.json', positions: 'positions.json', predictions: 'predictions.json',
  matches: 'matches.json', fixtures: 'fixtures.json', performance: 'performance.json',
};
const JOURNAL = 'journal.json';
const object = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const VALIDATORS = {
  ledger: (v) => Array.isArray(v.transactions) && Number.isFinite(v.cash) && Number.isFinite(v.initial),
  positions: (v) => Array.isArray(v.open) && Array.isArray(v.settled),
  predictions: (v) => object(v.items),
  matches: (v) => object(v.byId) && object(v.fetched),
  fixtures: (v) => Array.isArray(v.list),
  performance: (v) => object(v.runtime),
};

export function newState(config, now) {
  return {
    ledger: newLedger(config, now),
    positions: newPositions(),
    predictions: { items: {} },
    matches: { byId: {}, fetched: {} },
    fixtures: { list: [], fetchedAt: null },
    performance: { runtime: { cycle: 0, lastRunAt: null, lastReportDay: null } },
  };
}

export async function writeFileAtomic(path, text) {
  const temp = `${path}.${process.pid}.tmp`;
  const handle = await open(temp, 'w');
  try {
    await handle.writeFile(text, 'utf8');
    await handle.sync();
  } finally {
    await handle.close();
  }
  await rename(temp, path);
}

async function readOptional(path) {
  try {
    return await readFile(path, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

/** Finish a save that was interrupted after its journal was written. */
async function recover(dir) {
  const text = await readOptional(join(dir, JOURNAL));
  if (text === null) return;
  let journal;
  try {
    journal = JSON.parse(text);
  } catch {
    throw new StateError(`${JOURNAL} is corrupted. Restore the data folder from git history.`);
  }
  for (const [name, content] of Object.entries(journal.files ?? {})) {
    if (Object.values(FILES).includes(name)) await writeFileAtomic(join(dir, name), content);
  }
  await rm(join(dir, JOURNAL), { force: true });
}

export async function loadState(dir, config, now) {
  await mkdir(dir, { recursive: true });
  await recover(dir);
  const texts = {};
  for (const [key, file] of Object.entries(FILES)) texts[key] = await readOptional(join(dir, file));
  if (Object.values(texts).every((t) => t === null)) return { state: newState(config, now), fresh: true };
  const state = {};
  for (const [key, file] of Object.entries(FILES)) {
    if (texts[key] === null) throw new StateError(`${file} is missing. Restore it from git history.`);
    let value;
    try {
      value = JSON.parse(texts[key]);
    } catch {
      throw new StateError(`${file} is not valid JSON. Restore it from git history.`);
    }
    if (!object(value) || !VALIDATORS[key](value)) throw new StateError(`${file} failed validation. Restore it from git history.`);
    state[key] = value;
  }
  try {
    checkInvariant(state);
  } catch (error) {
    throw new StateError(error.message);
  }
  return { state, fresh: false };
}

export async function saveState(dir, state) {
  checkInvariant(state);
  const files = {};
  for (const [key, file] of Object.entries(FILES)) {
    if (!VALIDATORS[key](state[key])) throw new StateError(`refusing to save invalid ${file}`);
    files[file] = `${JSON.stringify(state[key])}\n`;
  }
  await mkdir(dir, { recursive: true });
  await writeFileAtomic(join(dir, JOURNAL), JSON.stringify({ files }));
  for (const [file, content] of Object.entries(files)) await writeFileAtomic(join(dir, file), content);
  await rm(join(dir, JOURNAL), { force: true });
}

export async function withLock(dir, fn, staleMs = 15 * 60000) {
  await mkdir(dir, { recursive: true });
  const path = join(dir, 'run.lock');
  try {
    await writeFile(path, String(process.pid), { flag: 'wx' });
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    const info = await stat(path);
    if (Date.now() - info.mtimeMs < staleMs) throw new StateError(`another run is active (delete ${path} if it is not)`);
    await writeFile(path, String(process.pid));
  }
  try {
    return await fn();
  } finally {
    await rm(path, { force: true });
  }
}
