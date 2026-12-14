import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

export const revision = 'c997fa3dbb922536f1023e1737449a9cc24287a6';
const root = resolve(import.meta.dirname, '..');
const sibling = resolve(root, '../exact3');
export const cache = resolve(root, '.exact/exact3-sdk-' + revision);

export function matchesRevision(dir) {
  if (!existsSync(resolve(dir, '.git'))) return false;
  const head = spawnSync('git', ['rev-parse', '--verify', 'HEAD'], { cwd: dir, encoding: 'utf8' });
  return head.status === 0 && head.stdout.trim() === revision;
}

// Never switch a developer's sibling checkout to satisfy a project pin.
export const sdk = process.env.EXACT3
  ? resolve(process.env.EXACT3)
  : matchesRevision(sibling) ? sibling : cache;
