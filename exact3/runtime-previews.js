import { localPreview } from '../studio/project';

// The publisher reads the preview list once per document. Only a successful
// registration can request a new document. Do not replay the library write.
const handoff = 'exact-design:prepared-preview';

// While registration is in flight Studio can replace "/" with the saved
// project's address. A switch to another workspace must still cancel it.
export function samePreviewVisit(start, href, key) {
  if (start.href === href) return true;
  if (!key || start.searchParams.has('project')) return false;
  const named = new URL('/', start.origin);
  named.searchParams.set('project', key);
  // projectLocation can restore Collage from settings even on a bare URL.
  if (named.href === href) return true;
  named.searchParams.set('layout', 'collage');
  return named.href === href;
}

export function runtimePreviews(signal, send) {
  const policy = document.querySelector('script[data-preview-origins]');
  if (!policy || window !== window.top) return;
  const allowed = new Set(policy.dataset.previewOrigins.split(' '));
  const prepared = sessionStorage.getItem(handoff);
  sessionStorage.removeItem(handoff);
  if (prepared === location.href) send('message', 'resume-preview');
  const pending = new Map();
  const failed = new Set();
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
  function registration(origin) {
    if (!pending.has(origin)) {
      failed.delete(origin);
      pending.set(origin, register(origin).catch(() => null).then(reload => {
        if (reload === null) failed.add(origin);
        return reload;
      }));
    }
    return pending.get(origin);
  }

  // Preview URL edits have no project connection. Register the original
  // origins together, never the proxy URLs returned by the preview helper.
  let documentVersion = 0;
  async function direct(result) {
    const version = ++documentVersion;
    // A failed save leaves the edit in memory. Never reload it away.
    const current = new URL(location.href);
    if (current.pathname !== '/' || current.searchParams.has('connect') ||
        (current.searchParams.has('project') && current.searchParams.get('project') !== result.projectKey) ||
        (result.status && result.status !== 'Saved')) return;
    const sources = new Set();
    for (const view of result.views) {
      if (view.route || view.hidden || !localPreview(view.source)) continue;
      const url = new URL(view.source);
      if (!url.username && !url.password) sources.add(url.origin);
    }
    // Keep a refusal while the same screen is being edited. Clearing and
    // re-entering the URL should retry even if the origin hasn't changed.
    for (const origin of failed) {
      if (!sources.has(origin)) pending.delete(origin);
    }
    if (!sources.size) return;
    const changes = await Promise.all([...sources].map(registration));
    if (!changes.includes(true) || navigating || signal.aborted || version !== documentVersion ||
        !samePreviewVisit(current, location.href, result.projectKey)) return;
    navigating = true;
    location.reload();
  }

  function help(source, frame) {
    if (!source) return '';
    if (!localPreview(source)) return 'remote';
    const origin = new URL(source).origin;
    return (frame ? !allowed.has(new URL(frame).origin) : failed.has(origin)) ? origin : '';
  }

  async function update(operation, args, result) {
    if (operation === 'document') return direct(result);
    if (operation === 'library') retrySetup = undefined;
    const setup = operation === 'library' && result.ok && result.onboard;
    const connected = operation === 'connection' && ['ok', 'unverified'].includes(result.state);
    // Refresh screens only reads routes. An offline prepare already opened
    // the workspace, so reuse its handoff when those routes become available.
    const retry = operation === 'discover' && !result.error && location.pathname === '/setup' &&
      retrySetup && result.owner === retrySetup.address ? retrySetup : undefined;
    if (!setup && !connected && !retry) return;
    const address = setup ? args[3] : retry ? retry.address : result.url;
    if (!localPreview(address)) return;
    const url = new URL(address);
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
    if (failed.has(url.origin)) pending.delete(url.origin);
    const reload = await registration(url.origin);
    if (navigating || signal.aborted || (retry && retry !== retrySetup)) return;
    if (!samePreviewVisit(current, location.href, connected && result.key)) return;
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
  }
  return { update, help };
}
