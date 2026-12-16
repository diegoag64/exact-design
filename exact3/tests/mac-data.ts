import { stageMacReplies } from '../mac-replies';
import { cp, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { cli, sdk, target, revision, matchesRevision } from '../sdk.mjs';
import { startMacData, stageMacData } from '../mac-data';

if (process.platform !== 'darwin' || !matchesRevision(sdk) || await Bun.file(resolve(target, 'revision')).text() !== revision)
  throw Error('Run bun run setup:exact3 on a Mac with Xcode.');
const dir = await mkdtemp(resolve(tmpdir(), 'studio-mac-data-'));
console.log('Mac data probe:', dir);
const cwd = resolve(dir, 'app');
await mkdir(cwd);
const read = (name: string) => readFile(resolve(import.meta.dir, name), 'utf8');
const main = await read('../studio/app.contract');
const types = (main + '\n' + await read('../studio/chat.contract')).match(/^type [\s\S]*?^}/gm);
const sources = main.match(/^source [\s\S]*?(?=^component Studio:)/m);
if (!types || !sources) throw Error('Missing Studio declarations');
await cp(resolve(import.meta.dir, 'reply-check'), resolve(cwd, 'modules/reply-check'), { recursive: true });
await writeFile(resolve(cwd, 'app.contract'), ['use reply-check from "local/reply-check"', ...types, sources[0], await read('mac-data.contract')].join('\n'));
await writeFile(resolve(cwd, 'app.json'), JSON.stringify({
  name: 'Studio Data Probe', app: { id: 'dev.exactdesign.dataprobe', name: 'Studio Data Probe' },
  host: { macos: { minimumOS: '14.0' } }, packages: ['local/reply-check'], modules: ['studio-data', 'studio-reply'],
}));
await stageMacReplies(cwd, 'app.contract');
const root = resolve(dir, 'data');
// The helper supplies a mixed transcript and two preview snapshots. The
// native app must receive both reply modes and a refresh before saving.
let subscriptions = 0;
const helper = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch(req) {
  if (new URL(req.url).pathname === '/agent') {
    const entry = (id: string, kind: string, text: string) =>
      ({ id, kind, text, state: '', detail: '', files: [], swatches: [], compare: false });
    const chat = {
      state: 'idle', activity: '', elapsed: 0, entries: [
        entry('user', 'user', '**Keep literal**'),
        entry('answer', 'text', '**Updated** *style* ~~old~~\n\n- Changed `Today`'),
        entry('link', 'text', '[Keep literal](https://example.com)'),
      ], queued: '', providers: [], models: [], checked: true, records: 0,
      before: '', preparing: '', latest: '', tokens: '', tokenDetail: '', error: '',
    };
    return new Response('data: ' + JSON.stringify(chat) + '\n\n', { headers: { 'content-type': 'text/event-stream' } });
  }
  if (new URL(req.url).pathname !== '/previews') return new Response(null, { status: 404 });
  subscriptions++;
  const snapshot = (ready: boolean) =>
    'data: ' + JSON.stringify({ frames: [{ id: 'preview', ready, height: 600 }] }) + '\n\n';
  return new Response(new ReadableStream({
    async start(controller) {
      controller.enqueue(snapshot(false));
      await Bun.sleep(500);
      controller.enqueue(snapshot(true));
      controller.close();
    },
  }), { headers: { 'content-type': 'text/event-stream' } });
} });
const data = await startMacData(root, helper.url.origin);
try {
  await stageMacData(cwd, data);
  for (const args of [['check', 'macos', 'app.contract'], ['build', 'macos', '--out', resolve(dir, 'build')]]) {
    const run = Bun.spawn([cli, ...args], {
      cwd, env: { ...process.env, EXACT_ROOT: sdk, CARGO_TARGET_DIR: target, CARGO_PROFILE_DEV_DEBUG: '0' },
      stdout: 'inherit', stderr: 'inherit',
    });
    if (await run.exited) throw Error('Mac data probe failed');
  }
  const app = Bun.spawn([resolve(dir, 'build/StudioDataProbe.app/Contents/MacOS/StudioDataProbe')],
    { stdout: 'inherit', stderr: 'inherit' });
  try {
    const end = Date.now() + 30000;
    while (true) {
      if (app.exitCode !== null || Date.now() > end) throw Error('Native workspace edit did not finish');
      const registry = await Bun.file(resolve(root, 'projects.json')).json().catch(() => null);
      if (registry?.projects.length) {
        const file = resolve(root, 'projects', registry.projects[0].key, 'workspace.json');
        const saved = await Bun.file(file).json().catch(() => null);
        if (saved?.camera?.x === 14 && saved.camera.y === -9 && saved.camera.zoom === 1.25) {
          if (subscriptions !== 1) throw Error('Unexpected preview subscription count');
          console.log('PASS native document, screen edit, live refresh, mounted reply styles and saved camera');
          break;
        }
      }
      await Bun.sleep(100);
    }
    if (process.argv.includes('--interactive')) await app.exited;
  } finally {
    if (app.exitCode === null) app.kill();
    await app.exited;
  }
} finally {
  data.stop();
  helper.stop(true);
}
