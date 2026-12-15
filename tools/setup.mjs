import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fetchSdk } from './fetch-sdk.mjs';
import { resolve } from 'node:path';
import { homedir } from 'node:os';
import { requireSupportedHost } from './platform.mjs';
requireSupportedHost();
const root = resolve(import.meta.dir, '..');
const sdk = resolve(root, '.exact-sdk');
const revision = '6ccf4752c139e2206053f09235e562a8748d6a10';
// Existing installations can use the merge whose tree matches this upstream pin.
const previousMerge = '2c054acfd0fd9666630c3219c0fdc9e1bb7e3032';
const env = {...process.env, PATH: `${resolve(homedir(), '.cargo/bin')}:${process.env.PATH}`, EXACT_FEEDBACK: '0'};
function run(command, args, cwd=root) {
  const result=spawnSync(command,args,{cwd,env,stdio:'inherit'});
  if(result.status !== 0) process.exit(result.status ?? 1);
}
if (!existsSync(sdk)) fetchSdk(sdk, revision);
const current = spawnSync('git', ['rev-parse', 'HEAD'], {cwd:sdk, encoding:'utf8'}).stdout?.trim();
if (current !== revision && current !== previousMerge)
  throw new Error(`Exact checkout differs from ${revision}. Preserve any local changes and use that revision before setup.`);
run(process.execPath,['install','--frozen-lockfile'],sdk);
run(process.execPath,['scripts/exact.mjs','setup'],sdk);
// Layout validation runs the Contract compiler directly, so build it at the pinned toolchain in the SDK's own target.
const toolchain=Bun.TOML.parse(await Bun.file(resolve(sdk,'rust-toolchain.toml')).text()).toolchain.channel;
const {RUSTUP_TOOLCHAIN,CARGO_TARGET_DIR,...cargoEnv}=env;
const compiler=spawnSync('cargo',[`+${toolchain}`,'build','-q','--manifest-path',resolve(sdk,'Cargo.toml'),'-p','contract'],{cwd:sdk,env:cargoEnv,stdio:'inherit'});
if(compiler.status !== 0) process.exit(compiler.status ?? 1);
