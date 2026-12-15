import { createHash } from 'node:crypto';
import { lstatSync, realpathSync, watch } from 'node:fs';
import { copyFile, mkdir, readdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { digests } from '../tools/exact3-inspection';

// The publisher consumes more than the editor can write. Keep those inputs
// out of the inspector's file table, but include them in every live version.
// Exclude only the compiler's sidecars. Authored declarations and JSON
// modules are valid inputs to the pinned TypeScript snapshot resolver.
const generated = new Set(['app.contract.d.ts', 'app.plan.map.json', 'app.plan.admission.json',
  'app.bundle.json', 'app.bundle.mjs']);
function input(path: string) {
  if (generated.has(path) || path.endsWith('.test.contract')) return false;
  return path.startsWith('assets/') || path.startsWith('modules/web/') ||
    /\.(contract|forma|[cm]?[jt]s|[jt]sx|json)$/.test(path);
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

export async function copyInputs(dir: string, destination: string) {
  const snapshot = await inputs(dir);
  for (const file of Object.keys(snapshot.files)) {
    const path = resolve(destination, file);
    await mkdir(dirname(path), { recursive: true });
    await copyFile(resolve(dir, file), path);
  }
  if ((await inputs(destination)).version !== snapshot.version)
    throw Error('Source changed while copying the project.');
  return snapshot;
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
