import { createStudioService } from '../studio/studio-service';
import { request, subscribe } from './transport';

// Each editor owns its workspace model, undo stack and live subscriptions.
// Restore argument order from Contract declarations on both hosts.
export function dataSession(options) {
  const { helper, sources, storage, send, signal } = options;
  const operations = createStudioService(helper, () => request, options.sendChat, options.applyDesign);
  const streams = new Map();
  signal.addEventListener('abort', () => {
    for (const stream of streams.values()) stream.controller.abort();
  });

  const previewHelp = item => options.preview?.help(item.source, item.previewSource) ?? '';
  async function read(name, args) {
    const previous = streams.get(name);
    if (previous && previous.key === JSON.stringify(args)) return previous.latest;
    previous?.controller.abort();
    streams.delete(name);
    const result = await operations[name](args, storage);
    signal.throwIfAborted();
    if (options.preview) await options.preview.update(name, args, result);
    if (name === 'discover') {
      const frame = result.routes.find(route => route.previewSource);
      return { ...result, previewHelp: options.preview?.help(result.owner, frame?.previewSource) ?? '' };
    }
    if (name === 'document' || name === 'scene') return {
      ...result, previewHelp: previewHelp(result),
      views: result.views.map(view => ({ ...view, previewHelp: previewHelp(view) })),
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

  return async (operation, body) => {
    signal.throwIfAborted();
    if (!Object.hasOwn(sources, operation) || !Object.hasOwn(operations, operation) ||
        !body || !sources[operation].every(key => Object.hasOwn(body, key)))
      throw Error('Invalid Studio source request');
    return read(operation, sources[operation].map(key => body[key]));
  };
}
