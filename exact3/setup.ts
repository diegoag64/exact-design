import { existsSync, mkdirSync, mkdtempSync, renameSync, symlinkSync } from 'node:fs';
import { resolve } from 'node:path';
import { cache, matchesRevision, revision, sdk } from './sdk.mjs';

const root = resolve(import.meta.dir, '..');
const target = resolve(root, '.exact/exact3-target');
mkdirSync(target, { recursive: true });

function run(cmd: string[], cwd = root) {
  const result = Bun.spawnSync(cmd, {
    cwd,
    stdout: 'inherit',
    stderr: 'inherit',
    env: { ...process.env, CARGO_TARGET_DIR: target, CARGO_PROFILE_DEV_DEBUG: '0' },
  });
  if (!result.success) process.exit(result.exitCode || 1);
}
if (sdk === cache && !existsSync(sdk)) {
  // Only expose a complete checkout, so a failed fetch can be retried.
  const staging = mkdtempSync(cache + '-');
  run(['git', 'init', staging]);
  run(['git', 'fetch', '--depth=1', 'https://github.com/expo/exact3.git', revision], staging);
  run(['git', 'checkout', '--detach', revision], staging);
  renameSync(staging, sdk);
}
if (!matchesRevision(sdk))
  throw Error('Set EXACT3 to an Exact3 checkout at ' + revision);
if (!existsSync(resolve(sdk, 'node_modules/playwright-core/index.mjs')))
  run(['bun', 'install', '--frozen-lockfile'], sdk);
run(['cargo', 'build', '--locked', '-p', 'exact-cli', '-p', 'contract', '-p', 'exact-js-ts-build', '--bins'], sdk);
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
name = "design-presenter"
version = "0.1.0"
edition = "2021"

[[bin]]
name = "design-presenter"
path = ${JSON.stringify(resolve(import.meta.dir, 'presenter.rs'))}

[dependencies]
contract-syntax = { path = ${JSON.stringify(resolve(sdk, 'contract/syntax'))} }
serde_json = "1"
`,
);
run(['cargo', 'build', '--offline', '--manifest-path', manifest], sdk);
await Bun.write(resolve(target, 'revision'), revision);
