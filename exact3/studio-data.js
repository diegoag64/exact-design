import { createStudioService } from '../studio/studio-service';
import { request, subscribe } from './transport';

const storage = {
  fs: {
    async mkdir() {},
    async readdir(dir) {
      return [
        ...new Set(
          Object.keys(localStorage)
            .filter((k) => k.startsWith(dir + '/'))
            .map((k) => k.slice(dir.length + 1).split('/')[0]),
        ),
      ];
    },
    async readFile(key) {
      const data = localStorage.getItem(key);
      if (data === null) throw Object.assign(Error('Missing file'), { code: 'ENOENT' });
      return new TextEncoder().encode(data);
    },
    async atomicWriteFile(key, bytes) {
      localStorage.setItem(key, new TextDecoder().decode(bytes));
    },
  },
};

// The publisher sorts JSON fields. Restore positional arguments from the
// parsed source declarations, independently of field order on the wire.
export async function connect(send, signal) {
  const worker = navigator.serviceWorker;
  const operations = createStudioService(STUDIO_HELPER, () => request);
  const streams = new Map();
  const sources = STUDIO_SOURCES;
  localStorage.getItem('app:/data/projects.json');
  signal.addEventListener('abort', () => {
    for (const stream of streams.values()) stream.controller.abort();
  });

  async function read(name, args) {
    const previous = streams.get(name);
    if (previous && previous.key === JSON.stringify(args)) return previous.latest;
    previous?.controller.abort();
    streams.delete(name);
    const result = await operations[name](args, storage);
    signal.throwIfAborted();
    if (name === 'expoSetup') {
      streams.get('expo')?.controller.abort();
      streams.delete('expo');
    }
    if (!result?.stream) return result;

    // Re-reading a stream returns its latest snapshot. Only a new input
    // should start another capture, simulator run or chat subscription.
    const controller = new AbortController();
    const current = { key: JSON.stringify(args), controller };
    streams.set(name, current);
    current.latest = new Promise((resolve, reject) => {
      const publish = (value) => {
        if (value == null || controller.signal.aborted) return;
        if (current.received) {
          current.latest = value;
          send('message', name);
        } else {
          current.received = true;
          resolve(value);
        }
      };
      controller.signal.addEventListener('abort', () => reject(controller.signal.reason));
      subscribe(result.stream, controller.signal, publish).then(() => {
        if (!current.received) reject(Error('No initial snapshot'));
      }, reject);
    });
    return current.latest;
  }

  worker.addEventListener('message', async (event) => {
    const [port] = event.ports;
    if (!port || event.source !== worker.controller || event.origin !== location.origin) return;
    const { operation, body } = event.data;
    try {
      if (!Object.hasOwn(sources, operation) || !Object.hasOwn(operations, operation) ||
          !sources[operation].every((key) => Object.hasOwn(body, key)))
        throw Error('Invalid Studio source request');
      const value = await read(operation, sources[operation].map((key) => body[key]));
      port.postMessage({ status: 200, value });
    } catch (error) {
      if (error.name !== 'AbortError') console.error(operation, error);
      port.postMessage({ status: error.name === 'AbortError' ? 409 : 500 });
    } finally {
      port.close();
    }
  }, { signal });

  const registration = await worker.register('/studio-worker.js');
  await worker.ready;
  if (worker.controller !== registration.active) {
    await new Promise((resolve) => worker.addEventListener('controllerchange', resolve, { once: true, signal }));
  }
  if (worker.controller !== registration.active) throw Error('Studio worker did not take control');
  if (!signal.aborted) send('load');
}
