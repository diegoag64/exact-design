import { previewMode, previewRegistry, previewProjects, stagePreviews } from './builtin-previews';
import { bridgeFor } from '../tools/element-bridge';
import { publishProject, type Site } from './published-project';
import { devConnections, type DevSource } from './dev-server';
import { localProjects } from './projects';
import { mkdtemp, realpath, cp, copyFile, rm, writeFile, unlink, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import type { SourceChange } from '../tools/change-set';
import { resolve, basename } from 'node:path';
import { cli, matchesRevision, revision, sdk, target } from './sdk.mjs';
import { copyInputs, inputs, watchInputs } from './inputs';
import { blocksPublication, metadata } from './validate';
import { builds, projectMap } from '../tools/exact3-inspection';
import { rmSync, existsSync } from 'node:fs';
import { startDiscoveryServer } from '../tools/discovery-server';
const root = resolve(import.meta.dir, '..');
const bin = resolve(target, 'debug');
const built = await Bun.file(resolve(target, 'revision')).text().catch(() => '');
if (
  built !== revision || !matchesRevision(sdk) ||
  !['design-metadata', 'contract', 'exact'].every((name) => existsSync(resolve(bin, name)))
)
  throw Error('Run bun run setup:exact3 before starting Exact3.');
// Pass process.env explicitly to Bun subprocesses so they receive these
// runtime overrides, including the signature tools for web publication.
process.env.EXACT_ROOT = sdk;
process.env.EXACT_TS_TOOLS_DIR ||= resolve(target, 'ts-tools');
const mac = process.argv[2] === '--dev-macos' || process.argv[2] === '--test-macos';
const folders = process.argv.slice(2).filter(arg => arg.startsWith('--project=')).map(arg => arg.slice('--project='.length));
if (process.argv.includes('--project')) throw Error('Use --project=/path/to/app');
if (folders.length && process.argv.some(arg => /^--(test|chat-check|build|check|publish)/.test(arg)))
  throw Error('--project is for development only. Tests always use disposable projects.');
const buildMac = process.argv[2] === '--build-macos';
if (buildMac || process.argv[2] === '--check-macos') {
  const { stageMacData } = await import('./mac-data');
  const { stageMacStudio } = await import('./mac-previews');
  const dir = await mkdtemp(resolve(tmpdir(), 'studio-mac-check-'));
  const cwd = resolve(dir, 'studio');
  try {
    await stageMacStudio(resolve(import.meta.dir, 'studio'), cwd, previewProjects(['http://127.0.0.1:5274'], 5273));
    // Verification builds never connect to a running workspace.
    await stageMacData(cwd, { origin: 'http://127.0.0.1:1', token: randomUUID() });
    const args = buildMac
      ? ['build', 'macos', '--out', await mkdtemp(resolve(tmpdir(), 'studio-mac-build-'))]
      : ['check', 'macos', 'app.contract', ...process.argv.slice(3)];
    const result = Bun.spawnSync([cli, ...args], {
      cwd, env: { ...process.env, CARGO_TARGET_DIR: target, CARGO_PROFILE_DEV_DEBUG: '0' },
      stdout: 'inherit', stderr: 'inherit',
    });
    if (result.error) throw result.error;
    process.exitCode = result.exitCode;
  } finally {
    await rm(dir, { recursive: true });
  }
  process.exit(process.exitCode);
}
const testing = process.argv.includes('--test');
const chatCheck = process.argv.includes('--chat-check');
const provider = process.argv[3];
if (chatCheck && (process.argv[2] !== '--chat-check' || process.argv.length !== 4 ||
    !['fixture', 'codex', 'claude'].includes(provider) || process.env.EXACT_DESIGN_TEST === '1'))
  throw Error('Use bun run test:exact3:chat <fixture|codex|claude> without EXACT_DESIGN_TEST.');
if (testing) process.env.EXACT_DESIGN_TEST = '1';
const port = Number(process.env.DESIGN_PORT ?? (chatCheck ? 5473 : testing ? 5373 : mac ? 5573 : 5273));
const helper = port + 2;
const mode = previewMode(process.argv.slice(2));
const discover = mode === 'discover';
const paired = mode !== 'module';
const project = 'http://127.0.0.1:' + (port + 1);
const extras = process.argv.filter(arg => arg.startsWith('--preview-project=')).map(arg => arg.slice('--preview-project='.length));
if (process.argv.includes('--preview-project'))
  throw Error('Use --builtin-previews --preview-project=http://127.0.0.1:5174');
const fixture = testing ? (await import('../tools/discovery-fixture')).startDiscoveryFixture(0) : null;
// A project without a manifest needs an explicit launch declaration.
const declared = testing && discover ? Bun.serve({
  hostname: '127.0.0.1', port: 0,
  fetch: req => new URL(req.url).pathname === '/manual'
    ? new Response('<!doctype html><title>Manual</title><p>Manual preview</p>', { headers: { 'content-type': 'text/html' } })
    : new Response('No manifest', { status: 404 }),
}) : null;
if (declared) extras.push(declared.url.origin);
// Contract scenarios switch this fixture's mode in place. Register it before
// the first scenario so filtered runs never reload mid-step for discovery.
// Runtime discovery tests use a separate, undeclared server below.
if (fixture) extras.push(fixture.url.origin);

const buildOnly = process.argv.includes('--build');
// Browser tests use the real Apply path and file watcher. Only the private
// copy is ever registered with the test helper, including on rebuilds.
const testEmber = testing || chatCheck ? await realpath(await mkdtemp(resolve(tmpdir(), 'design-test-ember-'))) : undefined;
if (testEmber) {
  process.on('exit', () => rmSync(testEmber, { recursive: true, force: true }));
  await cp(resolve(import.meta.dir, 'ember'), testEmber, {
    recursive: true, dereference: true, filter: path => basename(path) !== '.exact',
  });
}
const defaults = mac ? [] : [testEmber ?? resolve(import.meta.dir, 'ember')];
const apps = await localProjects(folders.length ? folders : defaults, port);
const origins = apps.map(app => app.origin);
const projects = paired && !mac ? previewProjects([...origins, ...extras], port) : new Map<string, string>();

const byKey = new Map<string, { dir: string; origin: string; snapshots: Map<string, Site> }>(
  apps.map(app => [app.key, { ...app, snapshots: new Map() }]),
);
const outputRoot = resolve('.exact/exact3-web', randomUUID());
if (buildOnly || process.argv.includes('--publish-ember')) {
  const site = buildOnly ? resolve(outputRoot, 'ember') :
    resolve(process.env.EMBER_SITE || '.exact/exact3-published/ember-' + randomUUID());
  const result = Bun.spawnSync(
    [cli, '--static-web', 'build', resolve(import.meta.dir, 'ember'), '--out', site],
    { env: process.env, stdout: 'inherit', stderr: 'inherit' },
  );
  if (result.success) console.log('Published Ember at ' + site);
  if (!buildOnly || !result.success) process.exit(result.exitCode);
}
// Keep both diagnostics visible even when the first app fails publication.
if (process.argv.includes('--check-web')) {
  let failed = false;
  for (const name of ['studio', 'ember']) {
    const check = await withSource(name, cwd =>
      Bun.spawnSync([cli, 'check', 'web', 'app.contract', '--json'], { cwd, env: process.env, stderr: 'inherit' }));
    const problems = JSON.parse(check.stdout.toString()).findings.filter(blocksPublication);
    const ok = check.success && !problems.length;
    failed ||= !ok;
    console.log(`${name} web publication: ${ok ? 'ok' : 'failed'}`);
    const groups = new Map<string, Set<string>>();
    for (const { range, id, message } of problems) {
      const key = `[${id}] ${message}`;
      if (!groups.has(key)) groups.set(key, new Set());
      if (range) groups.get(key)!.add(`${range.file}:${range.line}:${range.column}`);
    }
    for (const [message, sites] of groups) {
      console.error('  ' + message);
      if (sites.size) console.error('    ' + [...sites].join(', '));
    }
  }
  process.exit(failed ? 1 : 0);
}
const publishStudio = process.argv.includes('--publish-studio') || buildOnly;
async function compile(name: string, dir: string, stage = false) {
  const before = await inputs(dir);
  const sources = Object.keys(before.files).filter(path =>
    !path.includes('/') && (/\.(contract|forma)$/.test(path) || path === 'app.json' || path === 'app.ts'));
  const files = sources.filter(path => path.endsWith('.contract'));
  // The driver writes fixed-name TypeScript sidecars beside the plan.
  const output = stage ? dir : resolve(root, '.exact/exact3-plans', String(process.pid), name);
  await mkdir(output, { recursive: true });
  const plan = resolve(output, 'app.plan');
  const proc = Bun.spawn(
    [bin + '/contract', 'build', 'app.contract', '--target', 'web', '--errors-only', '--map', '-o', plan],
    { cwd: dir, env: { ...process.env, EXACT_ROOT: sdk }, stderr: 'inherit', stdout: 'inherit' },
  );
  if (await proc.exited) throw Error(name + ' compilation failed');
  const app = metadata(dir, files);
  const map = projectMap(await Bun.file(plan + '.map.json').json(), dir, files);
  app.digest = map.digest;
  const manifest = await Bun.file(resolve(dir, 'app.json')).json();
  let ir = { tokens: [] };
  if (manifest.forma || existsSync(resolve(dir, 'app.forma'))) {
    const forma = Bun.spawnSync([bin + '/contract', 'forma', 'ir', dir], {
      cwd: dir,
      env: { ...process.env, EXACT_ROOT: sdk },
      stderr: 'inherit',
    });
    if (!forma.success) throw Error(name + ' theme compilation failed');
    ir = JSON.parse(forma.stdout.toString());
  }
  app.tokens = Object.fromEntries(
    ir.tokens.map((t: { name: string; values: string[] }) => [t.name, t.values[0]]),
  );
  if (before.version !== (await inputs(dir)).version) throw Error('Source changed during compilation.');
  app.version = before.version;
  const after = Object.fromEntries(sources.map(path => [path, before.files[path]]));
  return { app, map, ir, after };
}
async function withSource<T>(name: string, run: (dir: string) => T | Promise<T>): Promise<T> {
  const dir = byKey.get(name)?.dir ?? resolve(import.meta.dir, name);
  if (name !== 'studio') return run(dir);
  const temp = await mkdtemp(resolve(tmpdir(), 'studio-previews-'));
  try {
    return await run(await stagePreviews(dir, temp, projects));
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}

function build(name: string) {
  return withSource(name, dir => publish(name, dir));
}

async function publish(name: string, dir: string, dev?: DevSource) {
  const { app, map, ir, after } = await compile(name, dir);
  async function bundleData() {
    const bundle = await Bun.build({
      entrypoints: [resolve(import.meta.dir, 'studio-data.js')],
      target: 'browser',
      external: ['/studio-data.js', '/exact-pkg/clipboard/clipboard.mjs'],
      define: {
        STUDIO_DISCOVER: JSON.stringify(discover),
        STUDIO_HELPER: JSON.stringify('http://127.0.0.1:' + helper),
        STUDIO_SOURCES: JSON.stringify(app.sources),
        STUDIO_COLORS: JSON.stringify({
          accent: app.tokens.accent,
          panel: app.tokens['surface.panel'],
          hover: app.tokens['surface.hover'],
          wash: app.tokens['surface.hover-wash'],
          edge: app.tokens['line.hover'],
          pressed: app.tokens['surface.pressed'],
          menu: app.tokens['surface.selected'],
          selected: app.tokens['surface.selected-pressed'],
          action: app.tokens['surface.action-pressed'],
          ink: app.tokens['ink.primary'],
        }),
      },
    });
    if (!bundle.success) throw new AggregateError(bundle.logs);
    return bundle.outputs[0];
  }

  if (name === 'studio') {
    const temp = publishStudio ? null : await mkdtemp(resolve(tmpdir(), 'studio-release-'));
    const site = temp ? resolve(temp, 'site') : buildOnly ? resolve(outputRoot, 'studio') :
      resolve(process.env.STUDIO_SITE || '.exact/exact3-published/studio-' + randomUUID());
    try {
      const source = testing && temp ? await (await import('./tests/studio-probes.mjs')).probeStudio(dir, temp) : dir;
      const proc = Bun.spawn([cli, '--static-web', 'build', source, '--out', site], {
        env: process.env, stdout: 'inherit', stderr: 'inherit',
      });
      if (await proc.exited) throw Error('Studio publication failed');
      // The local data service and Markdown reader live at the worker's root.
      await Bun.write(resolve(site, 'studio-data.js'), await bundleData());
      await copyFile(resolve(import.meta.dir, 'studio-worker.js'), resolve(site, 'studio-worker.js'));
      await copyFile(resolve(target, 'reader.wasm'), resolve(site, 'studio-reader.wasm'));
      if (publishStudio) {
        console.log('Published Studio at ' + site);
        return;
      }
      const files = new Map<string, Blob>();
      for await (const path of new Bun.Glob('**/*').scan({ cwd: site, onlyFiles: true })) {
        const file = Bun.file(resolve(site, path));
        files.set('/' + path, new Blob([await file.bytes()], { type: file.type }));
      }
      if (testing) {
        const fixture = await (await import('./tests/studio-site')).studioSite(dir, cli);
        for (const [path, file] of fixture) files.set(path, file);
      }
      return async (req: Request) => {
        const { origin, pathname } = new URL(req.url);
        if (origin !== 'http://127.0.0.1:' + port) return new Response('Forbidden', { status: 403 });
        if (registry && pathname === '/_preview-project') return registry.register(req);
        const index = pathname.endsWith('/') ? pathname + 'index.html' : pathname + '/index.html';
        const file = files.get(pathname) ?? files.get(index);
        if (!file) return new Response('Not found', { status: 404 });
        const headers = { 'content-security-policy': "frame-ancestors 'self'" };
        if (registry && file.type.startsWith('text/html') && !pathname.startsWith('/data-test'))
          return new Response(await registry.document(file), { headers: { ...headers, 'cache-control': 'no-store' } });
        return new Response(file, { headers });
      };
    } finally {
      if (temp) await rm(temp, { recursive: true, force: true });
    }
  }
  const { origin, snapshots } = byKey.get(name)!;
  const manifest = await Bun.file(dir + '/app.json').json();
  const published = await publishProject(dir, { app });
  async function hold(changes?: SourceChange[]) {
    const id = randomUUID().replaceAll('-', '');
    if (!changes) {
      snapshots.set(id, published);
    } else {
      const temp = await mkdtemp(resolve(tmpdir(), 'exact3-compare-'));
      try {
        await copyInputs(dir, temp);
        for (const change of changes) {
          if (basename(change.file) !== change.file || !change.file.match(/\.(contract|forma)$/))
            throw Error('Only Contract and Forma comparisons are supported.');
          const path = resolve(temp, change.file);
          if (change.after === null) await unlink(path);
          else await writeFile(path, change.after);
        }
        const staged = await compile(name, temp, true);
        snapshots.set(id, await publishProject(temp, staged));
      } finally {
        await rm(temp, { recursive: true, force: true });
      }
    }
    return {
      id,
      release() {
        snapshots.delete(id);
      },
    };
  }
  await dev?.verify();
  builds.set(origin, {
    assetPaths(before) {
      const site = before ? snapshots.get(before) : published;
      return site ? [...site.keys()].filter(path => !path.endsWith('.html')) : [];
    },
    dev, dir, map, files: after, compiler: bin + '/contract', sdk, ir, hold,
  });
  return async function serve(req: Request) {
    const url = new URL(req.url);
    const path = url.pathname;
    if (url.origin !== origin) return new Response('Forbidden', { status: 403 });
    if (path === '/__dev/inspect.js') return new Response(Bun.file(resolve(import.meta.dir, 'inspect.js')));
    if (path === '/__dev/digest')
      return new Response(app.version, { headers: { 'cache-control': 'no-store' } });
    if (path.endsWith('/dev-inspect.json'))
      return Response.json({
        plan: app.digest,
        tokens: Object.fromEntries(Object.entries(app.tokens).map(([k, v]) => [k, [v]])),
      });
    if (path === '/routes.json') return Response.json({ routes: app.routes.length ? app.routes : [{ name: 'Home', pattern: '/' }] });
    if (path === '/manifest.json') return Response.json(manifest);
    if (path === '/__dev/preview.js') return new Response(Bun.file(resolve(import.meta.dir, 'published-preview.js')));
    const id = url.searchParams.get('__ed_before');
    const site = id === null ? published : snapshots.get(id);
    const index = path.endsWith('/') ? path + 'index.html' : path + '/index.html';
    let file = site?.get(path) ?? site?.get(index);
    // SDK data modules and regions have content-addressed URLs. A held page can
    // still load its own code after the active project changes.
    if (!file && id === null && (path.startsWith('/assets/') || path.startsWith('/regions/'))) {
      for (const snapshot of snapshots.values()) {
        file = snapshot.get(path);
        if (file) break;
      }
    }
    if (!file) return new Response('Not found', { status: 404 });
    return new Response(file, { headers: {
      'cache-control': 'no-store',
      'content-security-policy': "frame-ancestors 'self' http://127.0.0.1:" + port,
    } });
  };
}
function devKey(origin: string) {
  const url = new URL(origin);
  return 'dev-' + url.hostname + '-' + url.port;
}
const connectDev = devConnections(async (origin, project, dev) => {
  const key = devKey(origin);
  if (!byKey.has(key)) byKey.set(key, { dir: project.dir, origin, snapshots: new Map() });
  const serve = await publish(key, project.dir, dev);
  if (!serve) throw Error('Missing project preview');
  return serve;
}, origin => {
  builds.delete(origin);
  byKey.delete(devKey(origin));
});
const attach = async (origin: string) => {
  if (!origins.includes(origin)) await connectDev(origin);
};
const registry = discover && !mac ? previewRegistry(projects, port, attach) : null;
if (publishStudio) { await build('studio'); process.exit(0); }
function serve(name: string, dir: string, origin: string, initial: (req: Request) => Promise<Response>) {
  let current = initial;
  let state = 'ready';
  const server = Bun.serve({
    hostname: '127.0.0.1', port: Number(new URL(origin).port),
    fetch(req) {
      const url = new URL(req.url);
      if (url.origin === origin && name !== 'studio' && url.pathname === '/__dev/status')
        return Response.json({ state }, { headers: { 'cache-control': 'no-store' } });
      return current(req);
    },
  });
  if (testEmber && name === 'studio') return server;
  watchInputs(dir, async () => {
    state = 'building';
    try {
      const next = await build(name);
      if (next) current = next;
      state = 'ready';
    } catch (error) {
      state = 'failed';
      console.error(error);
    }
  });
  return server;
}
async function serveApps() {
  return Promise.all(apps.map(async app => {
    const initial = await build(app.key);
    if (!initial) throw Error('Missing development site for ' + app.dir);
    return serve(app.key, app.dir, app.origin, initial);
  }));
}
if (mac) {
  const { runMacWorkspace } = await import('./mac-workspace');
  if (process.argv.slice(3).some(arg => !/^--(preview-project|project)=/.test(arg)))
    throw Error('Use --project=/path/to/app or --preview-project=http://127.0.0.1:5174');
  await serveApps();
  for (const app of apps) console.log('Editable project:', app.origin, app.dir);
  await runMacWorkspace(process.argv[2] === '--test-macos', [...(apps.length ? origins : ['http://127.0.0.1:5274']), ...extras]);
  process.exit(0);
}
const [studio, appServers] = await Promise.all([build('studio'), serveApps()]);
if (!buildOnly) {
  if (paired) {
    for (const origin of projects.keys()) bridgeFor(origin).previewEditor = 'http://127.0.0.1:' + port;
    console.log(discover ? 'Discovering local previews. Initial projects:' : 'Fixed preview projects:', ...projects.keys());
    if (discover) console.log('For direct web URLs, restart with --module-previews.');
  }
  if (!studio) throw Error('Missing development site');
  const agents = chatCheck && testEmber
    ? await (await import('./tests/chat-service')).chatService(provider, project, testEmber)
    : undefined;
  const service = startDiscoveryServer(helper, port, agents, attach);
  const servers = [service, ...appServers, serve('studio', resolve(import.meta.dir, 'studio'), 'http://127.0.0.1:' + port, studio)];
  if (agents && testEmber) {
    try {
      const child = Bun.spawn(['node', resolve(import.meta.dir, 'tests/provider-chat.mjs'),
        'http://127.0.0.1:' + port, project, testEmber, provider],
        { env: { ...process.env, EXACT_ROOT: sdk }, stdout: 'inherit', stderr: 'inherit' });
      process.exitCode = await child.exited;
    } finally {
      agents.stop();
      for (const server of servers) server.stop(true);
    }
    process.exit(process.exitCode);
  }
  if (fixture) {
    const charts = await (await import('./edit-test')).checkEditing(builds.get('http://127.0.0.1:' + (port + 1))!);
    const extra = discover ? (await import('../tools/discovery-fixture')).startDiscoveryFixture(0) : null;
    const manual = Bun.serve({
      hostname: '127.0.0.1',
      port: 0,
      fetch: () => new Response('No manifest', { status: 404 }),
    });
    const child = Bun.spawn(
      [
        'node',
        resolve(import.meta.dir, 'test.mjs'),
        ...[port, port + 1, helper, fixture.port, manual.port].map((p) => 'http://127.0.0.1:' + p),
      ],
      { env: { ...process.env, EXACT_ROOT: sdk, TEST_EMBER_DIR: testEmber, SHARED_CHART_BUILD: charts.id, BUILTIN_PREVIEWS: paired ? '1' : '0',
        DISCOVERY_APP: extra?.url.origin ?? '', DECLARED_APP: declared?.url.origin ?? '' }, stdout: 'inherit', stderr: 'inherit' },
    );
    const code = await child.exited;
    extra?.stop(true);
    declared?.stop(true);
    charts.release();
    for (const server of [...servers, fixture, manual]) server.stop(true);
    process.exit(code);
  }
  let stopping = false;
  const shutdown = async () => {
    if (stopping) return;
    stopping = true;
    for (const server of servers) server.stop(true);
    await (await import('../tools/expo-sessions')).stopSimulators();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  for (const app of apps) {
    if (!folders.length) app.link.searchParams.set('show', 'Today,Welcome,Onboarding Goal');
    console.log('Editable project:', app.dir, app.link.href);
  }
}
