import { expect, test } from 'bun:test';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

test('setup fetches a pinned revision from Expo by hash and can retry a failed fetch', () => {
  const root = mkdtempSync(resolve(tmpdir(), 'design-fetch-'));
  try {
    const git = (...args: string[]) => {
      const result = Bun.spawnSync(['git', ...args], { cwd: root });
      if (!result.success) throw Error(result.stderr.toString());
      return result.stdout.toString().trim();
    };
    git('init', '-q', '-b', 'main');
    const commit = (label: string) => {
      git('-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgSign=false',
        'commit', '-q', '--allow-empty', '-m', label);
      return git('rev-parse', 'HEAD');
    };
    const revision = commit('pinned');
    commit('newer');
    // Redirect the production URL to the fixture. Forbid network access even on a typo.
    mkdirSync(resolve(root, 'tools'));
    copyFileSync(resolve(import.meta.dir, 'fetch-sdk.mjs'), resolve(root, 'tools/fetch-sdk.mjs'));
    const fetch = (name: string, revision: string) => Bun.spawnSync([process.execPath, '-e',
      `import { fetchSdk } from './tools/fetch-sdk.mjs'; fetchSdk('${name}', '${revision}')`], {
      cwd: root, env: { ...process.env, GIT_ALLOW_PROTOCOL: 'file', GIT_CONFIG_COUNT: '1',
        GIT_CONFIG_KEY_0: `url.${pathToFileURL(root)}.insteadOf`, GIT_CONFIG_VALUE_0: 'https://github.com/expo/exact.git' },
    });
    expect(fetch('sdk', '0'.repeat(40)).success).toBe(false);
    expect(existsSync(resolve(root, 'sdk'))).toBe(false);
    const result = fetch('sdk', revision);
    if (!result.success) throw Error(result.stderr.toString());
    expect(git('-C', 'sdk', 'rev-parse', 'HEAD')).toBe(revision);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
