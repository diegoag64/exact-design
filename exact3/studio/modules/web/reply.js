// The publisher accepts routed transcripts, but its Markdown rows cannot
// include Studio’s interactive changes and tool steps.
// Use the same reader from Exact3 web/src/live_reader.rs for these rows.
let reader;
const sources = new WeakMap();

export async function renderReply(node, text) {
  if (sources.get(node) === text) return;
  sources.set(node, text);
  node.textContent = text;
  if (!text || text.length > 16384) return;
  const bytes = new TextEncoder().encode(text);
  if (bytes.length > 16384) return;
  reader ??= fetch('/studio-reader.wasm')
    .then((response) => response.arrayBuffer())
    .then((module) => WebAssembly.instantiate(module))
    .then(({ instance }) => instance.exports)
    .catch(() => null);
  const wasm = await reader;
  if (!wasm || sources.get(node) !== text) return;
  try {
    // The reader shares one buffer per instance. Finish decoding synchronously
    // before another row can call prepare. A refused value stays literal.
    const address = wasm.prepare(bytes.length);
    new Uint8Array(wasm.memory.buffer, address, bytes.length).set(bytes);
    const start = wasm.parse();
    if (!start) return;
    const view = new DataView(wasm.memory.buffer, start, wasm.size());
    const decoder = new TextDecoder();
    const fragment = document.createDocumentFragment();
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
      if (fragment.childNodes.length >= 512) return;
      const weight = view.getUint16(pos + 1, true);
      const scale = view.getFloat32(pos + 3, true);
      const length = view.getUint32(pos + 7, true);
      pos += 11;
      const span = document.createElement('span');
      if (weight) span.style.fontWeight = String(weight);
      if (scale !== 1) span.style.fontSize = scale + 'em';
      if (flags & 1) span.style.fontStyle = 'italic';
      if (flags & 2) span.style.fontFamily = 'monospace';
      if (flags & 4) span.style.textDecoration = 'line-through';
      span.textContent = decoder.decode(new Uint8Array(view.buffer, start + pos, length));
      fragment.append(span);
      pos += length;
    }
    node.replaceChildren(fragment);
  } catch {
    // Keep the original source visible if the host cannot use the reader.
    reader = Promise.resolve(null);
  }
}
