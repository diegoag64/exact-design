// Development-only bridge. Exact3 owns rendering, actions and navigation.
(() => {
  const { plan, version } = document.currentScript.dataset;
  const params = new URLSearchParams(location.search);
  const held = params.has('__ed_before');
  // The router accepts only declared parameters. Keep the original URL for
  // the proxy's deferred clients, even after in-app navigation.
  const route = new URL(location.href);
  for (const name of params.keys()) if (name.startsWith('__ed_')) route.searchParams.delete(name);
  if (route.href !== location.href) {
    window.__exactDesignEntry = location.href;
    history.replaceState(history.state, '', route);
  }
  window.__exactDesignBuild = crypto.randomUUID();
  function instanceOf(element) {
    // A shared declaration can occur under several callers and keyed rows.
    const path = [];
    for (let node = element; node; node = node.parentElement)
      if (node.dataset.k) path.unshift(node.dataset.k);
    return path;
  }
  function connectControls(send) {
    if (held || !params.has('__ed_frame') || window.__exactDesignPreviewState || !window.BroadcastChannel) return;
    const channel = new BroadcastChannel('ember-controls:' + plan);
    const id = crypto.randomUUID();
    let current, joined = false, receiving = false;
    channel.onmessage = async ({ data }) => {
      if (data.request) {
        channel.postMessage({ to: data.request, values: current });
        return;
      }
      if (data.to && (data.to !== id || joined)) return;
      joined = true;
      // A module event queued against an old props revision is discarded.
      // Let each dispatch microtask commit before sending the next field.
      // Suppress echoes until the whole packet has reached the view.
      receiving = true;
      try {
        for (const [name, value] of Object.entries(data.values)) {
          if (!Object.hasOwn(current, name) || current[name] === value) continue;
          send('message', name + ':' + value);
          await Promise.resolve();
        }
      } finally {
        receiving = false;
      }
    };
    channel.postMessage({ request: id });
    return {
      update(props) {
        if (current && !receiving) {
          const changes = Object.entries(props).filter(([name, value]) => current[name] !== value);
          if (changes.length) {
            joined = true;
            channel.postMessage({ values: Object.fromEntries(changes) });
          }
        }
        current = props;
      },
      destroy() { channel.close(); },
    };
  }
  Object.assign(window.exact ??= {}, { plan, designHost: true, instanceOf, connectControls });
  addEventListener('click', (event) => {
    if (!document.getElementById('exact-inspect')) return;
    event.stopImmediatePropagation();
    event.preventDefault();
  }, true);
  if (held) return;
  // Register before the SDK router so only a rebuild bypasses in-app
  // navigation and loads the new document.
  let rebuilding;
  window.navigation?.addEventListener('navigate', event => {
    if (event.destination.url === rebuilding) event.stopImmediatePropagation();
  }, true);
  setInterval(async () => {
    const reply = await fetch('/__dev/digest').catch(() => null);
    if (!reply?.ok || (await reply.text()) === version) return;
    // The app may have navigated since the frame opened. Restore only the
    // Studio parameters stripped before the router started.
    const current = new URL(location.href);
    for (const [name, value] of params)
      if (name.startsWith('__ed_')) current.searchParams.set(name, value);
    rebuilding = current.href;
    location.replace(rebuilding);
  }, 2000);
})();
