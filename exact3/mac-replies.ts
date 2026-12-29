import { cp, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { target } from './sdk.mjs';

// The pinned native publisher flattens Markdown (expo/exact#4854). Carry the
// same reader records as modules/web/reply.js to a native label.
type Reader = {
  memory: WebAssembly.Memory;
  prepare(size: number): number;
  parse(): number;
  size(): number;
};

export async function replyFormatter(path = resolve(target, 'reader.wasm')) {
  const reader = await readFile(path).then(bytes => WebAssembly.instantiate(bytes))
    .then(result => result.instance.exports as unknown as Reader).catch(() => null);
  const encoder = new TextEncoder();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  function runs(text: string) {
    if (!reader || !text || text.length > 16384) return '';
    const bytes = encoder.encode(text);
    if (bytes.length > 16384) return '';
    try {
      // The input buffer belongs to this instance. Never yield between calls.
      const address = reader.prepare(bytes.length);
      if (!address) return '';
      new Uint8Array(reader.memory.buffer, address, bytes.length).set(bytes);
      const start = reader.parse();
      if (!start) return '';
      const view = new DataView(reader.memory.buffer, start, reader.size());
      const pieces = [];
      for (let pos = 0; pos < view.byteLength;) {
        const flags = view.getUint8(pos);
        // Flatten structural elements and keep the styled text runs.
        if (flags === 128) {
          pos += 5 + view.getUint32(pos + 1, true);
          continue;
        }
        if (flags === 129) {
          pos++;
          continue;
        }
        if (pieces.length >= 512) return '';
        const weight = view.getUint16(pos + 1, true);
        const scale = view.getFloat32(pos + 3, true);
        const length = view.getUint32(pos + 7, true);
        pos += 11;
        if (length > view.byteLength - pos) return '';
        pieces.push({
          text: decoder.decode(new Uint8Array(view.buffer, start + pos, length)),
          weight, scale, italic: !!(flags & 1), mono: !!(flags & 2), strike: !!(flags & 4),
        });
        pos += length;
      }
      return pieces.length ? JSON.stringify(pieces) : '';
    } catch {
      return '';
    }
  }
  return (chat: { entries: { kind: string; text: string }[] }) => ({
    ...chat,
    entries: chat.entries.map(entry => ({
      ...entry, replyRuns: entry.kind === 'text' ? runs(entry.text) : '',
    })),
  });
}

// The probe inlines the same ChatEntry type and reply binding in its main file.
export async function stageMacReplies(app: string, name = 'chat.contract') {
  const file = resolve(app, name);
  const source = await readFile(file, 'utf8');
  let native = source.replace('type ChatEntry = {', 'type ChatEntry = {\n  replyRuns: string,')
    .replace(/^( +)studio-reply reply=e\.text$/m, `$1if e.replyRuns != "":
$1  reply-text(runs=e.replyRuns, source=e.text, width="100%", min-height=20, flex-shrink=0)
$1else:
$1  text e.text`);
  if (!native.includes('type ChatEntry = {\n  replyRuns: string,') ||
      !native.includes('if e.replyRuns != "":') || native.includes('studio-reply'))
    throw Error('Cannot adapt Studio replies');
  // Web sets overflow in the editor stylesheet. AppKit needs it in the
  // layout, with a marker inside the same scroll target used by Send.
  if (name === 'chat.contract') {
    native = native.replace('column id="chat-scroll"', 'scroll id="chat-scroll"')
      .replace(/^( +)column id="chat-end" height=7$/m, `$&:
$1  transcript-end(active=(open && !covered), width=1, height=1)`);
    if (!native.includes('scroll id="chat-scroll"') || !native.includes('transcript-end('))
      throw Error('Cannot adapt Studio transcript');
  }
  await cp(resolve(import.meta.dir, 'reply-text'), resolve(app, 'modules/reply-text'), { recursive: true });
  await writeFile(file, 'use reply-text, transcript-end from "local/reply-text"\n' + native);
  const manifest = resolve(app, 'app.json');
  const config = JSON.parse(await readFile(manifest, 'utf8'));
  config.packages ??= [];
  config.packages.push('local/reply-text');
  config.modules = config.modules.filter((tag: string) => tag !== 'studio-reply');
  await writeFile(manifest, JSON.stringify(config));
}
