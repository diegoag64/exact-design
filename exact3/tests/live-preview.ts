import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { ElementBridge } from '../../tools/element-bridge';

export async function testLivePreview(dir: string) {
  let escaped = false;
  let redirected = false;
  const second = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch(req) {
    if (new URL(req.url).pathname === '/escape') escaped = true;
    return new Response(`<html><head></head><body><script>
      document.title = localStorage.getItem('project') ? 'Leaked' : 'Isolated';
    </script></body></html>`, { headers: { 'content-type': 'text/html' } });
  } });
  const other = new ElementBridge(second.url.origin);
  const project = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch(req) {
    if (new URL(req.url).pathname === '/redirect') {
      redirected = true;
      return Response.redirect(other.origin + '/escape');
    }
    return new Response(`<html><head><style data-exact-design-hold></style></head>
      <body><button onclick="document.title='Clicked'">Click</button><script>
        localStorage.setItem('project', 'first');
        addEventListener('load', () => setTimeout(() => {
          document.title = 'Settled';
          document.querySelector('[data-exact-design-hold]').remove();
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
      { stdout: 'inherit', stderr: 'inherit' });
    if (await run.exited !== 0 || escaped || !redirected) throw Error('Live navigation check failed');
    if (!bridge.frames.has('native-test')) throw Error('No inspector frame reported to the bridge');
    console.log('PASS inspector registration on the project bridge');
  } finally {
    for (const server of [bridge.server, other.server, project, second]) server.stop(true);
  }
}
