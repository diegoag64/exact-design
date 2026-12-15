import { localPreview } from '../studio/project';
import { runtimePreviews } from './runtime-previews';
import { createStudioService } from '../studio/studio-service';
import { request, subscribe } from './transport';
export { mountMarks } from './studio-marks';
export { mountEditor } from './studio-preview';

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
  let preview;
  const operations = createStudioService(STUDIO_HELPER, () => request);
  const streams = new Map();
  const sources = STUDIO_SOURCES;
  localStorage.getItem('app:/data/projects.json');
  signal.addEventListener('abort', () => {
    for (const stream of streams.values()) stream.controller.abort();
  });

  // A local bridge can be registered on demand. A direct remote URL
  // cannot, so tell the affected screen how to open it instead.
  const needsModule = url => STUDIO_DISCOVER && !!url && !localPreview(url);
  async function read(name, args) {
    const previous = streams.get(name);
    if (previous && previous.key === JSON.stringify(args)) return previous.latest;
    previous?.controller.abort();
    streams.delete(name);
    const result = await operations[name](args, storage);
    signal.throwIfAborted();
    if (preview) await preview(name, args, result);
    if (name === 'discover') return { ...result, needsModule: needsModule(result.owner) };
    if (name === 'document' || name === 'scene') return {
      ...result, needsModule: needsModule(result.previewSource),
      views: result.views.map(view => ({ ...view, needsModule: needsModule(view.previewSource) })),
    };
    if (name === 'expoSetup') {
      streams.get('expo')?.controller.abort();
      streams.delete('expo');
    }
    if (name === 'design') return { caller: '', ...result };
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

  // Hard reload bypasses the existing worker without activating a new one.
  // Listen before requesting control, and surface a failed startup to Contract.
  const startup = AbortSignal.any([signal, AbortSignal.timeout(10000)]);
  await new Promise((resolve, reject) => {
    startup.addEventListener('abort', () => reject(startup.reason), { once: true });
    worker.register('/studio-worker.js').then(() => worker.ready).then((registration) => {
      if (startup.aborted) return;
      const check = () => {
        if (worker.controller && worker.controller === registration.active) {
          worker.removeEventListener('controllerchange', check);
          resolve();
        }
      };
      worker.addEventListener('controllerchange', check, { signal: startup });
      if (!worker.controller) registration.active.postMessage('claim');
      check();
    }).catch(reject);
  });
  if (signal.aborted) return;
  if (STUDIO_DISCOVER) preview = runtimePreviews(signal, send);
  send('load');
}
