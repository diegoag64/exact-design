import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { cp, mkdtemp, readFile } from 'node:fs/promises';
import { basename, resolve } from 'node:path';
import { matchesRevision, sdk, target } from '../exact3/sdk.mjs';

if (!matchesRevision(sdk)) throw Error('Run bun run setup before building a simulator preview.');
const cwd = resolve(process.argv[2]);
const tool = resolve(target, 'debug/exact-apple-tool');
if (!existsSync(tool)) throw Error('Run bun run setup:ios to install the pinned simulator linker.');
// Stamping a development host rejects protocol_handlers. Link the app with
// its declared bundle ID and URL handlers, keeping compiler work per folder.
const key = createHash('sha256').update(JSON.stringify([cwd, process.env.EXACT_DESIGN_CAPTURE_KEY])).digest('hex');
const env = {
  ...process.env, EXACT_ROOT: sdk, EXACT_HOURLY_PRODUCTS: resolve(target, 'ios', key),
  EXACT_TS_TOOLS_DIR: process.env.EXACT_TS_TOOLS_DIR || resolve(target, 'ts-tools'),
};
delete env.EXACT_TOOLCHAIN_ROOT;
delete env.EXACT_HOURLY_SHARED_PRODUCTS;
const child = Bun.spawn([tool, 'build', ...process.argv.slice(3), '--app', resolve(cwd, 'app.contract')], {
  cwd: sdk, env, stdout: 'pipe', stderr: 'inherit',
});
const output = await new Response(child.stdout).text();
const code = await child.exited;
if (code) {
  console.error(output);
  // A killed compiler can leave an incomplete envelope. Preserve its exit status.
  try {
    const finding = JSON.parse(output).findings?.[0];
    if (finding) console.error('error:', finding.message);
  } catch {}
  process.exit(code);
}
const { bundle, identifier } = JSON.parse(output).result;
const app = JSON.parse(await readFile(resolve(cwd, 'app.json'), 'utf8'));
if (!bundle.endsWith('.app') || identifier !== app.app.id) throw Error('Unexpected simulator bundle.');
// A failed rebuild must leave the last successful bundle intact.
const out = await mkdtemp(resolve(target, 'simulator-'));
const copy = resolve(out, basename(bundle));
await cp(bundle, copy, { recursive: true });
console.log('EXACT_SIMULATOR_BUNDLE=' + copy);
