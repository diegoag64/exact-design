import { macIcons } from '../mac-icons';
import { macKeyframes } from '../mac-keyframes';
import { macControlStyles } from '../mac-controls';
import { expect, test } from 'bun:test';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { previewMode, previewProjects, previewRegistry, stagePreviews } from '../builtin-previews';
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

test('Studio declares every fixed preview origin in the SDK manifest', async () => {
  const temp = await mkdtemp(join(tmpdir(), 'preview-policy-'));
  const source = join(import.meta.dir, '../studio');
  try {
    for (const values of [[ember], [ember, other], []]) {
      const projects = previewProjects(values, 5273);
      const app = await stagePreviews(source, temp, projects);
      const config = JSON.parse(await readFile(join(app, 'app.json'), 'utf8'));
      const contract = await readFile(join(app, 'app.contract'), 'utf8');
      if (projects.size) {
        expect(config.web_previews).toEqual({ origins: [...projects.values()].sort() });
        expect(contract).toBe(await readFile(join(source, 'app.contract'), 'utf8'));
      } else {
        expect(config.web_previews).toBeUndefined();
        expect(contract).toContain('studio-frame');
      }
    }
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});

test('discovery admits only Studio requests for local projects with readable routes', async () => {
  const initial = previewProjects([ember, other], 5273);
  const registry = previewRegistry(initial, 5273);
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
  const list = [...initial.values()].sort().join(' ');
  const html = (origins: string) => '<meta http-equiv="Content-Security-Policy" content="frame-src ' + origins +
    '"><script type="module" src="/exact-preview.0123456789ab.mjs" data-preview-origins="' + origins + '"></script>';
  const original = new Blob([html(list)]);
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
    expect(updated).toBe(html([...initial.values(), bridge.origin].sort().join(' ')));
    for (const bad of ['', html('*'), html(list).replace(list, '*'), html(list) + html(list)])
      await expect(registry.document(new Blob([bad]))).rejects.toThrow('Unexpected Exact3 preview policy');
    expect(await previewRegistry(initial, 5273).document(original)).toBe(original);
  } finally {
    app.stop(true);
    stopElementBridges();
  }
});

test('Mac staging preserves press actions, resting fills and disabled styles', () => {
  const control = [
    '  button press=choose disabled=busy background-color="surface.selected":',
    '    :active:',
    '      background-color="surface.pressed"',
    '    :disabled:',
    '      opacity=0.35',
    '    text "Choose"',
  ];
  expect(macControlStyles(control.join('\n'))).toBe([control[0], '', '', ...control.slice(3)].join('\n'));
  for (const extra of ['      opacity=0.5', '\n      // additional state\n      scale=0.95']) {
    expect(() => macControlStyles([...control.slice(0, 3), extra].join('\n'))).toThrow('Unexpected Studio :active');
  }
});

test('Mac motion keeps existing fades and rejects changes to transform-only tracks', () => {
  const fade = 'keyframes veilOut:\n  to opacity=0 animation-timing-function="ease-in"';
  expect(macKeyframes(fade)).toBe(fade);
  expect(() => macKeyframes('keyframes chatSpin:\n  from rotate="0deg" opacity=0.2\n  to rotate="360deg"'))
    .toThrow('Unexpected Studio keyframes');
  expect(() => macKeyframes('keyframes chatIn:\n  from opacity=0 translate="0px 6px" scale=2'))
    .toThrow('Unexpected Studio keyframes');
});

test('Mac icons select literal Lucide paths with the same names and geometry as web', async () => {
  const icons = await macIcons();
  const webIcons = await readFile(join(import.meta.dir, '../studio/icons.contract'), 'utf8');
  const glyphs = [...webIcons.matchAll(/name == "([^"]+)" \? "([^"]+)"/g)];
  expect(glyphs.length).toBeGreaterThan(0);
  const branches = [...icons.matchAll(/(?:if|elif) glyph == "([^"]+)":\n        svg [^\n]+\n          path d="([^"]+)"/g)];
  expect(branches.map(([, name, d]) => [name, d])).toEqual(glyphs.map(([, name, d]) => [name, d]));
  expect(icons.match(/stroke="currentColor"/g)).toHaveLength(glyphs.length);
  expect(icons.match(/path d=/g)).toHaveLength(glyphs.length);
  expect(icons).toContain('column width=size height=size flex-shrink=0 aria-hidden=true pointer-events="none"');
});

test('the Mac copy binds all three previews and trusts only the selected bridge ports', async () => {
  const { stageMacStudio } = await import('../mac-previews');
  const dir = await mkdtemp(join(tmpdir(), 'mac-preview-policy-'));
  try {
    const source = join(import.meta.dir, '../studio');
    const app = join(dir, 'studio');
    const projects = previewProjects([ember, other], 5273);
    await stageMacStudio(source, app, projects);
    const read = (path: string) => readFile(join(app, path), 'utf8');
    const contract = await read('app.contract');
    const ui = await read('ui.contract');
    expect(await read('icons.contract')).toBe(await macIcons());
    for (const [file, staged] of [['app.contract', contract], ['ui.contract', ui]]) {
      const original = await readFile(join(source, file), 'utf8');
      expect(original).toContain(':active:');
      expect(staged).not.toContain(':active:');
      const controls = (text: string) => text.split('\n').filter(line => /\bpress=|:disabled:|aria-pressed=/.test(line)).map(line => line.trimStart());
      // ScreenLayer's button keeps its action while the host binds the radius directly.
      expect(controls(staged)).toEqual(controls(original.replace('data-layer-radius=`${n.radius}`', 'border-radius=n.radius')));
    }
    expect(contract).toContain('width="100%" justify-content="center" pointer-events="none" z-index=2:\n                  row class=FloatingBar pointer-events="auto":');
    expect(contract).toContain('right=16 bottom=(canvasWidth >= 800 ? 16 : 72)');
    expect(contract.match(/bottom=\(canvasWidth >= 800 \? 64 : 120\)/g)).toHaveLength(2);
    expect(contract).toMatch(/derive nativeFit = .* - \(canvasWidth >= 800 \? 64 : 120\)/);
    expect(contract.match(/project-preview\(/g)).toHaveLength(3);
    expect(contract).toContain('shown=onboardFrameShown');
    expect(contract).toContain('viewportWidth=width, viewportHeight=height');
    expect(contract).toContain('testId="canvas-preview"');
    expect(contract).not.toMatch(/^ +iframe /m);
    expect(contract).not.toContain('studio-marks');
    expect(contract).toContain('if snapping:');
    expect(contract).toContain('SnapGuides(targetsX=scene.snapX, targetsY=scene.snapY');
    const chat = await read('chat.contract');
    for (const [file, staged] of [['app.contract', contract], ['chat.contract', chat]]) {
      const original = await readFile(join(source, file), 'utf8');
      const animations = (text: string) => text.match(/^.*animation=.*$/gm);
      expect(animations(staged)).toEqual(animations(original));
      const tracks = (text: string) => text.match(/^keyframes .+:(?:\n  .+)*/gm)!;
      const expected = tracks(original).map(track => {
        if (/^keyframes (nativeSlide|nativeSpin|chatSpin):/.test(track))
          return track.split('\n')[0] + '\n  0% opacity=1\n  50% opacity=0.35\n  100% opacity=1';
        return track.replace(/ translate="[^"]+"/g, '');
      });
      expect(tracks(staged)).toEqual(expected);
    }
    expect(ui).toContain('style Menu:\n  display="flex"');
    expect(chat).toMatch(/role="group" aria-label="Conversation"/);
    for (const drawer of [chat, contract]) {
      expect(drawer).not.toMatch(/role="(complementary|region)"/);
      expect(drawer).toMatch(/role="group" aria-label="(Chat|Native preview)"/);
    }
    const layer = contract.split('component ScreenLayer:')[1].split('component NativeProgress:')[0];
    expect(layer).not.toContain('data-layer-');
    expect(layer).toContain('color=n.fill');
    expect(layer.match(/font-size=n\.fontSize/g)).toHaveLength(2);
    expect(layer.match(/border-radius=n\.radius/g)).toHaveLength(2);
    expect(contract).toContain('row inert=preview flex=1');
    expect(contract).toContain('testId="studio-preview" aria-label=`Preview · ${doc.screenName}` keydown=previewKey');
    expect(chat).not.toContain('studio-reply');
    expect(chat).toContain('reply-text(runs=e.replyRuns, source=e.text');
    expect(chat).toContain('replyRuns: string');
    expect(JSON.parse(await read('app.json')).modules).toEqual(['studio-data']);
    const ports = [...projects.values()].map(origin => new URL(origin).port);
    expect(await read('modules/project-preview/macos/BridgePorts.swift')).toBe(
      `let previewBridgePorts: Set<Int> = [${ports.join(', ')}]\n`);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('Ember leaves empty-state descriptions to the visible title and message', async () => {
  const source = await readFile(join(import.meta.dir, '../ember/app.contract'), 'utf8');
  const emptyState = source.split('component EmptyState:')[1].split('\ncomponent ')[0];
  expect(emptyState).toMatch(/image symbol\b.*\baria-hidden=true\b/);
  expect(emptyState).toContain('text title');
  expect(emptyState).toContain('text message');
});
