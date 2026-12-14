import { cp, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { bridgePort } from '../tools/element-bridge';

// The publisher sets one frame-src for the whole document. Only use this
// projection for a Studio explicitly paired with a single local app.
export async function stagePreviews(source: string, temp: string, project: string) {
  const app = resolve(temp, 'paired');
  await cp(source, app, { recursive: true });
  const manifest = resolve(app, 'app.json');
  const config = JSON.parse(await readFile(manifest, 'utf8'));
  config.web_previews = { origin: 'http://127.0.0.1:' + bridgePort(project) };
  await writeFile(manifest, JSON.stringify(config));

  // Keep layout, keys and handlers in the shared Contract. The module and
  // iframe use different names for the URL and title bindings.
  const file = resolve(app, 'app.contract');
  const contract = await readFile(file, 'utf8');
  const frames = contract.replace(/^( +)studio-frame (.+)(?:\n\1  .+)*/gm, block => block
    .replace('studio-frame ', 'iframe sandbox="allow-scripts allow-same-origin allow-forms" ')
    .replace('previewUrl=', 'src=').replace('frameTitle=', 'title=').replace(' onboarding=true', ''));
  if (frames === contract || /studio-frame |previewUrl=|frameTitle=/.test(frames))
    throw Error('Cannot project the Studio preview bindings');
  await writeFile(file, frames);
  return app;
}
