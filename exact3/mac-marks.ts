import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

// Keep the probe and editor on the same target schema as the web app.
export async function installMacGuides(app: string, source = resolve(import.meta.dir, 'studio')) {
  const studio = await readFile(resolve(source, 'app.contract'), 'utf8');
  const type = studio.match(/^type StudioSnapTarget = \{[^}]+\}/m)?.[0];
  if (!type) throw Error('Missing Studio snap target type');
  const guides = await readFile(resolve(import.meta.dir, 'mac-guides.contract'), 'utf8');
  await writeFile(resolve(app, 'mac-guides.contract'), type + '\n\n' + guides);
  return type;
}

export async function stageMacMarks(app: string) {
  const type = await installMacGuides(app, app);
  const file = resolve(app, 'app.contract');
  const contract = await readFile(file, 'utf8');
  const native = contract.replace(type, '').replace(
    /^( +)studio-marks .+(?:\n\1  .+)*\n\1  guidesOnly=onMac$/m,
    `$1if snapping:
$1  for v in scene.views.filter(v => !v.hidden && v.id == doc.active).slice(0, 1) key=v.id:
$1    SnapGuides(targetsX=scene.snapX, targetsY=scene.snapY, x=(v.x + dragX), y=(v.y + dragY), width=max(100, v.width), height=max(100, v.height), zoom=cameraZoom, panX=canvasX, panY=canvasY)`);
  if (!native.includes('SnapGuides(') || native.includes('studio-marks')) throw Error('Cannot adapt Studio marks');
  await writeFile(file, 'use SnapGuides, StudioSnapTarget from "./mac-guides.contract"\n' + native);
  const manifest = resolve(app, 'app.json');
  const config = JSON.parse(await readFile(manifest, 'utf8'));
  config.modules = config.modules.filter((name: string) => name !== 'studio-marks');
  await writeFile(manifest, JSON.stringify(config));
}
