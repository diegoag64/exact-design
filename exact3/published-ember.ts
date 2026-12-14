import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { cli } from './sdk.mjs';
import { digests } from '../tools/exact3-inspection';

export type Site = Map<string, Blob>;

// Only development output carries the compiler sites needed for selection.
// Keep each snapshot independent of subsequent builds and file changes.
export async function publishEmber(dir: string, { app, after }: {
  app: { digest: string; version: string }; after: Record<string, string>;
}) {
  const temp = await mkdtemp(resolve(tmpdir(), 'ember-preview-'));
  const site = resolve(temp, 'site');
  try {
    const proc = Bun.spawn([cli, '--static-web', 'build', dir, '--dev', '--out', site], {
      stdout: 'inherit', stderr: 'inherit',
    });
    if (await proc.exited) throw Error('Ember publication failed');
    if (JSON.stringify(await digests(dir, Object.keys(after))) !== JSON.stringify(after))
      throw Error('Source changed during publication.');
    const files: Site = new Map();
    for await (const path of new Bun.Glob('**/*').scan({ cwd: site, onlyFiles: true })) {
      const file = Bun.file(resolve(site, path));
      if (!path.endsWith('index.html')) {
        files.set('/' + path, new Blob([await file.bytes()], { type: file.type }));
        continue;
      }
      // Keep the design overlays outside the live renderer's root.
      const script = `<script src="/__dev/preview.js" data-plan="${app.digest}" data-version="${app.version}"></script>`;
      const html = (await file.text())
        .replace('</head>', script + '<style>body:has(#exact-inspect) [data-design-selected]{outline:2px solid #0d99ff!important}</style></head>')
        .replace('<body>', '<body><div id="exact-root" style="width:100%;height:100%">')
        .replace('</body>', '</div></body>');
      files.set('/' + path, new Blob([html], { type: 'text/html' }));
    }
    return files;
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}
