import { copyFile, cp, readFile, rename, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { readRoutes } from '../tools/discovery-server';
import { localPreview, projectUrl } from '../studio/project';
import { bridgeFor, bridgePort } from '../tools/element-bridge';

// Only the launcher chooses bridge addresses. Never copy URLs from a manifest into CSP.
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

export function previewMode(args: string[]) {
  const fixed = args.includes('--builtin-previews');
  const module = args.includes('--module-previews');
  const runtime = args.includes('--discover-previews');
  const standalone = ['--build', '--publish-studio', '--publish-ember', '--check-web'].some(flag => args.includes(flag));
  if (module && (fixed || runtime || args.some(arg => arg.startsWith('--preview-project='))))
    throw Error('--module-previews cannot be combined with SDK preview options.');
  if (standalone && runtime) throw Error('--discover-previews requires the development launcher.');
  if (module) return 'module';
  return standalone || (fixed && !runtime) ? 'fixed' : 'discover';
}

// Exact3 emits the declared set in lexical order, independent of launch order.
function origins(projects: Map<string, string>) {
  return [...projects.values()].sort();
}

export async function stagePreviews(source: string, temp: string, projects: Map<string, string>) {
  const app = resolve(temp, 'studio');
  await cp(source, app, { recursive: true });
  const manifest = resolve(app, 'app.json');
  const config = JSON.parse(await readFile(manifest, 'utf8'));
  if (projects.size) {
    config.web_previews = { origins: origins(projects) };
  } else {
    // Direct URLs cannot be declared by the local discovery registry.
    // Adapt just the three frame bindings in the compatibility copy.
    delete config.web_previews;
    config.modules.push('studio-frame');
    const web = resolve(app, 'modules/web');
    await rename(resolve(web, 'index.js'), resolve(web, 'studio.js'));
    for (const name of ['index.js', 'frame.js'])
      await copyFile(resolve(import.meta.dir, 'module-previews', name), resolve(web, name));
    const file = resolve(app, 'app.contract');
    const contract = await readFile(file, 'utf8');
    const frames = contract.replace(/^( +)iframe sandbox="allow-scripts allow-same-origin allow-forms" (.+)(?:\n\1  .+)*/gm,
      block => block.replace(/iframe sandbox="[^"]+"/, 'studio-frame')
        .replace('src=', 'previewUrl=').replace('title=', 'frameTitle=')
        .replace('previewUrl=frame.previewSource', 'previewUrl=frame.previewSource onboarding=true'));
    if (frames === contract || /^ +iframe /m.test(frames)) throw Error('Cannot adapt the Studio preview bindings');
    await writeFile(file, frames);
  }
  await writeFile(manifest, JSON.stringify(config));
  return app;
}

// Only the development server extends an already published document, and
// only after a new local project passes registration.
function previewDocument(html: string, previous: string, next: string) {
  const scripts = html.match(/<script type="module" src="\/exact-preview\.[a-f0-9]{12}\.mjs" data-preview-origins="/g);
  if (scripts?.length !== 1) throw Error('Unexpected Exact3 preview policy');
  for (const prefix of ['<meta http-equiv="Content-Security-Policy" content="frame-src ',
    scripts[0]]) {
    const tag = prefix + previous + '">';
    if (html.split(prefix).length !== 2 || !html.includes(tag))
      throw Error('Unexpected Exact3 preview policy');
    html = html.replace(tag, prefix + next + '">');
  }
  return html;
}

export function previewRegistry(initial: Map<string, string>, port: number, attach?: (origin: string) => Promise<unknown>) {
  const editor = 'http://127.0.0.1:' + port;
  const original = origins(initial).join(' ');
  const projects = new Map(initial);
  return {
    async register(req: Request) {
      if (req.method !== 'POST' || req.headers.get('origin') !== editor ||
          req.headers.get('content-type') !== 'application/json') return new Response(null, { status: 403 });
      try {
        const { project } = await req.json();
        const origin = new URL(projectUrl(project)).origin;
        if (!projects.has(origin)) {
          // Validate the address before requesting its manifest. Only local apps
          // with readable routes can add a bridge to subsequent documents.
          previewProjects([...projects.keys(), origin], port);
          await attach?.(origin);
          await readRoutes(origin);
          // Another tab may have registered a project during the read.
          const next = previewProjects([...projects.keys(), origin], port);
          const bridge = bridgeFor(origin);
          bridge.previewEditor = editor;
          projects.set(origin, next.get(origin)!);
        }
        return Response.json({ bridge: projects.get(origin) });
      } catch {
        return Response.json({ error: 'Choose a local HTTP app with a separate, available bridge port.' }, { status: 400 });
      }
    },
    async document(file: Blob) {
      if (projects.size === initial.size) return file;
      const html = previewDocument(await file.text(), original, origins(projects).join(' '));
      return new Blob([html], { type: file.type });
    },
  };
}
