import { createHash } from 'node:crypto';
import { lstatSync, realpathSync, watch } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { digests } from '../tools/exact3-inspection';

// The publisher consumes more than the editor can write. Keep those inputs
// out of the inspector's file table, but include them in every live version.
function input(path: string) {
  return path === 'app.json' || path.startsWith('assets/') || path.startsWith('modules/web/') ||
    (!path.endsWith('.test.contract') && !path.endsWith('.d.ts') &&
      /\.(contract|forma|ts)$/.test(path));
}
function ignored(path: string) {
  return path.split('/').some(name => name.startsWith('.') || ['node_modules', 'target', 'dist'].includes(name));
}
export async function inputs(dir: string) {
  const paths: string[] = [];
  async function visit(folder: string) {
    for (const entry of await readdir(resolve(dir, folder), { withFileTypes: true })) {
      const path = folder + entry.name;
      if (ignored(path)) continue;
      if (entry.isDirectory() || (path === 'assets' && entry.isSymbolicLink())) await visit(path + '/');
      else if (entry.isFile() && input(path)) paths.push(path);
    }
  }
  await visit('');
  const files = await digests(dir, paths.sort());
  const version = createHash('sha256').update(JSON.stringify(files)).digest('hex');
  return { files, version };
}

export function watchInputs(dir: string, rebuild: () => Promise<void>) {
  let timer: ReturnType<typeof setTimeout>;
  let running = false, pending = false;
  function changed() {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      pending = true;
      if (running) return;
      running = true;
      try {
        while (pending) {
          pending = false;
          await rebuild();
        }
      } finally {
        running = false;
      }
    }, 150);
  }
  watch(dir, { recursive: true }, (event, file) => {
    if (!file || (!ignored(file) && (event === 'rename' || input(file)))) changed();
  });
  // The checked-in demo links the original artwork outside the app tree.
  const assets = resolve(dir, 'assets');
  if (lstatSync(assets, { throwIfNoEntry: false })?.isSymbolicLink())
    watch(realpathSync(assets), { recursive: true }, changed);
}
