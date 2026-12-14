import { cp, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { localPreview, projectUrl } from '../studio/project';
import { bridgePort } from '../tools/element-bridge';

// Only launcher arguments can add projects. A connect link or a discovered
// manifest cannot grant itself a place in the document's frame policy.
export function previewProjects(values: string[], port: number) {
  const projects = new Map<string, string>();
  for (const value of values) {
    const origin = new URL(projectUrl(value)).origin;
    if (!localPreview(origin)) throw Error('Preview projects must be loopback HTTP origins');
    projects.set(origin, 'http://127.0.0.1:' + bridgePort(origin));
  }
  const reserved = new Set([port, port + 2]);
  for (const project of projects.keys()) {
    const appPort = Number(new URL(project).port || 80);
    if (reserved.has(appPort)) throw Error('Conflicting project port: ' + project);
    reserved.add(appPort);
  }
  for (const bridge of projects.values()) {
    const proxyPort = Number(new URL(bridge).port);
    if (reserved.has(proxyPort)) throw Error('Conflicting preview bridge: ' + bridge);
    reserved.add(proxyPort);
  }
  return projects;
}

// The pinned publisher emits one origin for bound URLs. Its frame runtime
// reads a space-separated list. Keep CSP and the SDK list identical, and
// refuse a changed publisher format before writing any documents.
export async function publishPreviewPolicy(site: string, projects: Map<string, string>) {
  if (projects.size < 2) return;
  const origins = [...projects.values()];
  const files = new Map<string, string>();
  for await (const path of new Bun.Glob('**/*.html').scan({ cwd: site, absolute: true })) {
    let html = await readFile(path, 'utf8');
    for (const prefix of ['<meta http-equiv="Content-Security-Policy" content="frame-src ',
      '<script type="module" src="/exact-preview.mjs" data-preview-origins="']) {
      const tag = prefix + origins[0] + '">';
      if (html.split(prefix).length !== 2 || !html.includes(tag))
        throw Error('Unexpected Exact3 preview policy in ' + path);
      html = html.replace(tag, prefix + origins.join(' ') + '">');
    }
    files.set(path, html);
  }
  if (!files.size) throw Error('Missing Exact3 preview documents');
  for (const [path, html] of files) await writeFile(path, html);
}

export async function stagePreviews(source: string, temp: string, bridge: string) {
  const app = resolve(temp, 'paired');
  await cp(source, app, { recursive: true });
  const manifest = resolve(app, 'app.json');
  const config = JSON.parse(await readFile(manifest, 'utf8'));
  config.web_previews = { origin: bridge };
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
