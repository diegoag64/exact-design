import { expect, test } from 'bun:test';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { previewProjects, publishPreviewPolicy } from '../builtin-previews';

const ember = 'http://127.0.0.1:5274';
const other = 'http://localhost:5174';

test('preview projects are distinct local apps with private bridge ports', () => {
  const projects = previewProjects([ember, other, other + '/'], 5273);
  expect(projects.size).toBe(2);
  expect(new Set(projects.values()).size).toBe(2);
  for (const invalid of [
    'http://example.org', 'https://localhost:5174', 'http://user@localhost:5174',
    other + '/app', other + '?test', 'http://localhost:5273', 'http://127.0.0.1:5275',
    'http://localhost:5274', projects.get(ember)!,
  ]) expect(() => previewProjects([ember, invalid], 5273)).toThrow();
});

test('multi-project publication requires matching SDK and CSP declarations on every page', async () => {
  const site = await mkdtemp(join(tmpdir(), 'preview-policy-'));
  const projects = previewProjects([ember, other], 5273);
  const first = projects.get(ember)!;
  const html = (list: string) => '<meta http-equiv="Content-Security-Policy" content="frame-src ' + list +
    '"><script type="module" src="/exact-preview.mjs" data-preview-origins="' + list + '"></script>';
  const home = join(site, 'index.html'), missing = join(site, '404.html');
  try {
    await writeFile(home, html(first));
    for (const bad of ['', html(first).replace(first, '*'), html(first) + html(first)]) {
      await writeFile(missing, bad);
      await expect(publishPreviewPolicy(site, projects)).rejects.toThrow('Unexpected Exact3');
      expect(await readFile(home, 'utf8')).toBe(html(first));
    }
    await writeFile(missing, html(first));
    await publishPreviewPolicy(site, projects);
    for (const page of [home, missing])
      expect(await readFile(page, 'utf8')).toBe(html([...projects.values()].join(' ')));
  } finally {
    await rm(site, { recursive: true, force: true });
  }
});
