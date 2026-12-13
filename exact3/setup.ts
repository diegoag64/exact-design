import { existsSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

const revision = 'aeed32b8dbdca55a9014ecae7d974b673e6c5f92';
const root = resolve(import.meta.dir, '..');
const local = resolve(root, '../exact3');
const sdk = resolve(
  process.env.EXACT3 ?? (existsSync(local + '/contract/syntax') ? local : root + '/.exact/exact3-sdk'),
);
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
if (!existsSync(sdk)) {
  run(['git', 'clone', '--no-checkout', 'https://github.com/expo/exact3.git', sdk]);
  run(['git', 'checkout', '--detach', revision], sdk);
}
const head = Bun.spawnSync(['git', 'rev-parse', 'HEAD'], { cwd: sdk });
if (head.stdout.toString().trim() !== revision)
  throw Error('Set EXACT3 to an Exact3 checkout at ' + revision);
if (!existsSync(resolve(sdk, 'node_modules/playwright-core/index.mjs')))
  run(['bun', 'install', '--frozen-lockfile'], sdk);
run(['cargo', 'build', '--locked', '-p', 'exact-cli', '-p', 'contract', '--bins'], sdk);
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
