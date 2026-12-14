// The publisher reads the preview list once per document. Only a successful
// connection can request a new document. Do not replay the library write.
const handoff = 'exact-design:prepared-preview';

export function runtimePreviews(signal, send) {
  const policy = document.querySelector('script[data-preview-origins]');
  if (!policy || window !== window.top) return;
  const allowed = new Set(policy.dataset.previewOrigins.split(' '));
  const prepared = sessionStorage.getItem(handoff);
  sessionStorage.removeItem(handoff);
  if (prepared === location.href) send('message', 'resume-preview');
  const pending = new Map();
  let retrySetup;
  let navigating = false;
  async function register(project) {
    const response = await fetch('/_preview-project', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ project }), signal,
    });
    if (!response.ok) return null;
    const { bridge } = await response.json();
    return !allowed.has(bridge);
  }
  return async (operation, args, result) => {
    if (operation === 'library') retrySetup = undefined;
    const setup = operation === 'library' && result.ok && result.onboard;
    const connected = operation === 'connection' && ['ok', 'unverified'].includes(result.state);
    // Refresh screens only reads routes. An offline prepare already opened
    // the workspace, so reuse its handoff when those routes become available.
    const retry = operation === 'discover' && !result.error && location.pathname === '/setup' &&
      retrySetup && result.owner === retrySetup.address ? retrySetup : undefined;
    if (!setup && !connected && !retry) return;
    const address = setup ? args[3] : retry ? retry.address : result.url;
    if (!URL.canParse(address)) return;
    const url = new URL(address);
    if (url.protocol !== 'http:' || !['localhost','127.0.0.1','[::1]'].includes(url.hostname)) return;
    const current = new URL(location.href);
    if (connected && (current.pathname !== '/' || current.searchParams.has('connect') ||
      (current.searchParams.has('project') && current.searchParams.get('project') !== result.key))) return;
    let target = retry?.target;
    if (setup) {
      target = new URL('/', location.origin);
      target.searchParams.set('project', result.project);
      target.searchParams.set('resumePreview', address);
      target.searchParams.set('name', args[2]);
      target.searchParams.set('viewports', current.searchParams.get('viewports') || '');
      if (current.searchParams.get('layout') === 'collage') target.searchParams.set('layout', 'collage');
    }
    if (!pending.has(address)) pending.set(address, register(address));
    const reload = await pending.get(address).catch(() => null);
    if (reload === null) pending.delete(address);
    if (navigating || signal.aborted || location.href !== current.href || (retry && retry !== retrySetup)) return;
    if (reload === null && setup) retrySetup = { address, target };
    if (!reload) return;
    navigating = true;
    if (target) {
      // SPA navigation would keep the old policy. Exact URLs decode spaces
      // as %20 and reserve a literal plus for project names.
      history.replaceState(null, '', target.href.replaceAll('+', '%20'));
      sessionStorage.setItem(handoff, location.href);
    }
    location.reload();
  };
}
