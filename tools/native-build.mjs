import { mkdtemp, readdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { cli, matchesRevision, sdk, target } from '../exact3/sdk.mjs';

if (!matchesRevision(sdk)) throw Error('Run bun run setup before building a simulator preview.');
const cwd = resolve(process.argv[2]);
const out = await mkdtemp(resolve(target, 'simulator-'));
const child = Bun.spawn([cli, 'build', ...process.argv.slice(3), '--out', out], {
  cwd, env: { ...process.env, EXACT_ROOT: sdk, CARGO_TARGET_DIR: target, EXACT_TS_TOOLS_DIR: process.env.EXACT_TS_TOOLS_DIR || resolve(target, 'ts-tools') },
  stdout: 'inherit', stderr: 'inherit',
});
if (await child.exited) process.exit(1);
const apps = (await readdir(out)).filter(name => name.endsWith('.app'));
if (apps.length !== 1) throw Error('Expected one Exact3 simulator bundle.');
console.log('EXACT_SIMULATOR_BUNDLE=' + resolve(out, apps[0]));
