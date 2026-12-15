import { eventMessages } from '../tools/event-stream';

// The shared editor uses the Contract fetch extension. Hand a stream descriptor to the
// resource so it can cancel the subscription as soon as the inputs change.
export function request(url, options = {}) {
  const { exactStream, exactTimeout, ...init } = options;
  if (exactStream) return Promise.resolve({ stream: { url, options } });
  if (exactTimeout) init.signal = AbortSignal.timeout(exactTimeout);
  return fetch(url, init);
}

export async function subscribe({ url, options }, signal, publish) {
  try {
    const response = await fetch(url, { ...options, signal });
    if (!response.ok) throw Error(response.statusText);
    for await (const msg of eventMessages(response.body)) publish(options.exactStream(msg));
  } catch (error) {
    if (!signal.aborted) publish(options.exactStream({ type: 'error' }));
  }
}
