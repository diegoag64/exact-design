import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { cli, sdk, target } from './sdk.mjs';
import { copyInputs, inputs } from './inputs';

const bin = resolve(target, 'debug');

export function metadata(dir: string, files: string[]) {
  const result = Bun.spawnSync([bin + '/design-metadata', ...files], {
    cwd: dir, env: { ...process.env, EXACT_ROOT: sdk },
  });
  if (!result.success) throw Error('Cannot read Contract service parameters and routes. ' +
    result.stderr.toString().trim().slice(0, 500));
  return JSON.parse(result.stdout.toString());
}

async function check(dir: string, args: string[], buffers?: Record<string, string>) {
  const proc = Bun.spawn(args, {
    cwd: dir, env: { ...process.env, EXACT_ROOT: sdk }, stdout: 'pipe', stderr: 'pipe',
    stdin: buffers ? new Blob([JSON.stringify({
      buffers: Object.entries(buffers).map(([path, source]) => ({ path, source })),
    })]) : 'ignore',
  });
  const timer = setTimeout(() => proc.kill(), 60000);
  try {
    const [out, err, code] = await Promise.all([
      new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited,
    ]);
    if (!out.trim()) throw Error(err.trim().slice(0, 500) || 'Exact3 validation did not finish.');
    const report = JSON.parse(out);
    const diagnostics = Array.isArray(report) ? report : report.findings;
    const error = diagnostics.find((item: { severity: string }) => item.severity === 'error');
    if (code !== 0 || error) throw Error(error?.message ?? diagnostics[0]?.message ?? 'Web publication refused');
  } finally {
    clearTimeout(timer);
  }
}

export async function validate(dir: string, changes: Record<string, string | null>) {
  const stage = await mkdtemp(resolve(tmpdir(), 'design-validate-'));
  try {
    const before = await copyInputs(dir, stage);
    const buffers: Record<string, string> = {};
    let overlay = true;
    for (const [file, source] of Object.entries(changes)) {
      if (!/^[\w.-]+\.(contract|forma)$/.test(file)) throw Error('Invalid Exact3 edit path.');
      if (source !== null && file.endsWith('.contract') && Object.hasOwn(before.files, file))
        buffers[file] = source;
      else overlay = false;
      if (source === null) await rm(resolve(stage, file));
      else await writeFile(resolve(stage, file), source);
    }
    // Web admission alone skips TypeScript signatures and unimported files.
    // Require both gates the live launcher uses, even for overlay-only edits.
    await check(stage, [bin + '/contract', 'build', 'app.contract', '--target', 'web', '--json', '--errors-only']);
    metadata(stage, Object.keys((await inputs(stage)).files)
      .filter(file => !file.includes('/') && file.endsWith('.contract')));
    const args = [cli, 'check', 'web', 'app.contract', '--json'];
    if (overlay) await check(dir, [...args, '--overlays-stdin'], buffers);
    else await check(stage, args);
    if ((await inputs(dir)).version !== before.version)
      throw Error('The source changed during validation. Read it again.');
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
}
