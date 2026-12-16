import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { startDiscoveryServer } from '../tools/discovery-server';
import { bridgeFor, stopElementBridges } from '../tools/element-bridge';
import { localPreview, projectUrl } from '../studio/project';
import { stopSimulators } from '../tools/expo-sessions';
import { nativePreviews } from '../tools/native-previews';
import { stopAgents } from '../tools/agent-chat';
import { stageMacStudio } from './mac-previews';
import { stageMacData, startMacData } from './mac-data';
import { cli, revision, target } from './sdk.mjs';

// Bind before signing. Discovery and frame subscriptions reuse the same
// bridges, even when web Studio already owns the project's usual port.
export function macPreviewProjects(projects: string[]) {
  const origins = new Set(projects.map(value => new URL(projectUrl(value)).origin));
  const bridges = new Map<string, string>();
  for (const origin of origins) {
    if (!localPreview(origin)) throw Error('Preview projects must be loopback HTTP origins');
    const bridge = bridgeFor(origin, 0);
    if (origins.has(bridge.origin)) throw Error('Preview bridge conflicts with a project. Relaunch Studio.');
    bridges.set(origin, bridge.origin);
  }
  return bridges;
}

export async function runMacWorkspace(testing: boolean, projects: string[]) {
  if (process.platform !== 'darwin') throw Error('Native Studio requires macOS and Xcode');
  const dir = await mkdtemp(resolve(tmpdir(), 'studio-workspace-'));
  const cwd = resolve(dir, 'studio');
  const dataRoot = testing ? resolve(dir, 'data') : resolve(homedir(), 'Library/Application Support/Exact Design/Exact3');
  // Reuse compiler work only. A fresh service address and token go into each build.
  const out = resolve(import.meta.dir, '../.exact', `mac-${testing ? 'test' : 'dev'}-${revision}`);
  await mkdir(out, { recursive: true, mode: 0o700 });
  // This process cannot see the web launcher's registry of web-only builds.
  nativePreviews.options.requireVerifiedFolder = true;
  const fixture = testing ? (await import('./tests/mac-workspace')).workspaceFixture() : undefined;
  const helper = startDiscoveryServer(0, null, fixture?.service);
  let data: Awaited<ReturnType<typeof startMacData>> | undefined;
  try {
    console.log('Native Studio workspace:', dataRoot);
    await stageMacStudio(resolve(import.meta.dir, 'studio'), cwd, macPreviewProjects(projects));
    data = await startMacData(dataRoot, helper.url.origin, fixture && (async () => fixture.service));
    await stageMacData(cwd, data);
    await fixture?.stageTranscriptProbe(cwd);
    const build = Bun.spawn([cli, 'build', 'macos', '--out', out], {
      cwd, env: { ...process.env, CARGO_TARGET_DIR: target, CARGO_PROFILE_DEV_DEBUG: '0' },
      stdout: 'inherit', stderr: 'inherit',
    });
    if (await build.exited) throw Error('Native Studio build failed');
    const executable = resolve(out, 'ExactDesign.app/Contents/MacOS/ExactDesign');
    if (fixture) {
      await fixture.run(executable, dir, helper.url.origin);
    } else {
      const app = Bun.spawn([executable], { stdout: 'inherit', stderr: 'inherit' });
      const quit = () => { if (app.exitCode === null) app.kill(); };
      process.on('SIGINT', quit);
      process.on('SIGTERM', quit);
      try {
        if (await app.exited) throw Error('Native Studio exited unexpectedly');
      } finally {
        process.off('SIGINT', quit);
        process.off('SIGTERM', quit);
        quit();
      }
    }
  } finally {
    const drained = data?.stop();
    helper.stop(true);
    try {
      const results = await Promise.allSettled([stopAgents(), fixture?.service.stop(), stopSimulators(), drained]);
      for (const result of results) if (result.status === 'rejected') throw result.reason;
    } finally {
      stopElementBridges();
      await rm(cwd, { recursive: true, force: true });
    }
  }
}
