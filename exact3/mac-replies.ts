import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { target } from './sdk.mjs';

// Use the publisher's actual admission rules (including links, atoms and the
// piece limit). Exact's native text renderer handles layout and formatting.
type Reader = {
  memory: WebAssembly.Memory;
  prepare(size: number): number;
  parse(): number;
};

export async function replyFormatter(path = resolve(target, 'reader.wasm')) {
  const reader = await readFile(path).then(bytes => WebAssembly.instantiate(bytes))
    .then(result => result.instance.exports as unknown as Reader).catch(() => null);
  const encoder = new TextEncoder();
  function accepts(text: string) {
    if (!reader || !text || text.length > 16384) return false;
    const bytes = encoder.encode(text);
    if (bytes.length > 16384) return false;
    try {
      // The input buffer belongs to this instance. Never yield between calls.
      const address = reader.prepare(bytes.length);
      if (!address) return false;
      new Uint8Array(reader.memory.buffer, address, bytes.length).set(bytes);
      return reader.parse() !== 0;
    } catch {
      return false;
    }
  }
  return (chat: { entries: { kind: string; text: string }[] }) => ({
    ...chat,
    entries: chat.entries.map(entry => ({
      ...entry, markdown: entry.kind === 'text' && accepts(entry.text),
    })),
  });
}

// The probe inlines the same ChatEntry type and reply binding in its main file.
export async function stageMacReplies(app: string, name = 'chat.contract') {
  const file = resolve(app, name);
  const source = await readFile(file, 'utf8');
  const native = source.replace('type ChatEntry = {', 'type ChatEntry = {\n  markdown: bool,')
    .replace(/^( +)studio-reply reply=e\.text$/m, `$1if e.markdown:
$1  text e.text markup="markdown"
$1else:
$1  text e.text`);
  if (!native.includes('type ChatEntry = {\n  markdown: bool,') ||
      !native.includes('if e.markdown:') || native.includes('studio-reply'))
    throw Error('Cannot adapt Studio replies');
  await writeFile(file, native);
  const manifest = resolve(app, 'app.json');
  const config = JSON.parse(await readFile(manifest, 'utf8'));
  config.modules = config.modules.filter((tag: string) => tag !== 'studio-reply');
  await writeFile(manifest, JSON.stringify(config));
}
