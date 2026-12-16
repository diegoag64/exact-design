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

// Exact3 permits publication without the TypeScript tool pack. Both the
// project check and source writes require the full signature check.
export function blocksPublication(item: { severity: string, id: string }) {
  return item.severity === 'error' || item.id === 'web.ts-check-skipped';
}

async function check(dir: string, command: string[]) {
  const proc = Bun.spawn(command, {
    cwd: dir, env: { ...process.env, EXACT_ROOT: sdk }, stdout: 'pipe', stderr: 'pipe',
  });
  const timer = setTimeout(() => proc.kill(), 60000);
  try {
    const [out, err, code] = await Promise.all([
      new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited,
    ]);
    if (!out.trim()) throw Error(err.trim().slice(0, 500) || 'Exact3 validation did not finish.');
    const report = JSON.parse(out);
    const findings = Array.isArray(report) ? report : report.findings;
    const error = findings.find(blocksPublication);
    if (error?.id === 'web.ts-check-skipped')
      throw Error('TypeScript signatures were not checked. Run bun run setup:exact3 and restart Studio.');
    if (code !== 0 || error) throw Error(error?.message ?? findings[0]?.message ?? 'Exact3 validation failed');
  } finally {
    clearTimeout(timer);
  }
}

export async function validate(dir: string, changes: Record<string, string | null>) {
  const stage = await mkdtemp(resolve(tmpdir(), 'design-validate-'));
  try {
    const before = await copyInputs(dir, stage);
    for (const [file, source] of Object.entries(changes)) {
      if (!/^[\w.-]+\.(contract|forma)$/.test(file)) throw Error('Invalid Exact3 edit path.');
      if (source === null) await rm(resolve(stage, file));
      else await writeFile(resolve(stage, file), source);
    }
    // Web checks required exports. The launcher’s compiler also rejects
    // extra exports, for example after removing the last use of a resource.
    await check(stage, [cli, 'check', 'web', 'app.contract', '--json']);
    await check(stage, [bin + '/contract', 'build', 'app.contract', '--target', 'web', '--json', '--errors-only']);
    // The launcher also parses files outside the import graph.
    metadata(stage, Object.keys((await inputs(stage)).files)
      .filter(file => !file.includes('/') && file.endsWith('.contract')));
    if ((await inputs(dir)).version !== before.version)
      throw Error('The source changed during validation. Read it again.');
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
}
