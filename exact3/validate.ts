import { cli } from './sdk.mjs';
import { inputs } from './inputs';

// The SDK checks all unsaved buffers in one compiler session, including
// web admission. A staged project takes the same gate without overlays.
export async function validate(dir: string, buffers?: Record<string, string>) {
  const before = await inputs(dir);
  const args = [cli, 'check', 'web', 'app.contract', '--json'];
  if (buffers) args.push('--overlays-stdin');
  const check = Bun.spawn(args, {
    cwd: dir, stdout: 'pipe', stderr: 'inherit',
    stdin: buffers ? new Blob([JSON.stringify({
      buffers: Object.entries(buffers).map(([path, source]) => ({ path, source })),
    })]) : 'ignore',
  });
  const timer = setTimeout(() => check.kill(), 60000);
  try {
    const [report, code] = await Promise.all([new Response(check.stdout).json(), check.exited]);
    const error = report.findings.find((item: { severity: string }) => item.severity === 'error');
    if (code !== 0 || error) throw Error(error?.message ?? 'Web publication refused');
    if ((await inputs(dir)).version !== before.version)
      throw Error('The source changed during validation. Read it again.');
  } finally {
    clearTimeout(timer);
  }
}
