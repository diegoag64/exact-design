import { publishEmber, type Site } from './published-ember';
import { mkdtemp, cp, copyFile, rm, symlink, writeFile, unlink, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { randomUUID, createHash } from 'node:crypto';
import type { SourceChange } from '../tools/change-set';
import { resolve, basename } from 'node:path';
import { validatePresenter } from './session.js';
import { cli, matchesRevision, revision, sdk, target } from './sdk.mjs';
import { builds, digests } from '../tools/exact3-inspection';
import { readdirSync, existsSync, watch } from 'node:fs';
import { startDiscoveryServer } from '../tools/discovery-server';
const root = resolve(import.meta.dir, '..');
const bin = resolve(target, 'debug');
const built = await Bun.file(resolve(target, 'revision')).text().catch(() => '');
if (
  built !== revision || !matchesRevision(sdk) ||
  !['design-presenter', 'contract', 'exact'].every((name) => existsSync(resolve(bin, name)))
)
  throw Error('Run bun run setup:exact3 before starting Exact3.');
process.env.EXACT_ROOT = sdk;
process.env.EXACT_TS_TOOLS_DIR ||= resolve(target, 'ts-tools');
if (process.argv.includes('--publish-ember')) {
  const site = resolve(process.env.EMBER_SITE || '.exact/exact3-published/ember-' + randomUUID());
  const result = Bun.spawnSync(
    [cli, '--static-web', 'build', resolve(import.meta.dir, 'ember'), '--out', site],
    { stdout: 'inherit', stderr: 'inherit' },
  );
  if (result.success) console.log('Published Ember at ' + site);
  process.exit(result.exitCode);
}
// Keep both diagnostics visible even when the first app fails publication.
if (process.argv.includes('--check-web')) {
  let failed = false;
  for (const name of ['studio', 'ember']) {
    const check = Bun.spawnSync([cli, 'check', 'web', 'app.contract', '--json'], {
      cwd: resolve(import.meta.dir, name),
      stderr: 'inherit',
    });
    failed ||= !check.success;
    console.log(`${name} web publication: ${check.success ? 'ok' : 'failed'}`);
    const report = JSON.parse(check.stdout.toString());
    const groups = new Map<string, Set<string>>();
    for (const { severity, range, id, message } of report.findings) {
      if (severity !== 'error') continue;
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
const testing = process.argv.includes('--test');
if (testing) process.env.EXACT_DESIGN_TEST = '1';
const port = Number(process.env.DESIGN_PORT ?? (testing ? 5373 : 5273));
const helper = port + 2;
const buildOnly = process.argv.includes('--build');
const connected = process.argv.includes('--published');
const snapshots = new Map<string, Site>();
const publishedStudio = connected || process.argv.includes('--published-studio');
const publishStudio = process.argv.includes('--publish-studio') || (buildOnly && publishedStudio);
const previous = new Map<string, string>();
const contractFiles = (dir: string) =>
  readdirSync(dir).filter((f) => f.endsWith('.contract') && !f.endsWith('.test.contract'));
function project(dir: string, files = contractFiles(dir)) {
  const result = Bun.spawnSync([bin + '/design-presenter', ...files], {
    cwd: dir,
    env: { ...process.env, EXACT_ROOT: sdk },
    stderr: 'inherit',
  });
  if (!result.success) throw Error('The comparison preview cannot project this Contract.');
  const app = JSON.parse(result.stdout.toString());
  validatePresenter(app);
  return app;
}
async function compile(name: string, dir: string, stage = false) {
  const files = contractFiles(dir);
  const sources = [...files, 'app.forma', 'app.json'];
  if (name === 'ember') sources.push('app.ts');
  const before = await digests(dir, sources);
  // The driver writes fixed-name TypeScript sidecars beside the plan.
  const output = stage ? dir : resolve(root, '.exact/exact3-plans', String(process.pid), name);
  await mkdir(output, { recursive: true });
  const plan = resolve(output, 'app.plan');
  const proc = Bun.spawn(
    [bin + '/contract', 'build', 'app.contract', '--target', 'web', '--errors-only', '--map', '-o', plan],
    { cwd: dir, env: { ...process.env, EXACT_ROOT: sdk }, stderr: 'inherit', stdout: 'inherit' },
  );
  if (await proc.exited) throw Error(name + ' compilation failed');
  const app = project(dir, files);
  const map = await Bun.file(plan + '.map.json').json();
  app.digest = map.digest;
  app.testing = testing;
  app.sites = {};
  app.sharedSites = {};
  const rootComponent = name === 'ember' ? 'App' : 'Studio';
  const address = ({ file, line, col }: { file: string; line: number; col: number }) =>
    [basename(file), line, col].join(':');
  map.nodes.forEach((node: any, i: number) => {
    // Compiled-once bodies have a declaration but no caller chain. A nested
    // inline expansion can leave multiple sites at one address (exact3#1235).
    // Never choose an arbitrary edit target in that case.
    if (!node.chain.length && node.component !== rootComponent) {
      const key = address(node);
      app.sharedSites[key] = Object.hasOwn(app.sharedSites, key) ? null : i;
      return;
    }
    const key = [node, ...node.chain].map(address).join('/');
    app.sites[key] ??= i;
  });
  const forma = Bun.spawnSync([bin + '/contract', 'forma', 'ir', dir], {
    cwd: dir,
    env: { ...process.env, EXACT_ROOT: sdk },
    stderr: 'inherit',
  });
  if (!forma.success) throw Error(name + ' theme compilation failed');
  const ir = JSON.parse(forma.stdout.toString());
  app.tokens = Object.fromEntries(
    ir.tokens.map((t: { name: string; values: string[] }) => [t.name, t.values[0]]),
  );
  app.icons = Object.fromEntries(
    (ir.icons ?? [])
      .filter((i: { svg?: string }) => i.svg)
      .map((i: { name: string; svg: string }) => [i.name, i.svg]),
  );
  const after = await digests(dir, sources);
  if (JSON.stringify(before) !== JSON.stringify(after)) throw Error('Source changed during compilation.');
  app.version = createHash('sha256').update(JSON.stringify(after)).digest('hex');
  return { app, map, ir, after, plan };
}
// The comparison iframe uses the current route, shared board and a separately
// compiled copy of the Contract and theme. Drop it when chat releases the build.
async function build(name: string) {
  const dir = resolve(import.meta.dir, name);
  const { app, map, ir, after, plan } = await compile(name, dir);
  async function bundleJS(entry = name) {
    const bundle = await Bun.build({
      entrypoints: [resolve(import.meta.dir, entry + '.js')],
      target: 'browser',
      external: ['/studio-data.js', '/exact-pkg/clipboard/clipboard.mjs'],
      define: {
        STUDIO_GRANTS: JSON.stringify(manifest.grants ?? []),
        STUDIO_HELPER: JSON.stringify('http://127.0.0.1:' + helper),
        STUDIO_SOURCES: JSON.stringify(app.sources),
        STUDIO_PRESS: JSON.stringify({
          selected: app.tokens['surface.selected-pressed'],
          action: app.tokens['surface.action-pressed'],
          ink: app.tokens['ink.primary'],
        }),
      },
    });
    if (!bundle.success) throw new AggregateError(bundle.logs);
    return bundle.outputs[0];
  }

  const manifest = await Bun.file(dir + '/app.json').json();
  if (name === 'studio' && (publishedStudio || publishStudio)) {
    const temp = publishStudio ? null : await mkdtemp(resolve(tmpdir(), 'studio-release-'));
    const site = temp ? resolve(temp, 'site') :
      resolve(process.env.STUDIO_SITE || '.exact/exact3-published/studio-' + randomUUID());
    try {
      const proc = Bun.spawn([cli, '--static-web', 'build', dir, '--out', site], {
        stdout: 'inherit', stderr: 'inherit',
      });
      if (await proc.exited) throw Error('Studio publication failed');
      // The local data service and Markdown reader live at the worker's root.
      await Bun.write(resolve(site, 'studio-data.js'), await bundleJS('studio-data'));
      await copyFile(resolve(import.meta.dir, 'studio-worker.js'), resolve(site, 'studio-worker.js'));
      await copyFile(resolve(target, 'reader.wasm'), resolve(site, 'studio-reader.wasm'));
      if (publishStudio) {
        console.log('Published Studio at ' + site);
        process.exit(0);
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
        const index = pathname.endsWith('/') ? pathname + 'index.html' : pathname + '/index.html';
        const file = files.get(pathname) ?? files.get(index);
        if (!file) return new Response('Not found', { status: 404 });
        return new Response(file, { headers: { 'content-security-policy': "frame-ancestors 'self'" } });
      };
    } finally {
      if (temp) await rm(temp, { recursive: true, force: true });
    }
  }
  const published = connected && name === 'ember' ? await publishEmber(dir, { app, after }) : null;
  let css = published ? '' : await Bun.file(resolve(import.meta.dir, 'base.css')).text();
  if (!published && name === 'ember') css += await Bun.file(resolve(dir, 'modules/web/ember.css')).text();
  const html =
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"><title>' +
    manifest.name.replaceAll('&', '&amp;').replaceAll('<', '&lt;') +
    '</title><link rel="stylesheet" href="/base.css"></head><body><div id="exact-root"></div><script type="module" src="/main.js"></script></body></html>';
  const routes = app.routes.map((r: any) => ({ name: r.name, pattern: r.path }));
  const assets = new Set<string>(Object.values(app.icons));
  for (const asset of assets) {
    if (
      asset.startsWith('/') ||
      !/^[\w./-]+$/.test(asset) ||
      asset.split('/').includes('..') ||
      !existsSync(resolve(dir, 'assets', asset))
    )
      throw Error('Invalid icon path ' + asset);
  }
  const data = published ? '' : JSON.stringify(app);
  async function hold(changes?: SourceChange[]) {
    const id = randomUUID().replaceAll('-', '');
    if (!changes) {
      if (published) snapshots.set(id, published);
      else previous.set(id, data);
    } else {
      const temp = await mkdtemp(resolve(tmpdir(), 'exact3-compare-'));
      try {
        if (published) {
          for (const folder of ['assets', 'modules'])
            await cp(resolve(dir, folder), resolve(temp, folder), { recursive: true });
        } else await symlink(resolve(dir, 'assets'), resolve(temp, 'assets'), 'dir');
        for (const file of Object.keys(after)) await copyFile(resolve(dir, file), resolve(temp, file));
        for (const change of changes) {
          if (basename(change.file) !== change.file || !change.file.match(/\.(contract|forma)$/))
            throw Error('Only Contract and Forma comparisons are supported.');
          const path = resolve(temp, change.file);
          if (change.after === null) await unlink(path);
          else await writeFile(path, change.after);
        }
        const staged = await compile(name, temp, true);
        if (published) snapshots.set(id, await publishEmber(temp, staged));
        else previous.set(id, JSON.stringify(staged.app));
      } finally {
        await rm(temp, { recursive: true, force: true });
      }
    }
    return {
      id,
      release() {
        previous.delete(id);
        snapshots.delete(id);
      },
    };
  }
  const origin = 'http://127.0.0.1:' + (name === 'studio' ? port : port + 1);
  const bundle = published ? null : await bundleJS();
  const files = testing && name === 'studio'
    ? await (await import('./tests/studio-site')).studioSite(dir, cli)
    : new Map<string, Blob>();
  if (name === 'studio') {
    files.set('/exact-pkg/clipboard/clipboard.mjs', Bun.file(resolve(sdk, 'modules/packages/clipboard/web/clipboard.mjs')));
    files.set('/studio-reader.wasm', Bun.file(resolve(target, 'reader.wasm')));
    files.set('/studio-data.js', await bundleJS('studio-data'));
    files.set('/studio-worker.js', Bun.file(resolve(import.meta.dir, 'studio-worker.js')));
  }
  if (name === 'ember') {
    builds.set(origin, {
      dir, map, files: after, compiler: bin + '/contract', sdk, ir, hold, published: !!published,
      async validate(stage) {
        project(stage);
        if (!published) return;
        const check = Bun.spawn([cli, 'check', 'web', 'app.contract', '--json'], {
          cwd: stage, stdout: 'pipe', stderr: 'inherit',
        });
        const report = await new Response(check.stdout).json();
        if (await check.exited)
          throw Error(report.findings.find((item: any) => item.severity === 'error')?.message ?? 'Web publication refused');
      },
    });
  }
  if (buildOnly && bundle) {
    const out = resolve(root, '.exact/exact3-web', name);
    await mkdir(out, { recursive: true });
    for (const [path, file] of files) await Bun.write(out + path, file);
    for (const file of assets) {
      const target = resolve(out, 'assets', file);
      await mkdir(resolve(target, '..'), { recursive: true });
      await copyFile(resolve(dir, 'assets', file), target);
    }
    await Promise.all([
      Bun.write(resolve(out, 'main.js'), bundle),
      Bun.write(resolve(out, 'contract.json'), data),
      Bun.write(resolve(out, 'index.html'), html),
      Bun.write(resolve(out, 'base.css'), css),
      copyFile(plan, resolve(out, 'app.plan')),
      copyFile(plan + '.map.json', resolve(out, 'app.plan.map.json')),
    ]);
  }
  return async function serve(req: Request) {
    const url = new URL(req.url);
    const path = url.pathname;
    if (url.origin !== origin) return new Response('Forbidden', { status: 403 });
    if (files.has(path)) return new Response(files.get(path));
    const saved =
      name === 'ember' && path.match(/^\/\.exact\/gen\/([a-f0-9]{32})\/(index\.html|contract\.json)$/);
    if (saved && previous.has(saved[1])) {
      if (saved[2] === 'contract.json')
        return new Response(previous.get(saved[1]), { headers: { 'content-type': 'application/json' } });
      return new Response(html.replace('<html ', '<html data-before="' + saved[1] + '" '), {
        headers: { 'content-type': 'text/html' },
      });
    }
    if (path === '/__dev/inspect.js') return new Response(Bun.file(resolve(import.meta.dir, 'inspect.js')));
    if (path === '/__dev/digest')
      return new Response(app.version, { headers: { 'cache-control': 'no-store' } });
    if (path.endsWith('/dev-inspect.json'))
      return Response.json({
        plan: app.digest,
        tokens: Object.fromEntries(Object.entries(app.tokens).map(([k, v]) => [k, [v]])),
      });
    if (path === '/routes.json') return Response.json({ routes });
    if (path === '/manifest.json') return Response.json(manifest);
    if (published) {
      if (path === '/__dev/preview.js') return new Response(Bun.file(resolve(import.meta.dir, 'published-preview.js')));
      const id = url.searchParams.get('__ed_before');
      const site = id === null ? published : snapshots.get(id);
      const index = path.endsWith('/') ? path + 'index.html' : path + '/index.html';
      let file = site?.get(path) ?? site?.get(index);
      // SDK data modules have content-addressed URLs. A held page can
      // still import its own module after the active app.ts changes.
      if (!file && id === null && path.startsWith('/assets/')) {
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
    }
    if (path === '/contract.json')
      return new Response(data, { headers: { 'content-type': 'application/json' } });
    if (path === '/base.css') return new Response(css, { headers: { 'content-type': 'text/css' } });
    if (path === '/main.js') return new Response(bundle);
    if (path.startsWith('/assets/') && assets.has(path.slice(8))) return new Response(Bun.file(dir + path));
    if (routes.some((r: any) => r.pattern === path))
      return new Response(html, {
        headers: {
          'content-type': 'text/html',
          'content-security-policy': "frame-ancestors 'self' http://127.0.0.1:" + port,
        },
      });
    return new Response('Not found', { status: 404 });
  };
}
if (publishStudio) await build('studio');
const [studio, ember] = await Promise.all(['studio', 'ember'].map(build));
if (!buildOnly) {
  const service = startDiscoveryServer(helper, port);
  const servers = [service];
  for (const [index, initial] of [studio, ember].entries()) {
    const name = index ? 'ember' : 'studio';
    let current = initial,
      queue = Promise.resolve(),
      timer;
    servers.push(Bun.serve({ hostname: '127.0.0.1', port: port + index, fetch: (req) => current(req) }));
    if (testing) continue;
    watch(resolve(import.meta.dir, name), (_, file) => {
      if (!file || !(file === 'app.ts' || file.match(/\.(contract|forma|json)$/))) return;
      clearTimeout(timer);
      timer = setTimeout(() => {
        queue = queue
          .then(async () => {
            current = await build(name);
          })
          .catch(console.error);
      }, 150);
    });
  }
  if (testing) {
    const charts = await (await import('./edit-test')).checkEditing(builds.get('http://127.0.0.1:' + (port + 1))!);
    const fixture = (await import('../tools/discovery-fixture')).startDiscoveryFixture(0);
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
      { env: { ...process.env, EXACT_ROOT: sdk, PUBLISHED_PAIR: connected ? '1' : '', SHARED_CHART_BUILD: charts.id }, stdout: 'inherit', stderr: 'inherit' },
    );
    const code = await child.exited;
    charts.release();
    for (const server of [...servers, fixture, manual]) server.stop(true);
    process.exit(code);
  }
  console.log(
    'http://127.0.0.1:' +
      port +
      '/?connect=http://127.0.0.1:' +
      (port + 1) +
      '&name=Ember&viewports=Core&show=Today,Welcome,Onboarding%20Goal',
  );
}
