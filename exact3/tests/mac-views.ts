import { macKeyframes } from '../mac-keyframes';
import { macControlStyles } from '../mac-controls';
import { installMacGuides } from '../mac-marks';
import { testLivePreview } from './live-preview';
import { installMacPreviews } from '../mac-previews';
import { previewProjects } from '../builtin-previews';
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
await cp(resolve(import.meta.dir, '../studio/modules/canvas-input'), resolve(cwd, 'modules/canvas-input'), { recursive: true });
await installMacGuides(cwd);
const studio = await readFile(resolve(import.meta.dir, '../studio/app.contract'), 'utf8');
const pulse = studio.match(/^keyframes nativeSlide:(?:\n  .+)*/m);
if (!pulse) throw Error('Missing Studio progress animation');
const app = resolve(cwd, 'app.contract');
await Bun.write(app, (await readFile(app, 'utf8')).replace('// Progress animation', macKeyframes(pulse[0])));
const ui = await readFile(resolve(import.meta.dir, '../studio/ui.contract'), 'utf8');
// Only bring over the control styles. Studio's other components require
// editor-specific data attributes and hatches.
const segments = ui.match(/^style (?:Segmented|Segment|SegmentOn):(?:\n  .+)*/gm);
if (segments?.length !== 3) throw Error('Missing Studio segment styles');
await Bun.write(resolve(cwd, 'ui.contract'), macControlStyles(segments.join('\n\n')));
await cp(resolve(import.meta.dir, '../studio/app.forma'), resolve(cwd, 'app.forma'));
await installMacPreviews(cwd, previewProjects(['http://127.0.0.1:5274'], 5273));
console.log('Native view probe:', dir);
const wheel = resolve(dir, 'wheel.swift');
await Bun.write(wheel, [
  await readFile(resolve(cwd, 'modules/canvas-input/macos/StageWheel.swift'), 'utf8'),
  await readFile(resolve(import.meta.dir, 'stage-wheel.swift'), 'utf8'),
].join('\n'));
const test = Bun.spawnSync(['xcrun', 'swift', '-swift-version', '6', wheel], {
  stdout: 'inherit', stderr: 'inherit',
});
if (!test.success) process.exit(test.exitCode || 1);
await testLivePreview(dir);

for (const args of [
  ['test', 'app.test.contract'],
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
