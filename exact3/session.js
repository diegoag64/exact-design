// The browser presenter consumes Exact3 syntax as data. Action reads use the
// pre-turn snapshot, including reads through other actions and derived values.
import { eventMessages } from '../tools/event-stream';
const bind = (scope, keys, values) =>
  Object.create(
    scope,
    Object.fromEntries(keys.map((k, i) => [k, { value: values[i], writable: true, configurable: true }])),
  );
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

function navigation(routes) {
  let id = 0;
  const replacements = new WeakSet();
  const entry = (r, url = r.path) => ({ id: ++id, name: r.name, url });
  const tabs = routes.filter((r) => r.tab);
  if (!tabs.length) tabs.push(routes[0]);
  const initial = () => ({ tab: tabs[0].name, tabs: tabs.map((t) => ({ name: t.name, stack: [entry(t)] })) });
  const stack = (n) => n.tabs.find((t) => t.name === n.tab).stack;
  function change(n, url, replace = false) {
    const path = new URL(url, location.href).pathname;
    const route = routes.find((r) => r.path === path) ?? routes[0];
    const next = structuredClone(n);
    if (route.tab) next.tab = route.name;
    else if (route.parent != null) next.tab = routes[route.parent].name;
    const rows = stack(next);
    if (route.tab || route === routes[0]) rows.length = 0;
    else if (replace && rows.length > 1) rows.pop();
    if (replace) replacements.add(next);
    rows.push(entry(route, url));
    return next;
  }
  const start = () => change(initial(), location.pathname + location.search);
  return {
    start,
    replaces: (next) => replacements.has(next),
    stack,
    top: (n) => stack(n).at(-1),
    path: (name) => routes.find((r) => r.name === name).path,
    go: change,
    open: change,
    replace: (n, url) => change(n, url, true),
    select(n, tab) {
      const next = structuredClone(n);
      if (next.tab === tab) stack(next).length = 1;
      next.tab = tab;
      return next;
    },
    back(n) {
      const next = structuredClone(n);
      if (stack(next).length > 1) stack(next).pop();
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
    'at concat endsWith filter flat includes join map replaceAll slice startsWith toLowerCase toUpperCase toFixed trim'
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

export function session(app, root, answer, render, record) {
  const def = app.components[root],
    nav = navigation(app.routes);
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
  state.nav = nav.start();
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
  const commands = {
    preventDefault: () => event?.preventDefault(),
    stopPropagation: () => event?.stopPropagation(),
    focus: (id) => requestAnimationFrame(() => document.getElementById(id)?.focus()),
    selectText: (id) => requestAnimationFrame(() => document.getElementById(id)?.select()),
    scrollIntoView: (id, ...options) =>
      requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView(Object.fromEntries(options))),
    copyText: (text) => navigator.clipboard.writeText(text),
    setScheme: (v) => (document.documentElement.style.colorScheme = v),
  };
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
        state[k] = v;
        if (k === 'nav') {
          const url = nav.top(v).url;
          if (nav.replaces(v) || url === location.pathname + location.search)
            history.replaceState(v, '', url);
          else history.pushState(v, '', url);
        }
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
      const result = await answer(source, inputs, {}, storage, {});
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
  function resource(k, [source, inputs]) {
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
      .then(async () => {
        const result = await answer(source, args, {}, storage, {});
        if (!result?.stream) return publish(result);
        const { url, options } = result.stream;
        try {
          const response = await fetch(url, { ...options, signal });
          if (!response.ok) throw Error(response.statusText);
          for await (const msg of eventMessages(response.body)) publish(options.exactStream(msg));
        } catch (error) {
          if (!signal.aborted) publish(options.exactStream({ type: 'error' }));
        }
      })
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
  history.replaceState(state.nav, '');
  addEventListener('popstate', (e) => {
    state.nav = e.state ?? nav.start();
    update();
  });
  addEventListener('resize', update);
  paint();
  return (names) => {
    names.forEach(invalidate);
    update();
  };
}
