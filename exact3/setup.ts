import { copyFileSync, existsSync, mkdirSync, symlinkSync } from 'node:fs';
import { resolve } from 'node:path';
import { fetchSdk } from '../tools/fetch-sdk.mjs';
import { cache, matchesRevision, revision, sdk, target } from './sdk.mjs';

const root = resolve(import.meta.dir, '..');
mkdirSync(target, { recursive: true });

function run(cmd: string[], cwd = root, capture = false) {
  const result = Bun.spawnSync(cmd, {
    cwd,
    stdout: capture ? 'pipe' : 'inherit',
    stderr: 'inherit',
    env: { ...process.env, CARGO_TARGET_DIR: target, CARGO_PROFILE_DEV_DEBUG: '0' },
  });
  if (!result.success) process.exit(result.exitCode || 1);
  return result.stdout?.toString() ?? '';
}
if (sdk === cache && !existsSync(sdk)) fetchSdk(sdk, revision);
if (!matchesRevision(sdk))
  throw Error('Set EXACT_ROOT to an Exact checkout at ' + revision + ', or add EXACT_UNPINNED=1 for another revision.');
if (!existsSync(resolve(sdk, 'node_modules/playwright-core/index.mjs')))
  run(['bun', 'install', '--frozen-lockfile'], sdk);
// Use the reader built for this exact publisher, even when Cargo has
// retained output directories for older pins or build profiles.
const messages = run(['cargo', 'build', '--locked', '--message-format=json-render-diagnostics',
  '-p', 'exact-cli', '-p', 'contract', '-p', 'exact-js-ts-build', '--bins'], sdk, true);
const readers = messages.trim().split('\n').map((line) => JSON.parse(line))
  .filter((m) => m.reason === 'build-script-executed' && m.package_id.includes('exact-static-web'))
  .map((m) => resolve(m.out_dir, 'reader.wasm'));
if (readers.length !== 1) throw Error('Expected one Exact3 web Markdown reader');
copyFileSync(readers[0], resolve(target, 'reader.wasm'));
// Match the native driver versions in the pinned SDK's js/ts-build.
if (!process.env.EXACT_TS_TOOLS_DIR) {
  const tools = resolve(target, 'ts-tools');
  const platform = process.platform + '-' + process.arch;
  const bundler = '@esbuild/' + platform;
  const checker = '@typescript/typescript-' + platform;
  mkdirSync(resolve(tools, 'bin'), { recursive: true });
  await Bun.write(resolve(tools, 'package.json'), JSON.stringify({
    private: true, dependencies: { [bundler]: '0.28.2', [checker]: '7.0.2' },
  }));
  run(['bun', 'install', '--ignore-scripts'], tools);
  for (const [name, source] of [
    ['bin/exact-ts-build', resolve(target, 'debug/exact-ts-build')],
    ['bin/esbuild', resolve(tools, 'node_modules', bundler, 'bin/esbuild')],
    ['lib', resolve(tools, 'node_modules', checker, 'lib')],
  ]) {
    if (!existsSync(source)) throw Error('Missing Exact3 TypeScript dependency ' + source);
    if (!existsSync(resolve(tools, name))) symlinkSync(source, resolve(tools, name));
  }
}
const manifest = resolve(target, 'Cargo.toml');
await Bun.write(
  manifest,
  `
[package]
name = "design-metadata"
version = "0.1.0"
edition = "2021"

[[bin]]
name = "design-metadata"
path = ${JSON.stringify(resolve(import.meta.dir, 'metadata.rs'))}

[dependencies]
contract-syntax = { path = ${JSON.stringify(resolve(sdk, 'contract/syntax'))} }
serde_json = "1"
`,
);
run(['cargo', 'build', '--offline', '--manifest-path', manifest], sdk);
if (!matchesRevision(sdk))
  throw Error('Exact3 changed during setup. Run bun run setup:exact3 again to provision the pinned SDK.');
await Bun.write(resolve(target, 'revision'), revision);

if (process.argv.includes('--ios')) {
  // The simulator linker runs offline Cargo metadata across the SDK workspace.
  run(['cargo', 'fetch', '--locked'], sdk);
  run(['cargo', 'build', '--locked', '-p', 'exact-apple-tool'], sdk);
}
