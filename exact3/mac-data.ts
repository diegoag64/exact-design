import { replyFormatter } from './mac-replies';
import { cp, mkdir, readFile, readdir, rename, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { dataSession } from './data-session';
import { metadata } from './validate';
import { designRequest } from '../tools/design-session';
import { agentService, type AgentService } from '../tools/agent-chat';

type Endpoint = { origin: string; token: string };

// Stage an app-private build. A native host has no serving origin and cannot
// use the browser worker. Preserve source arguments and add reply formatting only on Mac.
export async function stageMacData(app: string, endpoint: Endpoint) {
  const module = resolve(app, 'modules/studio-data');
  await cp(resolve(import.meta.dir, 'studio-data'), module, { recursive: true });
  const { origin, token } = endpoint;
  if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(origin) || !/^[a-f0-9-]+$/.test(token))
    throw Error('Invalid Studio data endpoint');
  await writeFile(resolve(module, 'macos/Session.swift'),
    `import Foundation\nlet studioChanges = URL(string: "${origin}/_studio/changes")!\nlet studioSession = "${token}"\n`);
  const manifest = resolve(app, 'app.json');
  const config = JSON.parse(await readFile(manifest, 'utf8'));
  config.packages ??= [];
  config.packages.push('local/studio-data');
  config.modules = config.modules.filter((tag: string) => tag !== 'studio-data');
  await writeFile(manifest, JSON.stringify(config));
  const file = resolve(app, 'app.contract');
  const source = await readFile(file, 'utf8');
  const expected = new Set(Object.keys(metadata(app, ['app.contract']).sources));
  const native = source.replace(/^  origin serving\n  url "\/_studio\/(\w+)"$/gm, (_, name) => {
    if (!expected.delete(name)) throw Error('Unexpected Studio source: ' + name);
    return `  url "${origin}/_studio/${name}"\n  header "X-Studio-Session" "${token}"`;
  }).replace('studio-data load=dataStarted message=dataChanged position="absolute" width=0 height=0',
    'studio-data(changed=dataChanged, position="absolute", width=0, height=0)');
  if (expected.size || !native.includes('studio-data(changed=dataChanged,'))
    throw Error('Cannot bind Studio data');
  await writeFile(file, 'use studio-data from "local/studio-data"\n' + native);
}

function diskStorage(root: string) {
  function path(key: string) {
    if (!/^app:\/data\/[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*(?:\.json)?$/.test(key))
      throw Error('Invalid workspace path');
    return resolve(root, key.slice('app:/data/'.length));
  }
  return { fs: {
    mkdir: (key: string) => mkdir(path(key), { recursive: true }),
    readdir: (key: string) => readdir(path(key)),
    readFile: (key: string) => readFile(path(key)),
    async atomicWriteFile(key: string, bytes: Uint8Array) {
      const file = path(key);
      const temp = file + '.' + randomUUID();
      await writeFile(temp, bytes, { flag: 'wx', mode: 0o600 });
      await rename(temp, file);
    },
  } };
}

// One private listener per launched editor. The control stream owns the
// session, including cancellation of helper subscriptions on unmount.
export async function startMacData(root: string, helper: string, agents = agentService,
  applyDesign: (session: string) => Promise<object> = session => designRequest({ op: 'apply', session })) {
  await mkdir(root, { recursive: true, mode: 0o700 });
  const storage = diskStorage(root);
  const formatReplies = await replyFormatter();
  const token = randomUUID();
  const { sources } = metadata(resolve(import.meta.dir, 'studio'), ['app.contract']);
  let active: { dispatch: ReturnType<typeof dataSession>; close: () => void } | undefined;
  // Apply and chat changes can still be writing source, drafts or Timeline
  // after the native client disconnects. Drain the complete service operation.
  const pending = new Set<Promise<unknown>>();
  const server = Bun.serve({
    hostname: '127.0.0.1', port: 0, idleTimeout: 150,
    async fetch(req) {
      const url = new URL(req.url);
      if (url.origin !== server.url.origin || req.headers.has('origin') ||
          req.headers.get('x-studio-session') !== token) return new Response(null, { status: 403 });
      if (req.method === 'GET' && url.pathname === '/_studio/changes') {
        if (active) return new Response(null, { status: 409 });
        const controller = new AbortController();
        const stream = new ReadableStream({
          start(output) {
            const send = (_: string, channel: string) => output.enqueue(channel + '\n');
            // Both services run in this process. Keep a writer for the originating
            // workspace so shutdown can record edits after the window closes.
            const sendChat = async (...args: Parameters<AgentService['action']>) => (await agents()).action(...args);
            const dispatch = dataSession({ storage, helper, sources, signal: controller.signal, send, sendChat, applyDesign });
            const heartbeat = setInterval(() => send('message', 'ping'), 15000);
            active = { dispatch, close() {
              clearInterval(heartbeat);
              controller.abort();
              active = undefined;
            } };
            send('message', 'ready');
          },
          cancel() { active?.close(); },
        });
        // URLSession otherwise buffers short lines to sniff the content type.
        return new Response(stream, { headers: {
          'content-type': 'text/plain', 'x-content-type-options': 'nosniff', 'cache-control': 'no-store',
        } });
      }
      const name = url.pathname.match(/^\/_studio\/(\w+)$/)?.[1];
      if (req.method !== 'POST' || !name || !Object.hasOwn(sources, name))
        return new Response(null, { status: 404 });
      const session = active;
      if (!session) return new Response(null, { status: 409 });
      try {
        const body = await req.json();
        if (active !== session) return new Response(null, { status: 409 });
        // The Mac host supplies elapsed time without a Unix epoch. Stamp
        // Timeline operations at receipt, before any queued work or rebuild.
        if (name === 'edit' || name === 'library' || name === 'design') body.timestamp = Date.now();
        const result = session.dispatch(name, body);
        if (name === 'chatAct' || name === 'chatRecord' || (name === 'design' && body?.op === 'apply')) {
          pending.add(result);
          const done = () => pending.delete(result);
          result.then(done, done);
        }
        const value = await result;
        return Response.json(name === 'chat' ? formatReplies(value) : value ?? null, { headers: { 'cache-control': 'no-store' } });
      } catch (error) {
        return new Response(null, { status: error instanceof Error && error.name === 'AbortError' ? 409 : 500 });
      }
    },
  });
  return { origin: server.url.origin, token, stop() { active?.close(); server.stop(true); return Promise.allSettled(pending); } };
}
