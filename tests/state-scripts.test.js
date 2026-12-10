import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { writeFile, readFile, mkdir, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { tempDir } from './helpers.js';

const run = (cwd, command, args, env = {}) => spawnSync(command, args, { cwd, encoding: 'utf8', env: { ...process.env, STATE_RETRY_DELAY: '0', ...env } });
const git = (cwd, ...args) => {
  const r = run(cwd, 'git', args);
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim();
};
const unavailable = ['git', 'bash', 'tar'].some((c) => spawnSync(c, ['--version']).status !== 0);

test('state is saved to its own branch and restored in a fresh checkout', { skip: unavailable }, async () => {
  const root = await tempDir();
  const remote = join(root, 'remote.git');
  git(root, 'init', '-q', '--bare', '-b', 'main', remote);
  const clone = async (name) => {
    const dir = join(root, name);
    git(root, 'clone', '-q', remote, dir);
    return dir;
  };
  const first = await clone('first');
  await writeFile(join(first, '.gitignore'), 'data/*\n');
  git(first, 'add', '.');
  git(first, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'init');
  git(first, 'push', '-q', 'origin', 'HEAD:main');

  const restore = resolve('scripts/state-restore.sh');
  const save = resolve('scripts/state-save.sh');
  const script = (dir, path, env) => run(dir, 'bash', [path], env);

  assert.equal(script(first, restore).status, 0);
  await mkdir(join(first, 'data', 'reports'), { recursive: true });
  await writeFile(join(first, 'data', 'portfolio.json'), '{"v":1}');
  await writeFile(join(first, 'data', 'reports', 'latest.md'), 'report');
  await writeFile(join(first, 'data', 'run.lock'), '1');
  let r = script(first, save);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(git(first, 'status', '--porcelain'), '');
  assert.deepEqual(git(remote, 'ls-tree', '-r', '--name-only', 'bot-state').split('\n'), ['portfolio.json', 'reports/latest.md']);

  const second = await clone('second');
  assert.equal(script(second, restore).status, 0);
  assert.equal(await readFile(join(second, 'data', 'portfolio.json'), 'utf8'), '{"v":1}');
  assert.match(script(second, save).stdout, /unchanged/);

  await writeFile(join(second, 'data', 'portfolio.json'), '{"v":2}');
  assert.equal(script(second, save).status, 0);
  // A stale writer must not overwrite newer state.
  await writeFile(join(first, 'data', 'portfolio.json'), '{"v":99}');
  r = script(first, save);
  assert.notEqual(r.status, 0);
  assert.equal(git(remote, 'show', 'bot-state:portfolio.json'), '{"v":2}');
  assert.equal(git(remote, 'rev-list', '--count', 'bot-state'), '2');

  // An empty folder must not wipe state unless a reset was requested.
  const third = await clone('third');
  script(third, restore);
  await rm(join(third, 'data'), { recursive: true });
  await mkdir(join(third, 'data'));
  assert.notEqual(script(third, save).status, 0);
  assert.equal(script(third, save, { ALLOW_EMPTY_STATE: '1' }).status, 0);
  assert.equal(script(await clone('fourth'), restore).status, 0);

  // An unreachable remote is an error, never "no state yet".
  assert.notEqual(script(third, restore, { STATE_REMOTE: join(root, 'missing') }).status, 0);
});
