import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { Readable } from 'node:stream';
import { createInterface } from 'node:readline';
import { ElementBridge, liveFrames } from '../../tools/element-bridge';

export async function testLivePreview(dir: string) {
  let escaped = false;
  let redirected = 0;
  let downloaded = 0;
  const second = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch(req) {
    if (new URL(req.url).pathname === '/escape') escaped = true;
    return new Response(`<html><head></head><body><script>
      document.title = localStorage.getItem('project') ? 'Leaked' : 'Isolated';
    </script></body></html>`, { headers: { 'content-type': 'text/html' } });
  } });
  const other = new ElementBridge(second.url.origin);
  const project = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch(req) {
    const { pathname: path, search } = new URL(req.url);
    if (path === '/activity') return Response.redirect(project.url.origin + '/activity/' + search, 301);
    if (path === '/nested') escaped = true;
    if (path === '/unavailable') return new Response('App unavailable', { status: 502 });
    if (path === '/file.bin') {
      downloaded++;
      return new Response('data', { headers: { 'content-type': 'application/octet-stream' } });
    }
    if (path === '/redirect') {
      redirected++;
      return Response.redirect(other.origin + '/escape');
    }
    return new Response(`<html><head><style data-exact-design-hold></style></head>
      <body><button onclick="document.title='Clicked'">Click</button><script>
        const previousProject = localStorage.getItem('project');
        localStorage.setItem('project', 'first');
        addEventListener('load', () => setTimeout(() => {
          document.title = previousProject ? 'Leaked' : 'Settled';
          setTimeout(() => document.querySelector("[data-exact-design-hold]").remove(), 100);
        }, 500));
      </script></body></html>`, { headers: { 'content-type': 'text/html' } });
  } });
  const bridge = new ElementBridge(project.url.origin);
  try {
    const file = resolve(dir, 'live.swift');
    await Bun.write(file, [
      `let previewBridgePorts: Set<Int> = [${bridge.server.port}, ${other.server.port}]`,
      await readFile(resolve(import.meta.dir, '../project-preview/macos/LivePreview.swift'), 'utf8'),
      await readFile(resolve(import.meta.dir, 'live-preview.swift'), 'utf8'),
    ].join('\n'));
    const run = Bun.spawn(['xcrun', 'swift', '-swift-version', '6', file, bridge.origin, other.origin],
      { stdout: 'pipe', stderr: 'inherit' });
    let live = false;
    for await (const line of createInterface({ input: Readable.fromWeb(run.stdout) })) {
      if (line === 'check idle canvas') live = liveFrames(bridge.frames).some(frame => frame.frame === 'native-test');
      else console.log(line);
    }
    // Both modes try a cross-bridge redirect at startup and after load, then a download on a loaded page.
    if (await run.exited !== 0 || escaped || redirected !== 4 || downloaded !== 2)
      throw Error(`Live navigation check failed (escaped=${escaped}, redirects=${redirected}, downloads=${downloaded})`);
    if (!live) throw Error('Idle canvas lost its inspector connection');
    console.log('PASS idle canvas remains available to the inspector');
  } finally {
    for (const server of [bridge.server, other.server, project, second]) server.stop(true);
  }
}
