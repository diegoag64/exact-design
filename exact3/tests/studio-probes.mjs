import { cp, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

// Publish a separate, test-only copy. Let Contract evaluate the same expressions
// the scenarios observe, including nullable list lookups, on every render.
function expression(path, depth = 0) {
  const index = /\.(\d+)(?=\.|$)/.exec(path);
  if (!index) return '`${' + path + '}`';
  const item = 'probeItem' + depth;
  const rest = item + path.slice(index.index + index[0].length);
  return 'match ' + path.slice(0, index.index) + '.at(' + index[1] + ') { case some(' + item +
    ') => ' + expression(rest, depth + 1) + ', case none => "" }';
}
// Numeric path segments need a letter prefix in Contract attribute names.
export const probe = (path) => 'data-probe-' + path.replaceAll(' ', '').toLowerCase().replaceAll('.', '-p');

export async function probeStudio(dir, temp) {
  const suite = await readFile(resolve(import.meta.dir, '../../studio/app.test.contract'), 'utf8');
  const paths = new Set([...suite.replaceAll(' .', '.').matchAll(/^\s*(?:expect|clock until) state ([\w.]+)(?: == state ([\w.]+))?/gm)]
    .flatMap(([, left, right]) => right ? [left, right] : [left]));
  const app = resolve(temp, 'app');
  await cp(dir, app, { recursive: true });
  const file = resolve(app, 'app.contract');
  const source = await readFile(file, 'utf8');
  const probes = [...paths].map(path => probe(path) + '=(' + expression(path) + ')');
  if (!paths.size || !source.includes('main hatch=')) throw Error('Missing Studio scenario probes or editor');
  await writeFile(file, source.replace('main hatch=', () => 'main ' + probes.join(' ') + ' hatch='));
  const manifest = resolve(app, 'app.json');
  const config = JSON.parse(await readFile(manifest, 'utf8'));
  config.data.push(...[...paths].map(path => probe(path).slice(5)));
  await writeFile(manifest, JSON.stringify(config));
  return app;
}
