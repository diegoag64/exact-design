import { execFileSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';

// Isolate the publisher’s serialization, reply validation and refresh logic.
export async function studioSite(dir: string, cli: string) {
  const temp = await mkdtemp(resolve(tmpdir(), 'studio-data-'));
  try {
    const target = resolve(temp, 'site');
    const app = resolve(temp, 'app');
    await mkdir(resolve(app, 'modules/web'), { recursive: true });
    const main = await readFile(resolve(dir, 'app.contract'), 'utf8');
    const chat = await readFile(resolve(dir, 'chat.contract'), 'utf8');
    const types = (main + '\n' + chat).match(/^type [\s\S]*?^}/gm);
    const sources = main.match(/^source [\s\S]*?(?=^component Studio:)/m);
    const layer = main.match(/^component ScreenLayer:[\s\S]*?(?=^component NativeProgress:)/m);
    if (!types || !sources || !layer) throw Error('Missing Studio declarations');
    const fixture = await readFile(resolve(import.meta.dir, 'studio-data.contract'), 'utf8');
    const styles = 'use TreeRow, TreeRowSelected, Tool, ToolAction, Menu, Chip, ChipSelected, CaptionText, RowAction, Segment, PrimaryButton, MenuRow from "./ui.contract"';
    const icons = 'use Icon from "./icons.contract"';
    await writeFile(resolve(app, 'app.contract'), [styles, icons, ...types, sources[0], fixture, layer[0]].join('\n'));
    for (const file of ['ui.contract', 'icons.contract', 'app.forma'])
      await copyFile(resolve(dir, file), resolve(app, file));
    const { modules, web_live_markdown, hatches, data, grants } = JSON.parse(await readFile(resolve(dir, 'app.json'), 'utf8'));
    await writeFile(resolve(app, 'app.json'), JSON.stringify({
      name: 'Studio data', app: { id: 'dev.exactdesign.data', name: 'Studio data' }, modules, web_live_markdown,
      hatches, data, grants,
    }));
    const scripts = ['index.js', 'reply.js'];
    if (modules.includes('studio-frame')) scripts.push('studio.js', 'frame.js');
    for (const file of scripts)
      await copyFile(resolve(dir, 'modules/web', file), resolve(app, 'modules/web', file));
    execFileSync(cli, ['--static-web', 'build', app, '--out', target], { stdio: 'inherit' });
    const files = new Map<string, Blob>();
    for (const path of [
      'index.html', 'exact-modules.mjs', ...scripts.map(name => 'exact-app-modules/' + name),
      'exact-pkg/clipboard/clipboard.mjs',
    ]) {
      const file = Bun.file(resolve(target, path));
      files.set('/data-test/' + path, new Blob([await file.bytes()], { type: file.type }));
    }
    return files;
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}
