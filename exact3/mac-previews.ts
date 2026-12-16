import { macToolbar } from './mac-toolbar';
import { macIcons } from './mac-icons';
import { macKeyframes } from './mac-keyframes';
import { macControlStyles, macDrawer, macMenu, macEditorControls } from './mac-controls';
import { stageMacReplies } from './mac-replies';
import { stageMacMarks } from './mac-marks';
import { cp, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

// Compile the launcher's fixed bridge policy into the native module. A frame
// can choose a route, but cannot grant itself access to a new local service.
export async function installMacPreviews(app: string, projects: Map<string, string>) {
  const module = resolve(app, 'modules/project-preview');
  await cp(resolve(import.meta.dir, 'project-preview'), module, { recursive: true });
  const ports = [...projects.values()].map(origin => {
    const url = new URL(origin);
    if (origin !== 'http://127.0.0.1:' + url.port || !url.port) throw Error('Invalid preview bridge');
    return Number(url.port);
  });
  await writeFile(resolve(module, 'macos/BridgePorts.swift'),
    `let previewBridgePorts: Set<Int> = [${ports.join(', ')}]\n`);
  const manifest = resolve(app, 'app.json');
  const config = JSON.parse(await readFile(manifest, 'utf8'));
  config.packages.push('local/project-preview');
  await writeFile(manifest, JSON.stringify(config));
}

export async function stageMacStudio(source: string, app: string, projects: Map<string, string>) {
  await cp(source, app, { recursive: true });
  await writeFile(resolve(app, 'icons.contract'), await macIcons());
  await installMacPreviews(app, projects);
  await stageMacMarks(app);
  await stageMacReplies(app);
  const file = resolve(app, 'app.contract');
  const ui = resolve(app, 'ui.contract');
  await writeFile(ui, macMenu(macControlStyles(await readFile(ui, 'utf8'))));
  const chat = resolve(app, 'chat.contract');
  await writeFile(chat, macDrawer(macKeyframes(await readFile(chat, 'utf8'))));
  const contract = macToolbar(macKeyframes(macControlStyles(await readFile(file, 'utf8'))));
  // Like --module-previews, adapt only the host elements. Keep the enclosing
  // keyed loops, visibility, frame identity and camera state in Studio.
  const bindings = [
    'project-preview(previewUrl=frame.previewSource, frameTitle=frame.name, viewportWidth=0, viewportHeight=0, route=frame.route, shown=onboardFrameShown, position="absolute", inset=0, z-index=(frame.route == onboardShownRoute ? 2 : 1), testId=(frame.route == onboardShownRoute ? "onboarding-frame" : "onboarding-frame-previous"))',
    'project-preview(previewUrl=url, route="", frameTitle="Live app preview", viewportWidth=0, viewportHeight=0, width="100%", height="100%", flex-shrink=0, testId=`${prefix}-app`)',
    'project-preview(previewUrl=url, route="", frameTitle="Live app preview", viewportWidth=width, viewportHeight=height, width="100%", height="100%", flex-shrink=0, testId="canvas-preview")',
  ];
  let count = 0;
  const native = macEditorControls(macDrawer(contract)).replace(/^( +)iframe sandbox="allow-scripts allow-same-origin allow-forms" (.+)(?:\n\1  .+)*/gm,
    (block, indent) => {
      const index = block.includes('src=frame.previewSource') ? 0 : block.includes('scale=zoom') ? 2 : 1;
      if (index !== count++ || (index && !block.includes('src=url'))) throw Error('Unexpected Studio iframe');
      return indent + bindings[index];
    });
  if (count !== bindings.length || /^ +iframe /m.test(native)) throw Error('Cannot adapt Studio iframes');
  await writeFile(file, 'use project-preview from "local/project-preview"\n' + native);
}
