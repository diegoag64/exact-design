// Same-origin Exact3 sources belong to the tab that made the request. Keep
// the editor and its file handles there, even if the worker is restarted.
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
self.addEventListener('message', (event) => {
  if (event.data === 'claim' && event.source?.type === 'window' &&
      event.source.frameType === 'top-level' && event.origin === self.location.origin)
    event.waitUntil(self.clients.claim());
});
self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || !url.pathname.startsWith('/_studio/')) return;
  event.respondWith(handle(event, url.pathname.slice('/_studio/'.length)));
});

async function handle({ clientId, request }, operation) {
  if (request.method !== 'POST' || request.headers.get('content-type') !== 'application/json')
    return new Response(null, { status: 400 });
  const client = clientId && (await self.clients.get(clientId));
  if (!client || client.type !== 'window' || client.frameType !== 'top-level')
    return new Response(null, { status: 403 });
  const body = await request.json();
  const { port1, port2 } = new MessageChannel();
  let timeout;
  try {
    return await new Promise((resolve) => {
      timeout = setTimeout(() => resolve(new Response(null, { status: 504 })), 125000);
      port1.onmessage = ({ data }) => {
        resolve(Response.json(data.value ?? null, { status: data.status }));
      };
      client.postMessage({ operation, body }, [port2]);
    });
  } finally {
    clearTimeout(timeout);
    port1.close();
  }
}
