// app.ts uses the Contract fetch extension. Hand a stream descriptor to the
// resource so it can cancel the subscription as soon as the inputs change.
export function request(url, options = {}) {
  const { exactStream, exactTimeout, ...init } = options;
  if (exactStream) return Promise.resolve({ stream: { url, options } });
  if (exactTimeout) init.signal = AbortSignal.timeout(exactTimeout);
  return fetch(url, init);
}
