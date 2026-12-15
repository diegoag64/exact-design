import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { startDiscoveryServer } from '../tools/discovery-server';
import { stopElementBridges } from '../tools/element-bridge';
import { previewProjects } from './builtin-previews';
import { stageMacStudio } from './mac-previews';
import { stageMacData, startMacData } from './mac-data';
import { cli, revision, target } from './sdk.mjs';

export async function runMacWorkspace(testing: boolean, projects: string[]) {
  if (process.platform !== 'darwin') throw Error('Native Studio requires macOS and Xcode');
  const dir = await mkdtemp(resolve(tmpdir(), 'studio-workspace-'));
  const cwd = resolve(dir, 'studio');
  const dataRoot = testing ? resolve(dir, 'data') : resolve(homedir(), 'Library/Application Support/Exact Design/Exact3');
  // Reuse compiler work only. A fresh service address and token go into each build.
  const out = resolve(import.meta.dir, '../.exact', `mac-${testing ? 'test' : 'dev'}-${revision}`);
  await mkdir(out, { recursive: true, mode: 0o700 });
  const helper = startDiscoveryServer(0, null);
  let data: Awaited<ReturnType<typeof startMacData>> | undefined;
  try {
    console.log('Native Studio workspace:', dataRoot);
    await stageMacStudio(resolve(import.meta.dir, 'studio'), cwd, previewProjects(projects, 5273));
    data = await startMacData(dataRoot, helper.url.origin);
    await stageMacData(cwd, data);
    const build = Bun.spawn([cli, 'build', 'macos', '--out', out], {
      cwd, env: { ...process.env, CARGO_TARGET_DIR: target, CARGO_PROFILE_DEV_DEBUG: '0' },
      stdout: 'inherit', stderr: 'inherit',
    });
    if (await build.exited) throw Error('Native Studio build failed');
    const executable = resolve(out, 'ExactDesign.app/Contents/MacOS/ExactDesign');
    if (testing) {
      const { testWorkspace } = await import('./tests/mac-workspace');
      await testWorkspace(executable, dir);
    } else {
      const app = Bun.spawn([executable], { stdout: 'inherit', stderr: 'inherit' });
      try {
        if (await app.exited) throw Error('Native Studio exited unexpectedly');
      } finally {
        if (app.exitCode === null) app.kill();
      }
    }
  } finally {
    data?.stop();
    helper.stop(true);
    stopElementBridges();
    await rm(cwd, { recursive: true, force: true });
  }
}
