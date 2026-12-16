import { test, expect } from 'bun:test';
import { mkdtemp, mkdir, writeFile, symlink, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { copyInputs, inputs } from '../inputs';
import { projectMap } from '../../tools/exact3-inspection';

test('version tracks additions, replacements and deletions across app dependencies', async () => {
  const root = await mkdtemp(resolve(tmpdir(), 'design-inputs-'));
  try {
    const app = resolve(root, 'app');
    for (const dir of ['app/modules/web', 'app/.exact', 'app/data', 'art'])
      await mkdir(resolve(root, dir), { recursive: true });
    await symlink(resolve(root, 'art'), resolve(app, 'assets'));
    const first = await inputs(app);
    for (const path of ['.exact/plan.contract', 'app.test.contract', 'app.plan.map.json', 'app.plan.admission.json',
      'app.bundle.json', 'app.bundle.mjs', 'app.contract.d.ts'])
      await writeFile(resolve(app, path), 'generated');
    expect(await inputs(app)).toEqual(first);
    for (const path of ['app.contract', 'cards.contract', 'app.forma', 'app.json',
      'data/helpers.ts', 'data/types.d.ts', 'data/types.d.mts', 'data/types.d.cts', 'data/component.tsx',
      'data/math.mts', 'data/value.cts', 'data/load.mjs', 'data/help.cjs', 'data/export.js', 'data/a.jsx',
      'data/table.json', 'modules/web/index.js', 'modules/web/ember.css', 'assets/icon.svg']) {
      const file = resolve(app, path);
      await writeFile(file, 'one');
      const next = await inputs(app);
      expect(next.version).not.toBe(first.version);
      const stage = resolve(root, 'copy-' + path.replaceAll('/', '-'));
      await copyInputs(app, stage);
      expect(await inputs(stage)).toEqual(next);
      await writeFile(file, 'two');
      expect((await inputs(app)).version).not.toBe(next.version);
      await rm(file);
      expect(await inputs(app)).toEqual(first);
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('imported map locations only resolve to the exact project path', () => {
  const at = (file: string) => ({ file, line: 1, col: 2 });
  const node = { ...at('/demo/cards.contract'), component: 'Head', chain: [at('/demo/app.contract')],
    bindings: [{ at: at('/outside/cards.contract'), row: 'gap', origin: 'own' }] };
  const map = projectMap({ nodes: [node], component_uses: [at('/demo/cards.contract')], digest: 'd' },
    '/demo', ['cards.contract', 'app.contract']);
  expect(map.nodes[0].file).toBe('cards.contract');
  expect(node.chain[0].file).toBe('app.contract');
  expect(map.component_uses?.[0].file).toBe('cards.contract');
  expect(node.bindings[0].at.file).toBe('/outside/cards.contract');
});

test('project registration resolves local folders and keeps setup links distinct', async () => {
  const { localProjects } = await import('../projects');
  const root = await mkdtemp(resolve(tmpdir(), 'design-projects-'));
  try {
    const one = resolve(root, 'one'), two = resolve(root, 'two'), alias = resolve(root, 'alias');
    for (const dir of [one, two]) {
      await mkdir(dir);
      await writeFile(resolve(dir, 'app.json'), JSON.stringify({ name: 'Notes & lists #1' }));
      await writeFile(resolve(dir, 'app.contract'), '');
    }
    await symlink(one, alias);
    const apps = await localProjects([alias, two], 5273);
    expect(apps.map(a => a.origin)).toEqual(['http://127.0.0.1:5274', 'http://127.0.0.1:5276']);
    for (const app of apps) {
      expect(app.link.searchParams.get('connect')).toBe(app.origin);
      expect(app.link.searchParams.get('name')).toBe('Notes & lists #1');
    }
    await expect(localProjects([one, alias], 5273)).rejects.toThrow('Duplicate project');
    await expect(localProjects([''], 5273)).rejects.toThrow('--project');
    await expect(localProjects([root], 5273)).rejects.toThrow('app.contract');
    await rm(resolve(two, 'app.contract'));
    await symlink(resolve(one, 'app.contract'), resolve(two, 'app.contract'));
    await expect(localProjects([two], 5273)).rejects.toThrow('app.contract');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
