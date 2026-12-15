import { expect, test } from 'bun:test';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { previewMode, previewProjects, previewRegistry, publishPreviewPolicy } from '../builtin-previews';
import { bridgeFor, stopElementBridges } from '../../tools/element-bridge';
import { projectUrl } from '../../studio/project';
import { samePreviewVisit } from '../runtime-previews.js';

test('development and tests discover by default, publications and explicit lists stay fixed', () => {
  for (const args of [[], ['--test'], ['--discover-previews'], ['--preview-project=http://localhost:5174']])
    expect(previewMode(args)).toBe('discover');
  for (const flag of ['--builtin-previews', '--check-web', '--build', '--publish-studio', '--publish-ember'])
    expect(previewMode([flag])).toBe('fixed');
  expect(previewMode(['--module-previews'])).toBe('module');
  for (const flag of ['--builtin-previews', '--discover-previews', '--preview-project=http://localhost:5174'])
    expect(() => previewMode(['--module-previews', flag])).toThrow();
  expect(() => previewMode(['--build', '--discover-previews'])).toThrow();
});

test('a late preview registration follows the saved workspace but never a switch', () => {
  const root = new URL('http://127.0.0.1:5273/');
  const saved = root.href + '?project=saved';
  expect(samePreviewVisit(root, saved, 'saved')).toBe(true);
  expect(samePreviewVisit(root, saved + '&layout=collage', 'saved')).toBe(true);
  expect(samePreviewVisit(root, saved + '&layout=collage', 'other')).toBe(false);
  expect(samePreviewVisit(root, saved + '&layout=unknown', 'saved')).toBe(false);
  expect(samePreviewVisit(root, saved + '&layout=collage&connect=other', 'saved')).toBe(false);
  expect(samePreviewVisit(new URL('?layout=collage', root), saved + '&layout=collage', 'saved')).toBe(true);
  expect(samePreviewVisit(root, saved, 'other')).toBe(false);
  expect(samePreviewVisit(root, saved, false)).toBe(false);
  expect(samePreviewVisit(root, root.href + 'setup', 'saved')).toBe(false);
  expect(samePreviewVisit(new URL(saved), root.href, 'saved')).toBe(false);
});

const ember = 'http://127.0.0.1:5274';
const other = 'http://localhost:5174';

for (const address of ['http://localhost:80', 'http://127.0.0.1:06981']) {
  test(`onboarding and canvas reuse the declared bridge for ${address}`, () => {
    const origin = new URL(address).origin;
    const projects = previewProjects([ember, address], 5273);
    try {
      const onboarding = bridgeFor(projectUrl(address));
      expect(onboarding.origin).toBe(projects.get(origin));
      expect(onboarding.target).toBe(origin);
      expect(bridgeFor(origin)).toBe(onboarding);
    } finally {
      stopElementBridges();
    }
  });
}

test('preview projects are distinct local apps with private bridge ports', () => {
  const projects = previewProjects([ember, other, other + '/'], 5273);
  expect(projects.size).toBe(2);
  expect(new Set(projects.values()).size).toBe(2);
  for (const invalid of [
    'http://example.org', 'https://localhost:5174', 'http://user@localhost:5174',
    other + '/app', other + '?test', 'http://localhost:5273', 'http://127.0.0.1:5275',
    'http://localhost:5274', projects.get(ember)!,
  ]) expect(() => previewProjects([ember, invalid], 5273)).toThrow();
});

test('multi-project publication requires matching SDK and CSP declarations on every page', async () => {
  const site = await mkdtemp(join(tmpdir(), 'preview-policy-'));
  const projects = previewProjects([ember, other], 5273);
  const first = projects.get(ember)!;
  const html = (list: string) => '<meta http-equiv="Content-Security-Policy" content="frame-src ' + list +
    '"><script type="module" src="/exact-preview.mjs" data-preview-origins="' + list + '"></script>';
  const home = join(site, 'index.html'), missing = join(site, '404.html');
  try {
    await writeFile(home, html(first));
    for (const bad of ['', html(first).replace(first, '*'), html(first) + html(first)]) {
      await writeFile(missing, bad);
      await expect(publishPreviewPolicy(site, projects)).rejects.toThrow('Unexpected Exact3');
      expect(await readFile(home, 'utf8')).toBe(html(first));
    }
    await writeFile(missing, html(first));
    await publishPreviewPolicy(site, projects);
    for (const page of [home, missing])
      expect(await readFile(page, 'utf8')).toBe(html([...projects.values()].join(' ')));
  } finally {
    await rm(site, { recursive: true, force: true });
  }
});

test('discovery admits only Studio requests for local projects with readable routes', async () => {
  const registry = previewRegistry(previewProjects([ember], 5273), 5273);
  const studio = 'http://127.0.0.1:5273';
  const request = (project: string, origin = studio) => registry.register(new Request(studio + '/_preview-project', {
    method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify({ project }),
  }));
  let reads = 0;
  const app = Bun.serve({
    hostname: '127.0.0.1', port: 0,
    fetch(req) {
      if (new URL(req.url).pathname !== '/routes.json') return new Response(null, { status: 404 });
      reads++;
      return reads === 1 ? new Response('not a manifest') : Response.json({ routes: [{ name: 'home', pattern: '/' }] });
    },
  });
  const first = previewProjects([ember], 5273).get(ember)!;
  const original = new Blob(['<meta http-equiv="Content-Security-Policy" content="frame-src ' + first +
    '"><script type="module" src="/exact-preview.mjs" data-preview-origins="' + first + '"></script>']);
  try {
    expect((await request(app.url.origin, ember)).status).toBe(403);
    for (const bad of [studio, 'http://127.0.0.1:5275', 'http://example.org', app.url.origin + '/app'])
      expect((await request(bad)).status).toBe(400);
    expect(reads).toBe(0);
    expect((await request(app.url.origin)).status).toBe(400);
    expect(await registry.document(original)).toBe(original);
    const replies = await Promise.all([request(app.url.origin), request(app.url.origin)]);
    const bridge = bridgeFor(app.url.origin);
    for (const reply of replies) expect(await reply.json()).toEqual({ bridge: bridge.origin });
    expect(bridge.previewEditor).toBe(studio);
    const updated = await (await registry.document(original)).text();
    expect(updated).toBe((await original.text()).replaceAll(first, first + ' ' + bridge.origin));
    expect(await previewRegistry(previewProjects([ember], 5273), 5273).document(original)).toBe(original);
  } finally {
    app.stop(true);
    stopElementBridges();
  }
});
