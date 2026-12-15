import { mkdirSync, mkdtempSync, renameSync } from 'node:fs';
import { resolve } from 'node:path';

// Exact 2 and Exact 3 have separate histories. Fetch only the requested commit
// and publish a complete checkout so an interrupted download can be retried.
export function fetchSdk(destination, revision) {
  const cache = resolve(import.meta.dirname, '../.exact');
  mkdirSync(cache, { recursive: true });
  const staging = mkdtempSync(resolve(cache, 'fetch-' + revision + '-'));
  function git(...args) {
    const result = Bun.spawnSync(['git', ...args], { cwd: staging, stdout: 'inherit', stderr: 'inherit' });
    if (!result.success) throw Error(`SDK fetch failed in ${staging}. Retry setup.`);
  }
  git('init');
  git('fetch', '--depth=1', 'https://github.com/expo/exact.git', revision);
  git('checkout', '--detach', revision);
  renameSync(staging, destination);
}
