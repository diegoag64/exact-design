import { execFileSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';

// Exercise the publisher's actual serialization, reply validation and refresh
// logic even while unrelated Studio views prevent publishing the entire app.
export async function studioSite(dir: string, cli: string) {
  const temp = await mkdtemp(resolve(tmpdir(), 'studio-data-'));
  try {
    const target = resolve(temp, 'site');
    const app = resolve(temp, 'app');
    await mkdir(resolve(app, 'modules/web'), { recursive: true });
    const main = await readFile(resolve(dir, 'app.contract'), 'utf8');
    const chat = await readFile(resolve(dir, 'chat.contract'), 'utf8');
    const types = (main + '\n' + chat).match(/^type [\s\S]*?^}/gm);
    const sources = main.match(/^source [\s\S]*?(?=^component Studio:)/m);
    if (!types || !sources) throw Error('Missing Studio source declarations');
    const fixture = await readFile(resolve(import.meta.dir, 'studio-data.contract'), 'utf8');
    await writeFile(resolve(app, 'app.contract'), [...types, sources[0], fixture].join('\n'));
    await writeFile(resolve(app, 'app.json'), JSON.stringify({
      name: 'Studio data', app: { id: 'dev.exactdesign.data', name: 'Studio data' }, modules: ['studio-data'],
    }));
    await copyFile(resolve(dir, 'modules/web/index.js'), resolve(app, 'modules/web/index.js'));
    execFileSync(cli, ['--static-web', 'build', app, '--out', target], { stdio: 'inherit' });
    const files = new Map<string, Blob>();
    for (const path of ['index.html', 'exact-modules.mjs', 'exact-app-modules/index.js']) {
      const file = Bun.file(resolve(target, path));
      files.set('/data-test/' + path, new Blob([await file.bytes()], { type: file.type }));
    }
    return files;
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}
