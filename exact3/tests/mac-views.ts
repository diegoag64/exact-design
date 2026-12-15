// Keep native build artifacts separate from the web apps and their watchers.
import { cp, mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { cli, matchesRevision, revision, sdk, target } from '../sdk.mjs';

if (process.platform !== 'darwin') throw Error('The AppKit view check requires macOS and Xcode.');
if (!matchesRevision(sdk) || await readFile(resolve(target, 'revision'), 'utf8').catch(() => '') !== revision)
  throw Error('Run bun run setup:exact3 before building the macOS view probe.');

const dir = await mkdtemp(resolve(tmpdir(), 'studio-mac-views-'));
const cwd = resolve(dir, 'app');
await cp(resolve(import.meta.dir, 'mac-views'), cwd, { recursive: true });
console.log('Native view probe:', dir);
for (const args of [
  ['module', 'inspect', 'macos'],
  ['check', 'macos', 'app.contract'],
  ['build', 'macos', '--out', resolve(dir, 'build')],
]) {
  const result = Bun.spawnSync([cli, ...args], {
    cwd, env: { ...process.env, EXACT_ROOT: sdk, CARGO_TARGET_DIR: target, CARGO_PROFILE_DEV_DEBUG: '0' },
    stdout: 'inherit', stderr: 'inherit',
  });
  if (!result.success) process.exit(result.exitCode || 1);
}
