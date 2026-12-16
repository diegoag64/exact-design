import { applyDesignDraft, bindingKey, type DesignPatch } from '../../tools/design-drafts';
import { digest, replaceSource } from '../../tools/layout-source';
import { expect, test } from 'bun:test';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { startDiscoveryServer } from '../../tools/discovery-server';
import { fixtureService } from '../../tools/agent-fixture';
import type { AgentStart } from '../../tools/agent-provider';
import { startMacData } from '../mac-data';
import { macPreviewProjects } from '../mac-workspace';
import { bridgePort, ElementBridge, stopElementBridges } from '../../tools/element-bridge';

for (const step of ['save', 'undo', 'redo', 'revert']) test(`quit preserves chat ${step} after both services restart`, async () => {
  const root = await mkdtemp(resolve(tmpdir(), 'mac-chat-recovery-'));
  const ready = Promise.withResolvers<AgentStart>();
  let agents = fixtureService([{
    id: 'fake', name: 'Fake', status: async () => ({ ready: true, models: [], command: '', problem: '' }),
    async open(start) {
      return { send() { ready.resolve(start); }, interrupt() {}, stop() {} };
    },
  }]);
  const url = 'http://127.0.0.1:5274';
  const reverted = step === 'undo' || step === 'revert';
  let key = '', source = '';
  for (const reopen of [false, true]) {
    const helper = startDiscoveryServer(0, null, agents);
    const data = await startMacData(root, helper.url.origin, async () => agents);
    const headers = { 'x-studio-session': data.token };
    const signal = AbortSignal.timeout(5000);
    const endpoint = data.origin + '/_studio/';
    const events = await fetch(endpoint + 'changes', { headers, signal });
    let stopped = false;
    const post = async (name: string, body: object) => (await fetch(endpoint + name, {
      method: 'POST', headers, body: JSON.stringify(body), signal,
    })).json();
    try {
      const doc = await post('document', { since: 10, key });
      key = doc.projectKey;
      const act = (op: string, id = '') => post('chatAct', { key, url, op, text: 'change', context: '', model: 'fake/local', id });
      if (!reopen) {
        expect((await act('send')).ok).toBe(true);
        const turn = await ready.promise;
        const result = await turn.call('edit_source', { summary: 'Rename heading',
          edits: [{ file: 'app.contract', old: 'Hello', new: 'Recovered' }] });
        expect(result.error).toBeFalsy();
        source = resolve(agents.chat(url).app!.dir, 'app.contract');
        expect(await Bun.file(source).text()).toContain('Recovered');
        if (step !== 'save') {
          turn.emit({ type: 'done' });
          const chat = agents.chat(url);
          while (chat.snapshot().state !== 'idle') await Bun.sleep(1);
          const id = chat.snapshot().entries.find(e => e.kind === 'changes')!.id;
          expect((await post('chatRecord', { key, url })).ok).toBe(true);
          if (step === 'revert') {
            const entry = (await post('history', { key })).entries.find((e: any) => e.kind === 'ai');
            const written = Promise.withResolvers<void>(), resume = Promise.withResolvers<void>();
            const swap = agents.deps.swap;
            agents.deps.swap = async (...args) => {
              const result = await swap(...args);
              written.resolve();
              await resume.promise;
              return result;
            };
            // The file has changed, but the Timeline mark is still pending.
            const request = act('revert', entry.id).catch(() => null);
            await written.promise;
            const changed = await Bun.file(source).text();
            await events.body?.cancel();
            let drained = false;
            const stopping = Promise.resolve(data.stop()).then(() => { drained = true; });
            helper.stop(true);
            const closing = agents.stop();
            stopped = true;
            await Bun.sleep(10);
            const premature = drained;
            resume.resolve();
            await Promise.all([stopping, closing, request]);
            expect(changed).toContain('Hello');
            expect(premature).toBe(false);
          } else {
            expect((await act('undo', id)).ok).toBe(true);
          }
          if (step === 'redo') {
            expect((await post('chatRecord', { key, url })).ok).toBe(true);
            expect((await act('redo', id)).ok).toBe(true);
          }
        }
        // Quit before the UI requests the final chatRecord.
      } else {
        const entries = (await post('history', { key })).entries.filter((e: any) => e.kind === 'ai');
        expect(entries).toHaveLength(1);
        expect(entries[0].revertable).toBe(true);
        expect(entries[0].state).toBe(reverted ? 'reverted' : 'applied');
        expect((await act(reverted ? 'reapply' : 'revert', entries[0].id)).ok).toBe(true);
        expect(await Bun.file(source).text()).toContain(reverted ? 'Recovered' : 'Hello');
      }
    } finally {
      if (!stopped) {
        await events.body?.cancel();
        const drained = data.stop();
        helper.stop(true);
        await Promise.all([agents.stop(), drained]);
      }
    }
    const open = agents.deps.open;
    agents = fixtureService();
    agents.deps.open = open;
  }
}, 12000);

test('native discovery and canvas share a private bridge while web owns its usual port', async () => {
  const app = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch(req) {
    return new URL(req.url).pathname === '/routes.json'
      ? Response.json({ routes: [{ name: 'home', pattern: '/' }] }) : new Response(null, { status: 404 });
  } });
  const url = app.url.origin;
  const web = new ElementBridge(url, bridgePort(url));
  const helper = startDiscoveryServer(0, null);
  try {
    expect(() => macPreviewProjects(['https://example.com'])).toThrow();
    const native = macPreviewProjects([url, url + '/']);
    expect(native.size).toBe(1);
    expect(native.get(url)).not.toBe(web.origin);
    const post = (path: string, body: unknown) => fetch(helper.url.origin + path, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
      signal: AbortSignal.timeout(3000),
    });
    const discovery = await (await post('/discover', { url })).json();
    expect(discovery.routes[0].route).toBe('/');
    expect(discovery.bridge).toBe(native.get(url));
    const stream = await post('/previews', [{ id: 'home', url: url + '/', width: 390, height: 844, auto: false }]);
    const reader = stream.body!.pipeThrough(new TextDecoderStream()).getReader();
    try {
      const { frames } = JSON.parse((await reader.read()).value!.slice('data: '.length));
      expect(new URL(frames[0].previewSource).origin).toBe(native.get(url));
    } finally { await reader.cancel(); }
  } finally {
    helper.stop(true);
    stopElementBridges();
    web.server.stop(true);
    app.stop(true);
  }
});

test('the native helper admits the launcher and rejects browser origins', async () => {
  const helper = startDiscoveryServer(0, null);
  try {
    const url = helper.url.origin + '/health';
    expect((await fetch(url)).ok).toBe(true);
    for (const origin of ['http://127.0.0.1:5273', 'http://localhost:5274', 'null']) {
      expect((await fetch(url, { headers: { origin } })).status).toBe(403);
    }
  } finally {
    helper.stop(true);
  }
});

test('Mac editor authenticates sources, reuses streams and persists each workspace', async () => {
  const root = await mkdtemp(resolve(tmpdir(), 'mac-data-service-'));
  let subscriptions = 0;
  const helper = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch(req) {
    if (new URL(req.url).pathname !== '/previews') return new Response(null, { status: 404 });
    subscriptions++;
    const body = [false, true].map(ready =>
      'data: ' + JSON.stringify({ frames: [{ id: 'preview', ready, height: 600 }] }) + '\n\n').join('');
    return new Response(body, { headers: { 'content-type': 'text/event-stream' } });
  } });
  let key = '';
  let screens = 0;
  try {
    for (const reopen of [false, true]) {
      const data = await startMacData(root, helper.url.origin);
      const url = data.origin + '/_studio/';
      const headers = { 'x-studio-session': data.token };
      const signal = AbortSignal.timeout(5000);
      const post = async (name: string, args: object) => {
        const response = await fetch(url + name, { method: 'POST', headers, body: JSON.stringify(args), signal });
        expect(response.status).toBe(200);
        return response.json();
      };
      try {
        expect((await fetch(url + 'changes')).status).toBe(403);
        expect((await fetch(url + 'changes', { headers: { ...headers, origin: helper.url.origin } })).status).toBe(403);
        const events = await fetch(url + 'changes', { headers, signal });
        const reader = events.body!.pipeThrough(new TextDecoderStream()).getReader();
        expect((await reader.read()).value).toBe('ready\n');
        expect((await fetch(url + 'changes', { headers })).status).toBe(409);
        expect((await fetch(url + 'edit', { method: 'POST' })).status).toBe(403);
        expect((await fetch(url + 'constructor', { headers, method: 'POST' })).status).toBe(404);
        const document = () => post('document', { since: 10, key });
        const doc = await document();
        if (reopen) {
          expect(doc.projectKey).toBe(key);
          expect(doc.groups.length).toBe(screens + 1);
          expect(doc.cameraX).toBe(14);
          expect(doc.cameraY).toBe(-9);
          expect(doc.cameraZoom).toBe(1.25);
          expect(doc.canUndo).toBe(false);
        } else {
          key = doc.projectKey;
          screens = doc.groups.length;
          const edit = (op: string) => post('edit', { timestamp: 12, op, value: '', id: '', y: 0, x: 0, key });
          const started = Date.now();
          await edit('screen');
          const history = await post('history', { key });
          const created = Date.parse(history.entries.at(-1).time);
          expect(created).toBeGreaterThanOrEqual(started);
          expect(created).toBeLessThanOrEqual(Date.now());
          expect((await document()).groups.length).toBe(screens + 1);
          await edit('undo');
          expect((await document()).groups.length).toBe(screens);
          await edit('redo');
          await post('camera', { next: '', zoom: 1.25, y: -9, x: 14, key });
          const sizes = () => post('previews', { requests: '[{"url":"http://127.0.0.1/"}]' });
          expect((await sizes()).loaded).toBe(0);
          expect((await reader.read()).value).toBe('previews\n');
          expect((await sizes()).loaded).toBe(1);
          expect(subscriptions).toBe(1);
        }
        await reader.cancel();
        // The listener owns the editor. Once disconnected, even requests
        // carrying the build token must not reach a detached session.
        let status = 0;
        for (let i = 0; i < 50 && status !== 409; i++) {
          await Bun.sleep(10);
          const result = await fetch(url + 'history', {
            method: 'POST', headers, body: JSON.stringify({ key }), signal,
          });
          status = result.status;
          await result.body?.cancel();
        }
        expect(status).toBe(409);
      } finally {
        data.stop();
      }
    }
  } finally {
    helper.stop(true);
  }
}, 12000);

test('Mac chat accepts only assistant replies supported by the pinned reader', async () => {
  const { replyFormatter } = await import('../mac-replies');
  const format = await replyFormatter();
  const missing = await replyFormatter(resolve(import.meta.dir, 'missing-reader.wasm'));
  const entries = [
    '**bold**\n\n- `code`', '[link](https://example.com)', '![photo](photo.jpg)',
    'é'.repeat(8192), 'é'.repeat(8193), '**a** b '.repeat(300), '',
  ].map(text => ({ kind: 'text', text }));
  entries.push({ kind: 'user', text: '**bold**' }, { kind: 'step', text: '**bold**' });
  const chat = { entries };
  const result = format(chat);
  expect(result.entries.map(e => !!e.replyRuns)).toEqual([true, false, false, true, false, false, false, false, false]);
  expect(JSON.parse(result.entries[0].replyRuns)).toContainEqual(expect.objectContaining({ text: 'bold', weight: 700 }));
  expect(JSON.parse(result.entries[0].replyRuns)).toContainEqual(expect.objectContaining({ text: 'code', mono: true }));
  expect(result.entries.map(e => e.text)).toEqual(entries.map(e => e.text));
  expect(missing(chat).entries.every(e => !e.replyRuns)).toBe(true);
  expect(entries[0]).not.toHaveProperty('replyRuns');
});

for (const rollback of [false, true]) test(`quit during two-file Apply waits for ${rollback ? 'rollback' : 'both writes and history'}`, async () => {
  const root = await mkdtemp(resolve(tmpdir(), 'mac-apply-'));
  const workspace = resolve(root, 'workspace');
  const files = ['app.contract', 'card.contract'];
  const before = 'component App\n  view\n    column gap=12\n      text "Hello"\n';
  const after = before.replace('gap=12', 'gap=24');
  const patches = files.map((file): DesignPatch => {
    const binding = { file, line: 3, col: 12, property: 'gap', sha256: digest(before), shared: false };
    const key = bindingKey(binding);
    return { key, binding, original: '12', value: '24', operation: null,
      preview: { key, site: 1, plan: 'fixture', property: 'gap', value: '24px', scope: 'site' } };
  });
  for (const file of files) await Bun.write(resolve(root, file), before);
  const texts = () => Promise.all(files.map(file => Bun.file(resolve(root, file)).text()));
  const first = Promise.withResolvers<void>(), resume = Promise.withResolvers<void>();
  let validated: string[] = [], replacements = 0;
  const apply = async (session: string) => {
    if (session !== 'fixture') throw Error('Wrong session');
    await applyDesignDraft(root, patches, async (_app, _file, _source, batch) => {
      validated = Object.keys(batch!);
    }, async (path, from, to) => {
      if (++replacements === 2 && rollback) throw Error('Second replacement failed');
      await replaceSource(path, from, to);
      if (replacements === 1) {
        first.resolve();
        await resume.promise;
      }
    });
    return { draftState: JSON.stringify({ patches: [] }), applied: true };
  };
  let key = '', origin = '';
  for (const reopen of [false, true]) {
    const helper = Bun.serve({ hostname: '127.0.0.1', port: 0, async fetch(req) {
      const body = await req.json();
      if (body.op === 'apply') {
        try { return Response.json({ ok: true, ...await apply(body.session) }); }
        catch { return Response.json({ ok: false }); }
      }
      return Response.json({ ok: true, session: 'fixture', draftState: body.op === 'edit' ? JSON.stringify({ patches }) : body.draftState });
    } });
    origin ||= helper.url.origin;
    try {
      const data = await startMacData(workspace, helper.url.origin, undefined, apply);
      const headers = { 'x-studio-session': data.token };
      const url = data.origin + '/_studio/';
      const events = await fetch(url + 'changes', { headers });
      const post = async (name: string, body: object) => (await fetch(url + name, {
        method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(5000),
      })).json();
      const design = (op: string) => post('design', { op, session: op === 'open' ? '' : 'fixture',
        url: origin, version: 0, row: '', value: key, timestamp: 1000 });
      try {
        key = (await post('document', { key, since: 10 })).projectKey;
        const opened = await design('open');
        expect(opened.ok).toBe(true);
        if (reopen) {
          expect(opened.draftFiles.map((f: any) => f.file)).toEqual(rollback ? files : []);
          const history = (await post('history', { key })).entries.filter((e: any) => e.kind === 'apply');
          expect(history).toHaveLength(rollback ? 0 : 1);
          if (!rollback) expect(history[0].changes).toHaveLength(2);
          break;
        }
        expect((await design('edit')).ok).toBe(true);
        const request = design('apply').catch(() => null);
        await Promise.race([first.promise, request.then(() => { throw Error('Apply ended before first replacement'); })]);
        expect(validated).toEqual(files);
        expect(await texts()).toEqual([after, before]);
        await events.body?.cancel();
        let drained = false;
        const stopping = data.stop().then(() => { drained = true; });
        helper.stop(true);
        await Bun.sleep(10);
        const premature = drained;
        resume.resolve();
        await Promise.all([stopping, request]);
        expect(premature).toBe(false);
        expect(await texts()).toEqual(rollback ? [before, before] : [after, after]);
      } finally {
        resume.resolve();
        await events.body?.cancel().catch(() => {});
        await data.stop();
      }
    } finally { helper.stop(true); }
  }
}, 12000);
