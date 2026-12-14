// The browser presenter consumes Exact3 syntax as data. Action reads use the
// pre-turn snapshot, including reads through other actions and derived values.
const bind = (scope, keys, values) =>
  Object.create(
    scope,
    Object.fromEntries(keys.map((k, i) => [k, { value: values[i], writable: true, configurable: true }])),
  );
function navigation(routes, digest) {
  let id = 0;
  const replacements = new WeakSet();
  const pops = new WeakSet();
  const entry = (r, url = r.path) => ({ id: ++id, name: r.name, url });
  const tabs = routes.filter((r) => r.tab);
  if (!tabs.length) tabs.push(routes[0]);
  const initial = () => ({ tab: tabs[0].name, tabs: tabs.map((t) => ({ name: t.name, stack: [entry(t)] })) });
  const stack = (n) => n.tabs.find((t) => t.name === n.tab).stack;
  function change(n, url, mode) {
    const path = new URL(url, location.href).pathname;
    const route = routes.find((r) => r.path === path) ?? routes[0];
    const next = structuredClone(n);
    if (route.tab) next.tab = route.name;
    else if (mode === 'open' && route.parent != null) next.tab = routes[route.parent].name;
    const rows = stack(next);
    if (route.tab || route === routes[0]) rows.length = 0;
    else if (mode === 'replace' && rows.length > 1) rows.pop();
    if (mode === 'replace') replacements.add(next);
    rows.push(entry(route, url));
    return next;
  }
  const start = () => change(initial(), location.pathname + location.search, 'open');
  return {
    start,
    restore(saved) {
      if (!saved?.nav || saved.digest !== digest ||
          stack(saved.nav).at(-1).url !== location.pathname + location.search) return null;
      // A sheet URL alone cannot say which tab opened it. Resume the stack
      // and reserve its keys before creating any more panes.
      for (const tab of saved.nav.tabs)
        for (const entry of tab.stack) id = Math.max(id, entry.id);
      return saved.nav;
    },
    replaces: (next) => replacements.has(next),
    pops: (next) => pops.has(next),
    stack,
    top: (n) => stack(n).at(-1),
    path: (name) => routes.find((r) => r.name === name).path,
    go: change,
    open: (n, url) => change(n, url, 'open'),
    replace: (n, url) => change(n, url, 'replace'),
    select(n, tab) {
      const next = structuredClone(n);
      if (next.tab === tab) stack(next).length = 1;
      next.tab = tab;
      return next;
    },
    back(n) {
      const next = structuredClone(n);
      if (stack(next).length > 1) {
        stack(next).pop();
        pops.add(next);
      }
      return next;
    },
    searchParam: (e, k) => new URL(e.url, location.href).searchParams.get(k) ?? '',
  };
}
const ops = {
  min: Math.min,
  max: Math.max,
  floor: Math.floor,
  ceil: Math.ceil,
  round: Math.round,
  encodeURIComponent,
  performanceNow: () => performance.now(),
  formatNumber: (n) => n.toLocaleString('en-US'),
  formatDate: (ms, offset) => new Date(ms + offset * 60000).toISOString().slice(0, 10),
  formatTime: (ms, offset) =>
    new Date(ms + offset * 60000).toLocaleTimeString('en-US', {
      timeZone: 'UTC',
      hour: 'numeric',
      minute: '2-digit',
    }),
  parseNumber: (s) => (s.trim() && Number.isFinite(+s) ? +s : null),
  length: (v) => v.length,
  first: (v) => v[0] ?? null,
  range: (n) => Array.from({ length: n }, (_, i) => i),
  sum: (v) => v.reduce((a, b) => a + b, 0),
  sortBy: (xs, f, order) => xs.toSorted((a, b) => (f(a) - f(b)) * (order === 'desc' ? -1 : 1)),
  ...Object.fromEntries(
    'at concat endsWith filter flat includes join map replaceAll slice split startsWith toLowerCase toUpperCase toFixed trim'
      .split(' ')
      .map((k) => [k, (v, ...args) => v[k](...args)]),
  ),
};
const binary = {
  Add: (a, b) => a + b,
  Sub: (a, b) => a - b,
  Mul: (a, b) => a * b,
  Div: (a, b) => a / b,
  Rem: (a, b) => a % b,
  Eq: (a, b) => a === b,
  Ne: (a, b) => a !== b,
  Lt: (a, b) => a < b,
  Le: (a, b) => a <= b,
  Gt: (a, b) => a > b,
  Ge: (a, b) => a >= b,
};

function browserCommands(currentEvent) {
  return {
    preventDefault: () => currentEvent()?.preventDefault(),
    stopPropagation: () => currentEvent()?.stopPropagation(),
    focus: (id) => requestAnimationFrame(() => document.getElementById(id)?.focus()),
    selectText: (id) => requestAnimationFrame(() => document.getElementById(id)?.select()),
    scrollIntoView: (id, ...options) =>
      requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView(Object.fromEntries(options))),
    copyText: (text) => navigator.clipboard.writeText(text),
    setScheme: (v) => (document.documentElement.style.colorScheme = v),
  };
}

// The compiler accepts more built-ins than the comparison host implements.
// Check even dormant branches before an edit can replace working source.
export function validatePresenter(app) {
  const supported = new Set([
    ...Object.keys(ops), ...Object.keys(navigation(app.routes)), ...Object.keys(browserCommands()),
    ...Object.keys(app.functions), ...Object.keys(app.types), 'pending', 'design',
  ]);
  function check(node, file, local) {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node) && node[0] === 'call' && Array.isArray(node[2])) {
      const [, name, , line, column] = node;
      if (!supported.has(name) && !local?.has(name))
        throw Error(`${file}:${line}:${column}: the Exact3 comparison preview does not support ${name}().`);
    }
    for (const child of Object.values(node)) check(child, file, local);
  }
  for (const component of Object.values(app.components)) {
    const local = new Set(Object.keys(component.actions));
    for (const [name, type] of Object.entries(component.params))
      if (type === 'action') local.add(name);
    check(component, component.file, local);
  }
  check(app.functions, 'app.contract');
  check(app.styles, 'app.contract');
  check(app.frames, 'app.contract');
}

export function session(app, root, answer, render, record) {
  const def = app.components[root],
    nav = navigation(app.routes, app.digest);
  const constants = Object.assign(Object.create(null), ops, nav);
  for (const name in app.styles) constants[name] = name;
  const state = Object.create(constants),
    pending = new Set(),
    requests = new Map(),
    timers = new Map();
  const clock = { epochAtZero: Date.now() - performance.now(), utcOffset: -new Date().getTimezoneOffset() };
  let event,
    changes,
    scheduled = false;
  // Share Ember controls between viewports of the same preview project. Each
  // frame keeps its own route, clock, focus, scroll, requests and mutations.
  const preview = new URLSearchParams(location.search);
  const sync =
    root === 'App' &&
    preview.has('__ed_frame') &&
    !preview.has('__ed_before') &&
    typeof BroadcastChannel === 'function'
      ? new BroadcastChannel('ember:' + app.digest)
      : null;
  const shared = (key) => key !== 'now' && key !== record?.slot && Object.hasOwn(def.state, key);
  if (sync) {
    const id = crypto.randomUUID();
    let joined = false;
    sync.onmessage = ({ data }) => {
      if (data.request) {
        const values = Object.fromEntries(
          Object.keys(def.state)
            .filter(shared)
            .map((k) => [k, state[k]]),
        );
        sync.postMessage({ to: data.request, values });
        return;
      }
      if (data.to && (data.to !== id || joined)) return;
      joined = true;
      for (const [key, v] of Object.entries(data.values)) if (shared(key)) state[key] = v;
      update();
    };
    sync.postMessage({ request: id });
    addEventListener('pagehide', () => sync.close(), { once: true });
  }
  function value(x, s = state) {
    if (!Array.isArray(x)) return x;
    const [op, a, b, c, d] = x,
      read = (v) => value(v, s);
    if (Object.hasOwn(binary, op)) return binary[op](read(a), read(b));
    switch (op) {
      case 'id':
        return s[a];
      case 'get':
        return read(a)[b];
      case 'text':
        return a.map(read).join('');
      case 'list':
        return a.map(read);
      case 'Not':
        return !read(a);
      case 'Neg':
        return -read(a);
      case 'And':
        return read(a) && read(b);
      case 'Or':
        return read(a) || read(b);
      case 'if':
        return read(a) ? read(b) : read(c);
      case 'fn':
        return (...args) => value(b, bind(s, a, args));
      case 'match': {
        const v = read(a);
        return v == null ? read(d) : value(c, bind(s, [b], [v]));
      }
      case 'let':
        return value(c, bind(s, [a], [read(b)]));
      case 'named':
        return [a, read(b)];
      case 'update':
        return { ...read(a), ...Object.fromEntries(b.map(read)) };
      case 'call':
        if (a === 'pending') return pending.has(b[0][1]);
        if (Object.hasOwn(app.types, a)) return Object.fromEntries(b.map(read));
        if (a === 'design') return b.map(read);
        return constants[a](...b.map(read));
      default:
        throw Error('Unknown expression ' + op);
    }
  }
  for (const [name, [params, body]] of Object.entries(app.functions))
    constants[name] = (...args) => value(body, bind(constants, params, args));
  const empty = (t) =>
    Array.isArray(t)
      ? []
      : t == null
        ? null
        : t === 'number'
          ? 0
          : t === 'bool'
            ? false
            : t === 'string'
              ? ''
              : Object.fromEntries(Object.entries(app.types[t]).map(([k, type]) => [k, empty(type)]));
  const restored = nav.restore(history.state);
  state.nav = restored ?? nav.start();
  for (const [k, [init, persist]] of Object.entries(def.state)) {
    if (persist && k === record?.slot) state[k] = record.read();
    else state[k] = (persist ? JSON.parse(localStorage.getItem('state:' + k)) : null) ?? value(init);
  }
  if (record) record.subscribe(() => {
    state[record.slot] = record.read();
    update();
  });
  for (const [k, [, , type, defaults]] of Object.entries(def.resources)) {
    state[k] = empty(type);
    if (defaults?.length) Object.assign(state[k], Object.fromEntries(defaults.map((x) => value(x))));
  }
  for (const k in def.mutations) state[k] = null;
  let cache = new Map();
  for (const [k, x] of Object.entries(def.derive))
    Object.defineProperty(state, k, {
      get() {
        if (!cache.has(k)) cache.set(k, value(x));
        return cache.get(k);
      },
    });
  function update() {
    cache.clear();
    if (!scheduled) {
      scheduled = true;
      queueMicrotask(paint);
    }
  }
  const commands = browserCommands(() => event);
  function execute(rows, scope) {
    const s = Object.create(scope),
      read = (x) => value(x, s);
    for (const [op, k, x, y, z] of rows) {
      switch (op) {
        case 'let':
          Object.defineProperty(s, k, { value: read(x), configurable: true });
          break;
        case 'set':
          changes[k] = read(x);
          break;
        case 'call':
          (s[k] ?? commands[k])(...x.map(read));
          break;
        case 'if':
          execute(read(k) ? x : y, s);
          break;
        case 'match': {
          const v = read(k);
          if (v == null) execute(z, s);
          else execute(y, bind(s, [x], [v]));
          break;
        }
        case 'send':
          send(k, x, y.map(read));
          break;
        case 'refresh':
          invalidate(k);
          break;
      }
    }
  }
  function transaction(callback, e) {
    if (changes) return callback();
    changes = {};
    event = e;
    try {
      callback();
      for (const [k, v] of Object.entries(changes)) {
        if (def.state[k]?.[1]) {
          if (k === record?.slot) record.write(v);
          else localStorage.setItem('state:' + k, JSON.stringify(v));
        }
        if (k === 'nav') {
          const { url, id } = nav.top(v);
          // Only traverse an entry pushed by this session for this pane.
          // A cold deep link or an embedded preview must not leave its host.
          if (nav.pops(v) && window === window.top && history.state?.previous === id)
            history.back();
          else if (nav.pops(v) || nav.replaces(v) || url === location.pathname + location.search)
            history.replaceState({ digest: app.digest, nav: v, previous: history.state?.previous }, '', url);
          else history.pushState({ digest: app.digest, nav: v, previous: nav.top(state.nav).id }, '', url);
        }
        state[k] = v;
      }
      if (sync) {
        const values = Object.fromEntries(Object.entries(changes).filter(([key]) => shared(key)));
        if (Object.keys(values).length) sync.postMessage({ values });
      }
      update();
    } finally {
      changes = null;
      event = null;
    }
  }
  for (const [k, [params, body]] of Object.entries(def.actions))
    state[k] = (...args) => transaction(() => execute(body, bind(state, params, args)));
  function handler(x, s) {
    const fn = s[x[1]],
      args = x[0] === 'call' ? x[2].map((v) => value(v, s)) : [];
    return (...rest) => fn(...args, ...rest);
  }
  const queues = new Map();
  function send(k, source, args) {
    const [refresh, then, mode] = def.mutations[k];
    pending.add(k);
    const commit = async (inputs) => {
      const result = await answer(source, inputs);
      if (mode !== 'Queue' && queues.get(k) !== job) return;
      state[k] = result;
      refresh.forEach(invalidate);
      cache.clear();
      if (then) state[then]();
    };
    const run = async () => {
      try {
        if (record) await record.mutate(args, commit);
        else await commit(args);
      } catch (error) {
        console.error(source, error);
      } finally {
        if (queues.get(k) === job) {
          pending.delete(k);
          queues.delete(k);
        }
        update();
      }
    };
    const job = Promise.resolve(mode === 'Queue' ? queues.get(k) : null).then(run);
    queues.set(k, job);
  }
  function invalidate(k) {
    requests.get(k)?.controller.abort();
    requests.delete(k);
  }
  function resource(k, [source, inputs, , , gate]) {
    if (gate && !value(gate)) {
      invalidate(k);
      pending.delete(k);
      return;
    }
    if (source === 'exactTime') {
      state[k] = clock;
      return;
    }
    if (source === 'exactPage') {
      state[k] = { platform: 'web' };
      return;
    }
    if (source === 'exactViewport') {
      state[k] = {
        width: innerWidth,
        height: innerHeight,
        prefersReducedMotion: matchMedia('(prefers-reduced-motion:reduce)').matches,
      };
      return;
    }
    const args = inputs.map((v) => value(v)),
      key = JSON.stringify(args);
    if (requests.get(k)?.key === key) return;
    invalidate(k);
    const controller = new AbortController(),
      signal = controller.signal;
    requests.set(k, { key, controller });
    pending.add(k);
    cache.clear();
    function publish(result) {
      if (signal.aborted) return;
      pending.delete(k);
      if (result != null) state[k] = result;
      update();
    }
    Promise.resolve()
      .then(() => answer(source, args, signal))
      .then(publish)
      .catch((error) => {
        if (!signal.aborted) {
          console.error(source, error);
          publish(null);
        }
      });
  }
  function paint() {
    scheduled = false;
    cache.clear();
    const resources = Object.entries(def.resources);
    for (const row of resources) if (row[1][0].startsWith('exact')) resource(...row);
    for (const row of resources) if (!row[1][0].startsWith('exact')) resource(...row);
    for (const [name, [kind, gate, key, delay, action]] of Object.entries(def.tasks)) {
      const active = gate === null || value(gate),
        id = value(key),
        old = timers.get(name);
      if (old && active && old.id === id) continue;
      if (old) {
        clearTimeout(old.handle);
        timers.delete(name);
      }
      if (active)
        timers.set(name, {
          id,
          handle: (kind === 'Every' ? setInterval : setTimeout)(state[action], value(delay)),
        });
    }
    render({ state, value, handler, transaction, bind, constants, def, pending });
  }
  if (!restored) history.replaceState({ digest: app.digest, nav: state.nav }, '');
  addEventListener('popstate', (e) => {
    state.nav = nav.restore(e.state) ?? nav.start();
    update();
  });
  addEventListener('resize', update);
  paint();
  return (names) => {
    names.forEach(invalidate);
    update();
  };
}
