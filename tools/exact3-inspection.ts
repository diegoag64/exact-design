// Only the launcher registers local builds. Preview packets supply a site
// index and instance, never a writable file name, digest or source position.
import type { SourceChange } from './change-set';
import type { HeldBuild } from './app-builds';
import type { ElementBridge, ElementNode } from './element-bridge';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';

type Address = { file: string; line: number; col: number };
type Binding = { at?: Address; attr?: string; row: string; origin: string; state?: string };
type Node = Address & { component: string; chain?: Address[]; bindings: Binding[] };
type MapData = { nodes: Node[]; digest: string; component_uses?: Address[] };

// The publisher emits compact keys for simple components and JSON frames
// for scoped rows. Only the last component frame names the immediate use.
function mountedUse(key: unknown) {
  if (typeof key !== 'string') return;
  const match = /^(?:n\d+|m\d+-\d+)(.*)$/s.exec(key);
  if (!match) return;
  const path = match[1];
  if (!path.startsWith('[')) {
    const compact = /:u(\d+)$/.exec(path);
    return compact ? Number(compact[1]) : undefined;
  }
  try {
    const frames = JSON.parse(path);
    if (!Array.isArray(frames)) return;
    const use = frames.findLast(frame => Array.isArray(frame) && frame[0] === 'u');
    if (Number.isSafeInteger(use?.[1])) return use[1] as number;
  } catch {
    // An unknown key format leaves the declaration available without a caller.
  }
}

// Inline calls are listed nearest first. Preview keys can only select a
// display hint from the compiler map, never a writable binding.
function caller(map: MapData, source: Node, instance: unknown[]) {
  const use = mountedUse(instance.at(-1));
  const at = source.chain?.[0] ?? (use === undefined ? undefined : map.component_uses?.[use]);
  return at ? `${at.file}:${at.line}:${at.col}` : '';
}

// Imported declarations can use absolute paths while the entry is relative.
// Only map exact paths from the compiler to known project files. A basename
// alone could turn an unrelated declaration into a writable address.
export function projectMap(map: MapData, dir: string, paths: string[]) {
  const names = new Map(paths.map(path => [resolve(dir, path), path]));
  function local(at: Address) {
    at.file = names.get(resolve(dir, at.file)) ?? at.file;
  }
  for (const node of map.nodes) {
    local(node);
    node.chain?.forEach(local);
    for (const binding of node.bindings) if (binding.at) local(binding.at);
  }
  map.component_uses?.forEach(local);
  return map;
}

export type Build = {
  /** Static files emitted by the web publisher for the active or held build. */
  assetPaths?: (before: string) => string[];
  dev?: import('../exact3/dev-server').DevSource;
  dir: string;
  map: MapData;
  files: Record<string, string>;
  ir: unknown;
  compiler: string;
  sdk: string;
  hold: (changes?: SourceChange[]) => Promise<HeldBuild>;
};
export const builds = new Map<string, Build>();
// A preview can simulate a selection without gaining a writable project.
export type Inspection = (body: any) => any;
export const previewInspections = new Map<string, Inspection>();
export async function digests(dir: string, files: string[]) {
  const entries = await Promise.all(
    files.map(async (file) => [
      file,
      createHash('sha256')
        .update(await readFile(resolve(dir, file)))
        .digest('hex'),
    ]),
  );
  return Object.fromEntries(entries);
}

export class LocalInspection {
  private selection?: { node: ElementNode; plan: string; build: string };
  private inspected = new Set<string>();
  constructor(private origin: string) {}
  pick(node: ElementNode, plan: string, build: string) {
    this.selection = { node, plan, build };
  }
  call(body: any, bridge: ElementBridge | null) {
    const build = builds.get(this.origin);
    if (!build) throw Error('The Exact3 app has stopped.');
    const { map, files, dir, ir } = build;
    if (body.method === 'hello') return { local: true, app: dir, files, builds: [] };
    if (body.method === 'inspect') {
      for (const frame of bridge?.frames.values() ?? []) {
        if (frame.build === body.build) {
          this.inspected.add(frame.frame);
          bridge?.send(frame.frame, 'inspect', 'on');
        }
      }
      return {};
    }
    if (body.method === 'describe') return { ir };
    if (body.method) throw Error('Unsupported local inspection method.');
    const picked = this.selection;
    this.selection = undefined;
    const events = [];
    if (picked && picked.plan === map.digest) {
      const { node } = picked,
        source = map.nodes[node.site];
      if (source) {
        const rows = source.bindings
          .filter((b) => b.at && b.attr)
          .map((b) => ({
            ...b,
            name: b.row,
            source: 'authored',
            at: { ...b.at, sha256: files[b.at!.file] },
          }));
        events.push({
          event: 'selection',
          build: picked.build,
          site: node.site,
          instance: node.instance,
          caller: caller(map, source, node.instance),
          source,
          rows,
        });
      }
    }
    return { epoch: build.dev?.run ?? this.origin, seq: 0, files, events };
  }
  close(bridge: ElementBridge | null) {
    for (const frame of this.inspected) bridge?.send(frame, 'inspect', 'off');
  }
}

// Keep token planning on Exact3's read-only proposal path. The existing change
// set writer checks digests and compiles the full batch before replacing files.
export async function propose(build: Build, ops: object[]) {
  const proc = Bun.spawn([build.compiler, 'forma', 'serve', '--stdio', build.dir], {
    cwd: build.dir,
    env: { ...process.env, EXACT_ROOT: build.sdk },
    stdin: new Blob([JSON.stringify({ id: 1, method: 'propose', texts: true, ops }) + '\n']),
    stdout: 'pipe',
    stderr: 'pipe',
  });
  const [text, error, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  if (code !== 0) throw Error(error || 'Exact3 could not plan the theme change.');
  const reply = JSON.parse(text);
  if (!reply.ok) throw Error(reply.error?.message ?? 'Exact3 refused this change.');
  return reply.ok.texts;
}
