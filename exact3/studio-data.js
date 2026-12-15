import { runtimePreviews } from './runtime-previews';
import { dataSession } from './data-session';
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

export async function connect(send, signal) {
  const worker = navigator.serviceWorker;
  let preview;
  localStorage.getItem('app:/data/projects.json');
  const dispatch = dataSession({
    helper: STUDIO_HELPER, sources: STUDIO_SOURCES, storage, send, signal,
    get preview() { return preview; },
  });

  worker.addEventListener('message', async (event) => {
    const [port] = event.ports;
    if (!port || event.source !== worker.controller || event.origin !== location.origin) return;
    const { operation, body } = event.data;
    try {
      const value = await dispatch(operation, body);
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
