import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

export const revision = 'fa6a2bcc0b306238fad4d17cdbe4ac981bf4fb3f';
const root = resolve(import.meta.dirname, '..');
const sibling = resolve(root, '../exact3');
export const cache = resolve(root, '.exact/exact3-sdk-' + revision);
// Cargo can reuse generated tables from a different checkout when that
// checkout's source files are older than the previous build.
export const target = resolve(root, '.exact/exact3-target-' + revision);
export const cli = resolve(target, 'debug/exact');

export function matchesRevision(dir) {
  if (!existsSync(resolve(dir, '.git'))) return false;
  const head = spawnSync('git', ['rev-parse', '--verify', 'HEAD'], { cwd: dir, encoding: 'utf8' });
  return head.status === 0 && head.stdout.trim() === revision;
}

// Never switch a developer's sibling checkout to satisfy a project pin.
export const sdk = process.env.EXACT3
  ? resolve(process.env.EXACT3)
  : matchesRevision(sibling) ? sibling : cache;
