import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, resolve } from 'node:path';

export const revision = '157af20c08833b8efd1b3dde1fe82d6dff16691c';
const root = resolve(import.meta.dirname, '..');
export const cache = resolve(root, '.exact/exact3-sdk-' + revision);
// A machine-wide checkout of the pin, shared by every app on this computer.
const shared = resolve(homedir(), '.exact/sdk', revision);
// EXACT_UNPINNED=1 accepts an EXACT_ROOT checkout at another revision, such as
// a local branch that prototypes an SDK fix.
export const unpinned = process.env.EXACT_UNPINNED === '1' && !!process.env.EXACT_ROOT;

export const sdk = process.env.EXACT_ROOT
  ? resolve(process.env.EXACT_ROOT)
  : existsSync(shared) ? shared : cache;
// Cargo can reuse generated tables from a different checkout when that
// checkout's source files are older than the previous build.
export const target = resolve(root, '.exact/exact3-target-' + (unpinned ? 'unpinned-' + basename(sdk) : revision));
export const cli = resolve(target, 'debug/exact');

export function matchesRevision(dir) {
  if (!existsSync(resolve(dir, '.git'))) return false;
  if (unpinned) return true;
  const head = spawnSync('git', ['rev-parse', '--verify', 'HEAD'], { cwd: dir, encoding: 'utf8' });
  return head.status === 0 && head.stdout.trim() === revision;
}
