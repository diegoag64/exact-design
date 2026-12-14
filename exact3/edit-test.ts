import assert from 'node:assert/strict';
import { copyFile, cp, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { builds, propose, type Build } from '../tools/exact3-inspection';
import { applyDesignDraft, bindingTargets, bindingKey } from '../tools/design-drafts';
import { checkLayout } from '../tools/layout-source';
import { writeChanges } from '../tools/change-set';

// Exercise the same compiler map and digest-gated writer used by the inspector,
// with a private app folder. Never write a test edit to the running demo.
export async function checkEditing(build: Build) {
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
    // Valid Contract syntax can still fail the official web publisher.
    const unsupported = before.replace(/^( +)Hourly\(.*\)$/m, '$1iframe src="https://example.com/" title="Preview"');
    assert.notEqual(unsupported, before);
    await assert.rejects(
      writeChanges(dir, [{ file: 'app.contract', before, after: unsupported }]),
      /WebView projection/,
    );
    const module = resolve(dir, 'app.ts');
    const original = await readFile(module, 'utf8');
    await writeFile(module, original.replace('export function proposeEdit', 'function proposeEdit'));
    await assert.rejects(checkLayout(dir, 'app.contract', before), /proposeEdit/);
    await writeFile(module, original);
    assert.equal(await read(), before);
    await applyDesignDraft(dir, [patch]);
    assert.equal(await read(), before.replace('gap=18:', 'gap=23:'));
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
