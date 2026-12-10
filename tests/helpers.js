import { readFileSync } from 'node:fs';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { validateConfig } from '../src/config.js';
import { makeWorld, fakeSources, sampleConfig } from '../src/sample.js';
import { parseResults, parseFixtures } from '../src/adapters/footballdata.js';

const raw = readFileSync(new URL('../config/settings.json', import.meta.url), 'utf8');
export const NOW = Date.UTC(2025, 11, 3, 12);
export const tempDir = () => mkdtemp(join(tmpdir(), 'pitchpilot-test-'));

export function testConfig(change) {
  const config = JSON.parse(raw);
  change?.(config);
  return validateConfig(config);
}

/** A synthetic world plus matching config and fake data source. Nothing here is real football data. */
export function syntheticSetup({ now = NOW, change } = {}) {
  const world = makeWorld({ now });
  const config = sampleConfig(testConfig(), world);
  config.selection.requireValidation = false;
  change?.(config);
  return { world, config, sources: fakeSources(world, { parseResults, parseFixtures }) };
}
