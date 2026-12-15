import assert from 'node:assert/strict';
import { copyFile, cp, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { builds, digests, LocalInspection, propose, type Build } from '../tools/exact3-inspection';
import { applyDesignDraft, bindingTargets, bindingKey } from '../tools/design-drafts';
import { checkLayout } from '../tools/layout-source';
import { swapChanges, writeChanges } from '../tools/change-set';

// The same nested declaration can be inlined twice or shared. In both cases
// the author is Head and each mounted call points to its own line in Card.
async function checkCallers(build: Build) {
  const dir = await mkdtemp(resolve(tmpdir(), 'design-callers-'));
  const key = 'test:' + dir;
  try {
    for (const inline of [true, false]) {
      const source = `component App:
  view:
    column:
      Card(title="one")
      Card(title="two")

component Card:
  props:
    title: string
  view:
    column:
      Head(label=title)
      Head(label=title + " again")

component Head:
  props:
    label: string
  view:
    text label testId=label${inline ? ' role="heading" aria-level=2' : ''}
`;
      await writeFile(resolve(dir, 'app.contract'), source);
      const proc = Bun.spawnSync([build.compiler, 'build', 'app.contract', '--target', 'web', '--map', '-o', 'app.plan'],
        { cwd: dir, env: { ...process.env, EXACT_ROOT: build.sdk } });
      assert.equal(proc.exitCode, 0, proc.stderr.toString());
      const map: Build['map'] = await Bun.file(resolve(dir, 'app.plan.map.json')).json();
      builds.set(key, { ...build, dir, map });
      const inspector = new LocalInspection(key);
      const sites = map.nodes.flatMap((node, site) => node.line === 19 ? [site] : []);
      assert.equal(sites.length, inline ? 2 : 1);
      for (const [index, line] of [12, 13].entries()) {
        const site = sites[inline ? index : 0];
        const use = map.component_uses?.findIndex(at => at.line === line);
        const keys = inline ? [''] : [`:u0:u${use}`, JSON.stringify([['u', 0], ['u', use], [1, 'row:0']])];
        for (const suffix of keys) {
          const instance = ['n' + site + suffix];
          inspector.pick({ site, instance, id: 'test', label: 'one', tag: 'span', parent: '', depth: 0, identity: '', path: '' }, map.digest, 'test');
          const [event] = inspector.call({}, null).events!;
          assert.equal(event.source.component, 'Head');
          assert.equal(event.source.line, 19);
          assert.equal(event.caller, `app.contract:${line}:7`);
        }
      }
    }
    console.log('PASS Exact3 inline and shared component callers');
  } finally {
    builds.delete(key);
    await rm(dir, { recursive: true, force: true });
  }
}

// Rename an imported component and its caller. Neither half works in isolation.
async function checkBatch(build: Build) {
  const dir = await realpath(await mkdtemp(resolve(tmpdir(), 'design-batch-')));
  const key = 'test:' + dir;
  const root = (name: string) => `use ${name} from "./part.contract"
component App:
  view:
    ${name}()
`;
  const part = (name: string) => `component ${name}:
  view:
    text "Hello"
`;
  const edits = [
    { file: 'app.contract', before: root('Title'), after: root('Heading') },
    { file: 'part.contract', before: part('Title'), after: part('Heading') },
  ];
  async function verify(side: 'before' | 'after') {
    for (const edit of edits) assert.equal(await readFile(resolve(dir, edit.file), 'utf8'), edit[side]);
  }
  try {
    await writeFile(resolve(dir, 'app.json'), '{"app":{"id":"dev.exactdesign.batch","name":"Batch"}}');
    for (const edit of edits) await writeFile(resolve(dir, edit.file), edit.before);
    const files = await digests(dir, edits.map(edit => edit.file));
    builds.set(key, { ...build, dir, files });
    await assert.rejects(writeChanges(dir, edits.slice(0, 1)));
    await verify('before');
    await writeChanges(dir, edits);
    await verify('after');
    await swapChanges(dir, edits);
    await verify('before');
    await swapChanges(dir, edits, true);
    await verify('after');
    // A removal still requires staging. Validate it with its changed caller.
    const remove = [
      { file: 'app.contract', before: root('Heading'), after: part('App') },
      { file: 'part.contract', before: part('Heading'), after: null },
    ];
    // The entry no longer imports part, but the launcher still parses it.
    await assert.rejects(writeChanges(dir, [remove[0], { ...remove[1], after: 'invalid syntax\n' }]),
      /part\.contract/);
    await verify('after');
    await assert.rejects(writeChanges(dir, remove.slice(1)));
    await verify('after');
    await writeChanges(dir, remove);
    await swapChanges(dir, remove);
    await verify('after');
    console.log('PASS Exact3 multi-file Apply, undo, redo, deletion and recreation');
  } finally {
    builds.delete(key);
    await rm(dir, { recursive: true, force: true });
  }
}

// Exercise the same compiler map and digest-gated writer used by the inspector,
// with a private app folder. Never write a test edit to the running demo.
export async function checkEditing(build: Build) {
  await checkCallers(build);
  await checkBatch(build);
  // The writer resolves the project root before looking up its compiler.
  const dir = await realpath(await mkdtemp(resolve(tmpdir(), 'design-exact3-')));
  const key = 'test:' + dir;
  const local = { ...build, dir };
  try {
    for (const file of Object.keys(build.files)) await copyFile(resolve(build.dir, file), resolve(dir, file));
    await cp(resolve(build.dir, 'modules'), resolve(dir, 'modules'), { recursive: true });
    await symlink(resolve(build.dir, 'assets'), resolve(dir, 'assets'), 'dir');
    builds.set(key, local);
    const read = () => readFile(resolve(dir, 'app.contract'), 'utf8');
    const before = await read();
    const at = build.map.nodes
      .flatMap((n) => n.bindings)
      .find(
        (b) =>
          b.attr === 'gap' &&
          b.origin === 'own' &&
          b.at &&
          before
            .split('\n')
            [b.at.line - 1].slice(b.at.col - 1)
            .startsWith('gap=18:'),
      )?.at;
    assert.ok(at, 'Missing Slate gap binding');
    const binding = { ...at, sha256: build.files[at.file], property: 'gap', shared: false };
    const targets = bindingTargets(build.map, dir, binding);
    assert.ok(targets.length);
    const patch = {
      binding,
      key: bindingKey(binding),
      original: '18',
      value: '23',
      operation: null,
      preview: {
        key: bindingKey(binding),
        site: targets[0].site,
        plan: build.map.digest,
        property: 'gap',
        value: '23px',
        scope: 'site' as const,
        targets,
      },
    };
    await assert.rejects(checkLayout(dir, 'app.contract', before + '\ninvalid syntax\n'));
    const greeting = (expr: string) => before.replace('${board.profile.name}', '${' + expr + '}');
    await checkLayout(dir, 'app.contract', greeting('board.profile.name.split(" ").slice(0, 1).join("")'));
    // Web previews are supported, but Apply still needs a literal sandbox policy.
    const preview = before.replace(/^( +)Hourly\(.*\)$/m, '$1iframe src="https://example.com/" title="Preview"');
    assert.notEqual(preview, before);
    await checkLayout(dir, 'app.contract', preview.replace('iframe src=', 'iframe sandbox="allow-scripts" src='));
    await assert.rejects(
      writeChanges(dir, [{ file: 'app.contract', before, after: preview }]),
      /literal sandbox policy/,
    );
    assert.equal(await read(), before);
    // The web checker must reject both a missing argument and a skipped
    // signature check, even though the SDK only warns in the latter case.
    const missing = before.replace('loadDay(journal, localDay, pickedDay)', 'loadDay(journal, localDay)');
    assert.notEqual(missing, before);
    await assert.rejects(writeChanges(dir, [{ file: 'app.contract', before, after: missing }]), /TS2322/);
    assert.equal(await read(), before);
    // Removing a resource leaves an undeclared app.ts export. The web
    // checker accepts this edit, but the launcher's bundle would fail.
    const removed = before
      .replace('resource foods = searchFoods(query) as shape Food[] else empty()', 'state foods: Food[] = []')
      .replace('pending(foods)', 'false');
    assert.doesNotMatch(removed, /searchFoods\(|pending\(foods\)/);
    await assert.rejects(writeChanges(dir, [{ file: 'app.contract', before, after: removed }]),
      /exports undeclared export\(s\): searchFoods/);
    assert.equal(await read(), before);
    const tools = process.env.EXACT_TS_TOOLS_DIR!;
    try {
      process.env.EXACT_TS_TOOLS_DIR = resolve(dir, 'absent-tools');
      await assert.rejects(writeChanges(dir, [{ file: 'app.contract', before, after: missing }]),
        /TypeScript signatures were not checked/);
      assert.equal(await read(), before);
    } finally {
      process.env.EXACT_TS_TOOLS_DIR = tools;
    }
    const module = resolve(dir, 'app.ts');
    const original = await readFile(module, 'utf8');
    await writeFile(module, original.replace('export function proposeEdit', 'function proposeEdit'));
    await assert.rejects(checkLayout(dir, 'app.contract', before), /proposeEdit/);
    // copyInputs tracks these declarations, but the web linker omits
    // type-only dependencies from its signature check. Refuse the same
    // graph as publication, then verify recovery with a self-contained helper.
    const typed = original.replace('searchFoods(query: string)', 'searchFoods(query: Query)');
    assert.notEqual(typed, original);
    await writeFile(resolve(dir, 'types.ts'), 'export type Query = string;\n');
    await writeFile(module, 'import type { Query } from "./types";\n' + typed);
    await assert.rejects(writeChanges(dir, [{ file: 'app.contract', before, after: before + '\n' }]),
      /TS2307.*['"]\.\/types['"]/);
    assert.equal(await read(), before);
    await writeFile(resolve(dir, 'ambient.d.ts'), 'export type Search = string;\n');
    await writeFile(resolve(dir, 'types.mts'), 'export type { Search } from "./ambient.js";\n');
    await writeFile(resolve(dir, 'normalize.ts'), 'import type { Search } from "./types.mjs";\n' +
      'export function queryText(query: Search) { return query.trim().toLowerCase() }\n');
    const search = original.replace('query.trim().toLowerCase()', 'queryText(query)');
    assert.notEqual(search, original);
    await writeFile(module, 'import { queryText } from "./normalize";\n' + search);
    const forma = await readFile(resolve(dir, 'app.forma'), 'utf8');
    await assert.rejects(checkLayout(dir, 'app.forma', forma), /TS2307.*types\.mjs/);
    await writeFile(resolve(dir, 'normalize.ts'),
      'export function queryText(query: string) { return query.trim().toLowerCase() }\n');
    await checkLayout(dir, 'app.forma', forma);
    await writeFile(module, original);
    assert.equal(await read(), before);
    const cards = resolve(dir, 'cards.contract');
    const styles = await readFile(cards, 'utf8');
    const shared = build.map.nodes.flatMap(node => node.bindings)
      .find(row => row.origin === 'class:Card' && row.attr === 'padding')?.at;
    assert.ok(shared && shared.file === 'cards.contract');
    const padding = { ...shared, sha256: build.files['cards.contract'], property: 'padding', shared: true };
    const uses = bindingTargets(build.map, dir, padding);
    assert.ok(uses.length > 1, 'Expected shared Card padding across multiple sites');
    await applyDesignDraft(dir, [patch, {
      binding: padding, key: bindingKey(padding), original: '20', value: '24', operation: null,
      preview: { ...patch.preview, site: uses[0].site, property: 'padding', value: '24px',
        key: bindingKey(padding), scope: 'style', targets: uses },
    }]);
    assert.equal(await read(), before.replace('gap=18:', 'gap=23:'));
    assert.equal(await readFile(cards, 'utf8'), styles.replace('padding=20', 'padding=24'));
    await assert.rejects(applyDesignDraft(dir, [patch]), /source changed/);
    const theme = await propose(local, [{ op: 'set-token', name: 'AccentColor', value: '#123456' }]);
    assert.match(theme['app.forma'], /AccentColor = #123456/);
    assert.doesNotMatch(await readFile(resolve(dir, 'app.forma'), 'utf8'), /#123456/);
    console.log('PASS Exact3 Apply, stale digest, invalid source and theme proposal');
    // Put two copies of the same keyed chart on screen in a private comparison
    // build. The real Activity layout keeps a single chart across resizes.
    const twice = before.replace(/^ +Hourly\(.*\)$/m, '$&\n$&');
    assert.notEqual(twice, before, 'Missing Hourly call');
    return await build.hold([{ file: 'app.contract', before, after: twice }]);
  } finally {
    builds.delete(key);
    await rm(dir, { recursive: true, force: true });
  }
}
