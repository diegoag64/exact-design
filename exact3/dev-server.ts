import { execFile } from 'node:child_process';
import { lstat, readFile, readdir, readlink, realpath } from 'node:fs/promises';
import { basename, resolve } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);

// The HTTP revision is a hint. Derive the folder from the same-user process
// listening on this exact loopback port, never from a response or manifest.
async function processFolder(pid: string, port: string) {
  const uid = process.getuid?.();
  if (uid === undefined) return;
  if (process.platform === 'darwin') {
    const lsof = async (...args: string[]) => (await run('/usr/sbin/lsof',
      ['-nP', '-a', '-p', pid, '-u', String(uid), ...args], { timeout: 2000 })).stdout;
    const listener = await lsof('-iTCP@127.0.0.1:' + port, '-sTCP:LISTEN', '-Fpcn');
    if (!listener.split('\n').includes('n127.0.0.1:' + port)) return;
    const files = await lsof('-d', 'cwd,txt', '-F0fn');
    const cwd = files.match(/fcwd\0n([^\0]+)\0/)?.[1];
    const exe = files.match(/ftxt\0n([^\0]+)\0/)?.[1];
    if (cwd && exe && basename(exe) === 'exact') return cwd;
  }
  if (process.platform === 'linux') {
    const proc = '/proc/' + pid;
    if ((await lstat(proc)).uid !== uid || basename(await readlink(proc + '/exe')) !== 'exact') return;
    const address = '0100007F:' + Number(port).toString(16).toUpperCase().padStart(4, '0');
    const socket = (await readFile('/proc/net/tcp', 'utf8')).split('\n')
      .map(line => line.trim().split(/\s+/)).find(cols => cols[1] === address && cols[3] === '0A');
    if (!socket) return;
    for (const fd of await readdir(proc + '/fd')) {
      if (await readlink(proc + '/fd/' + fd).catch(() => '') === 'socket:[' + socket[9] + ']')
        return readlink(proc + '/cwd');
    }
  }
}

async function devRevision(origin: string) {
  const url = new URL(origin);
  if (url.protocol !== 'http:' || !['127.0.0.1', 'localhost'].includes(url.hostname) || !url.port) return;
  const response = await fetch('http://127.0.0.1:' + url.port + '/__exact_dev/version',
    { redirect: 'error', signal: AbortSignal.timeout(1500) });
  if (!response.ok || !response.headers.get('content-type')?.startsWith('text/plain') ||
      Number(response.headers.get('content-length') ?? Infinity) > 64) {
    await response.body?.cancel();
    return;
  }
  const match = /^(\d{1,10})-(\d{10,16})-(\d{1,12})$/.exec(await response.text());
  if (!match) return;
  return { pid: match[1], run: match[1] + '-' + match[2], generation: match[3], port: url.port };
}

export async function devProject(origin: string) {
  try {
    const version = await devRevision(origin);
    if (!version) return;
    const cwd = await processFolder(version.pid, version.port);
    if (!cwd) return;
    const dir = await realpath(cwd);
    const run = resolve(dir, '.exact/dev-web/run-' + version.run);
    if (await realpath(run) !== run || !(await lstat(run)).isDirectory()) return;
    for (const file of ['app.contract', 'app.json'])
      if (!(await lstat(resolve(dir, file))).isFile()) return;
    const manifest = JSON.parse(await readFile(resolve(dir, 'app.json'), 'utf8'));
    return { ...version, dir, name: manifest.name || manifest.app?.name || basename(dir) };
  } catch {
    // Offline, unsupported host, or no permission to verify the owner.
    return;
  }
}

type Project = NonNullable<Awaited<ReturnType<typeof devProject>>>;
type Preview = (req: Request) => Promise<Response>;
export type DevSource = {
  run: string;
  name: string;
  verify: () => Promise<void>;
  preview: Preview;
};

// Coalesce requests from the canvas, onboarding and other tabs. A new run
// on the same port must get fresh compiler maps and a fresh editing session.
export function devConnections(
  publish: (origin: string, project: Project, source: DevSource) => Promise<Preview>,
  remove: (origin: string) => void,
) {
  const active = new Map<string, { project: Project; ready: Promise<Preview> }>();
  const pending = new Map<string, Promise<void>>();
  function forget(origin: string) {
    if (active.delete(origin)) remove(origin);
  }
  async function refresh(origin: string) {
    const project = await devProject(origin);
    const previous = active.get(origin);
    if (!project) {
      forget(origin);
      return;
    }
    const { run, dir, generation } = project;
    if (previous?.project.run === run && previous.project.dir === dir) {
      if (previous.project.generation === generation) return;
    } else {
      forget(origin);
    }
    const verify = async () => {
      const live = await devProject(origin);
      if (!live || live.run !== run || live.dir !== dir || active.get(origin)?.project.run !== run)
        throw Error('The Exact dev server stopped or changed. Reconnect before editing.');
    };
    const source: DevSource = {
      run, name: project.name, verify,
      async preview(req) {
        if (new URL(req.url).pathname === '/__dev/digest') {
          const version = await devRevision(origin).catch(() => undefined);
          if (version?.run !== run) {
            if (active.get(origin)?.project.run === run) forget(origin);
            return new Response('Disconnected', { status: 503 });
          }
          if (version.generation !== active.get(origin)?.project.generation) await connect(origin);
        }
        const entry = active.get(origin);
        if (entry?.project.run !== run) return new Response('Disconnected', { status: 503 });
        return (await entry.ready)(req);
      },
    };
    const ready = publish(origin, project, source);
    const entry = { project, ready };
    active.set(origin, entry);
    try {
      await ready;
    } catch (error) {
      // Keep the last good publication through a broken source edit. The
      // next generation will retry, but a replacement process cannot reuse it.
      if (active.get(origin) === entry) {
        if (previous?.project.run === run && previous.project.dir === dir)
          active.set(origin, { project, ready: previous.ready });
        else forget(origin);
      }
      console.warn('Could not attach Exact dev project:', error);
    }
  }
  function connect(origin: string) {
    let result = pending.get(origin);
    if (!result) {
      result = refresh(origin).finally(() => pending.delete(origin));
      pending.set(origin, result);
    }
    return result;
  }
  return connect;
}
