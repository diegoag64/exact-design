import { realpath, readFile, lstat } from 'node:fs/promises';
import { basename, resolve } from 'node:path';

export async function localProjects(folders: string[], port: number) {
  const seen = new Set<string>();
  return Promise.all(folders.map(async (folder, index) => {
    if (!folder.trim()) throw Error('Use --project=/path/to/app');
    const dir = await realpath(folder);
    if (seen.has(dir)) throw Error('Duplicate project folder: ' + dir);
    seen.add(dir);
    for (const file of ['app.contract', 'app.json']) {
      if (!(await lstat(resolve(dir, file)).catch(() => null))?.isFile())
        throw Error('Expected a local ' + file + ' in ' + dir);
    }
    const manifest = JSON.parse(await readFile(resolve(dir, 'app.json'), 'utf8'));
    const name = manifest.name || manifest.app?.name || basename(dir);
    // Leave the helper on port + 2, even when several apps are open.
    const origin = new URL('http://127.0.0.1:' + (port + (index ? index + 2 : 1))).origin;
    const link = new URL('http://127.0.0.1:' + port);
    link.search = new URLSearchParams({ connect: origin, name, viewports: 'Core' }).toString();
    return { dir, origin, link, key: 'project-' + index };
  }));
}
