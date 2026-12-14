const events = new Set(
  'press hover pointerdown pointermove pointerup wheel contextmenu keydown input change focus blur submit load message navigate'.split(
    ' ',
  ),
);
const attributes = new Set(
  'id role href tabindex type src title alt autocomplete readonly rows enterkeyhint popover popovertarget popovertargetaction contextPopover command commandfor sandbox placeholder checked selected disabled inert'.split(
    ' ',
  ),
);
const units =
  /^(?:width|height|min-width|max-width|min-height|max-height|gap|row-gap|column-gap|inset|left|right|top|bottom|margin.*|padding.*|border.*(?:radius|width)|font-size|letter-spacing|flex-basis)$/;
const tags = { row: 'div', column: 'div', scroll: 'div', text: 'span', image: 'span', link: 'a' };
const svg = 'http://www.w3.org/2000/svg';
export function presenter(app, draw, hatch, views = {}) {
  const root = document.getElementById('exact-root');
  const sheet = document.createElement('style');
  document.head.append(sheet);
  const css = (name, v) => {
    if (typeof v === 'number') return v + (units.test(name) ? 'px' : name === 'rotate' ? 'deg' : '');
    if (typeof v !== 'string') return String(v);
    if (Object.hasOwn(app.tokens, v)) return app.tokens[v];
    if (/^(border|box-shadow|outline|background-image)/.test(name))
      return v.replace(/(?<![\w-])[a-z][\w.-]*/g, (k) => app.tokens[k] ?? k);
    return v;
  };
  sheet.textContent =
    ':root{' +
    Object.entries(app.tokens)
      .map(([k, v]) => '--' + k.replaceAll('.', '-') + ':' + v)
      .join(';') +
    '}';
  for (const [name, frames] of Object.entries(app.frames)) {
    sheet.textContent +=
      '@keyframes ' +
      name +
      '{' +
      frames
        .map(
          ([selectors, attrs]) =>
            selectors.map((n) => n + '%').join(',') +
            '{' +
            attrs.map(([k, v]) => k + ':' + css(k, v)).join(';') +
            '}',
        )
        .join('') +
      '}';
  }
  const rules = new Map(),
    objects = new WeakMap();
  function pseudo(key, v) {
    const [part, prop] = key.split(' '),
      rule = part + '{' + prop + ':' + css(prop, v) + '!important}';
    if (!rules.has(rule)) {
      const name = 'part' + rules.size;
      sheet.sheet.insertRule('.' + name + rule, sheet.sheet.cssRules.length);
      rules.set(rule, name);
    }
    return rules.get(rule);
  }
  addEventListener('message', (e) => {
    for (const f of root.querySelectorAll('iframe')) {
      if (
        f.contentWindow === e.source &&
        f.src &&
        new URL(f.src).origin === e.origin &&
        typeof e.data === 'string'
      )
        objects.get(f)?.message?.(e.data);
    }
  });
  const openers = new WeakMap();
  const covered = new Set();
  let presentation;
  const controls = (pane) => [...pane.querySelectorAll('button,input,textarea,select,a[href],[tabindex]')]
    .filter((el) => el.tabIndex >= 0 && !el.disabled && !el.closest('[inert]') && el.checkVisibility());
  function present(top, focused) {
    const previous = presentation;
    presentation = top;
    // Studio puts its menus outside the editor pane. Ember nests each stack
    // inside a tab panel. Isolate all siblings along the active pane's path.
    const inactive = new Set();
    for (let pane = top; pane && pane !== root.firstElementChild; pane = pane.parentElement) {
      for (const el of pane.parentElement.children) {
        if (el !== pane && el.id !== 'sheet-backdrop') inactive.add(el);
      }
    }
    for (const el of covered) {
      if (!inactive.has(el)) el.inert = !!objects.get(el)?.props.inert;
    }
    covered.clear();
    for (const el of inactive) {
      if (!el.inert) el.inert = true;
      covered.add(el);
    }
    if (top === previous) return;
    const opener = openers.get(previous);
    if (opener?.isConnected && (!top || top.contains(opener))) {
      opener.focus({ preventScroll: true });
    } else if (top) {
      openers.set(top, focused?.isConnected ? focused : opener);
      controls(top)[0]?.focus({ preventScroll: true });
    }
  }
  addEventListener('keydown', (e) => {
    if (presentation && e.key === 'Tab' && !e.defaultPrevented && !root.querySelector('dialog[open],:popover-open')) {
      const items = controls(presentation);
      if (!items.includes(e.target) || e.target === (e.shiftKey ? items[0] : items.at(-1))) {
        e.preventDefault();
        (e.shiftKey ? items.at(-1) : items[0])?.focus();
      }
    }
    if (
      e.key === 'Escape' &&
      !e.defaultPrevented &&
      !e.isComposing &&
      !root.querySelector(':popover-open,dialog[open]')
    ) {
      const main = root.firstElementChild;
      const back = objects.get(main)?.props.navigationBack;
      if (back && presentation && main.dataset.canGoBack === 'true') {
        e.preventDefault();
        objects.get(main).back();
        return;
      }
    }
    if (e.defaultPrevented || e.target.matches('input,textarea,select,[contenteditable]')) return;
    const chord = [
      e.metaKey ? 'meta' : '',
      e.ctrlKey ? 'control' : '',
      e.altKey ? 'alt' : '',
      e.shiftKey ? 'shift' : '',
      e.key.toLowerCase(),
    ]
      .filter(Boolean)
      .join('+');
    for (const b of root.querySelectorAll('button[aria-keyshortcuts]:not(:disabled)')) {
      if (
        b.getClientRects().length &&
        !b.closest('[inert]') &&
        b.getAttribute('aria-keyshortcuts').toLowerCase().split(' ').includes(chord)
      ) {
        e.preventDefault();
        b.click();
        return;
      }
    }
  });
  function listen(el, k, run) {
    const on = (type, ...xs) => (el['on' + type] = (e) => run(e, ...xs));
    switch (k) {
      case 'hover':
        on('mouseenter', true);
        on('mouseleave', false);
        break;
      case 'press':
        on('click');
        break;
      case 'change':
      case 'input':
        el['on' + k] = (e) => run(e, el.value);
        break;
      case 'submit':
      case 'keydown':
        break;
      case 'message':
        objects.get(el).message = (data) => run(null, data);
        break;
      case 'pointerdown':
        el.onpointerdown = (e) => {
          el.setPointerCapture(e.pointerId);
          run(e, e);
        };
        break;
      case 'contextmenu':
        el.oncontextmenu = (e) => {
          e.preventDefault();
          run(e, e);
          const menu = document.getElementById(objects.get(el).props.contextPopover);
          if (menu) {
            menu.showPopover();
            menu.style.margin = '0';
            menu.style.inset = '0 auto auto 0';
            // Measure after the selection action has rendered its menu items.
            queueMicrotask(() => {
              const { width, height } = menu.getBoundingClientRect();
              menu.style.left = Math.max(0, Math.min(e.clientX, innerWidth - width)) + 'px';
              menu.style.top = Math.max(0, Math.min(e.clientY, innerHeight - height)) + 'px';
            });
          }
        };
        break;
      case 'pointermove':
      case 'pointerup':
      case 'wheel':
        el['on' + k] = (e) => {
          const rect = el.getBoundingClientRect();
          run(e, {
            button: e.button,
            altKey: e.altKey,
            ctrlKey: e.ctrlKey,
            metaKey: e.metaKey,
            deltaX: e.deltaX,
            deltaY: e.deltaY,
            offsetX: e.clientX - rect.left,
            offsetY: e.clientY - rect.top,
          });
        };
        break;
      case 'navigate':
        break;
      default:
        on(k);
    }
  }
  const set = (el, k, v) => {
    if (el.getAttribute(k) !== String(v)) el.setAttribute(k, v);
  };
  function patch(el, tag, props, text, sv) {
    const record = objects.get(el),
      prev = record.props;
    record.props = props;
    const classes = [];
    for (const [k, v] of Object.entries(props)) {
      if (k.startsWith(':')) {
        classes.push(pseudo(k, v));
        continue;
      }
      if (prev[k] === v) continue;
      if (events.has(k)) {
        listen(el, k, v);
        continue;
      }
      if (k === 'value' && tag === 'select') {
        queueMicrotask(() => {
          if (el.value !== v) el.value = v;
        });
        continue;
      }
      if (k === 'value') {
        if (el.value !== String(v)) el.value = v;
        continue;
      }
      if (k === 'navigationPresentation') {
        set(el, k, v);
        continue;
      }
      if (k === 'testId') {
        set(el, 'data-testid', v);
        continue;
      }
      if (k === 'destructive') {
        el.toggleAttribute('data-destructive', !!v);
        continue;
      }
      if (k === 'buttonStyle') {
        set(el, 'data-button-style', v);
        continue;
      }
      if (['disabled', 'inert', 'readonly', 'checked', 'selected'].includes(k)) {
        el.toggleAttribute(k, !!v);
        continue;
      }
      if (
        attributes.has(k) ||
        k.startsWith('aria-') ||
        k.startsWith('data-') ||
        (sv &&
          /^(viewBox|d|transform|pathLength|cx|cy|r|offset|x1|x2|y1|y2|stroke.*|fill|stop-color)$/.test(k))
      ) {
        set(el, k, sv && ['fill', 'stroke', 'stop-color'].includes(k) ? css(k, v) : v);
        continue;
      }
      if (k === 'surface' || k === 'hatch' || k === 'class' || k.startsWith('navigation')) continue;
      el.style.setProperty(k, css(k, v));
    }
    for (const k in prev) if (!(k in props)) el.style.removeProperty(k);
    if (classes.length || el.hasAttribute('class')) set(el, 'class', classes.join(' '));
    if (props.keydown || props.submit)
      el.onkeydown = (e) => {
        props.keydown?.(e, e.key, e);
        if (e.key === 'Enter' && !e.isComposing) props.submit?.(e);
      };
    if (tag === 'text' && el.textContent !== String(text)) el.textContent = text;
    if (tag === 'image' && record.src !== text) {
      record.src = text;
      if (text.startsWith('symbol:')) {
        const file = app.icons[text === 'symbol:add' ? 'icon.plus' : text.slice(7)];
        if (file) el.style.mask = 'url("/assets/' + file + '") center/contain no-repeat';
        else el.textContent = { 'symbol:add': '+', 'symbol:refresh': '↻', 'symbol:search': '⌕' }[text] ?? '';
      } else if (el.tagName === 'IMG') set(el, 'src', text);
    }
    if (props.role === 'tabpanel') el.hidden = props.id !== 'panel-' + activeTab;
  }
  let activeTab;
  return ({ state, value, handler, transaction, bind, constants, def, pending }) => {
    activeTab = state.nav.tab;
    const focused = document.activeElement;
    const topKey = String(constants.top(state.nav).id);
    let top;
    const canvas = [],
      mounted = [];
    function children(parent, body, s, slot, owner, instances, sv = false, callers = '') {
      const old = objects.get(parent)?.children ?? new Map(),
        next = new Map();
      let cursor = parent.firstElementChild;
      function visit(nodes, scope, prefix, fill, component, keys, chain = callers) {
        const read = (x) => value(x, scope);
        nodes.forEach((row, i) => {
          const [kind, a, b, c, d, e, f] = row,
            key = prefix + '/' + i;
          switch (kind) {
            case 'empty':
              return;
            case 'if':
              return read(a)
                ? visit(b, scope, key + 't', fill, component, keys, chain)
                : visit(c, scope, key + 'f', fill, component, keys, chain);
            case 'match': {
              const v = read(a);
              return v == null
                ? visit(d, scope, key + 'n', fill, component, keys, chain)
                : visit(c, bind(scope, [b], [v]), key + 's', fill, component, keys, chain);
            }
            case 'for':
              return read(c).forEach((v, j) => {
                const sub = bind(scope, [a, b], [v, j]),
                  id = value(d, sub);
                visit(e, sub, key + ':' + JSON.stringify(id), fill, component, [...keys, id], chain);
              });
            case 'slot':
              if (fill)
                visit(fill.nodes, fill.scope, key, fill.parent, fill.component, fill.keys, fill.chain);
              return;
            case 'use': {
              const child = app.components[a];
              if (!child) throw Error('Missing component ' + a);
              const params = Object.create(constants);
              for (const [k, x] of b) params[k] = child.params[k] === 'action' ? handler(x, scope) : read(x);
              for (const [k, x] of Object.entries(child.derive))
                Object.defineProperty(params, k, { get: () => value(x, params) });
              return visit(
                child.view,
                params,
                key,
                { nodes: c, scope, parent: fill, component, keys, chain },
                child,
                keys,
                '/' + component.file + ':' + d + ':' + e + chain,
              );
            }
          }
          const props = {},
            text = b.length ? read(b[0]) : '',
            vector = sv || a === 'svg';
          const className = c.find(([k]) => k === 'class');
          if (className) for (const [k, x] of app.styles[read(className[1])] ?? []) props[k] = read(x);
          for (const [k, x] of c) {
            if (events.has(k)) {
              const fn = handler(x, scope);
              props[k] = (ev, ...args) => transaction(() => fn(...args), ev);
            } else props[k] = read(x);
          }
          let el = old.get(key);
          if (!el) {
            const tag = a === 'image' && !text.startsWith('symbol:') ? 'img' : (tags[a] ?? a);
            el = vector ? document.createElementNS(svg, tag) : document.createElement(tag);
            objects.set(el, { props: {} });
            el.dataset.kind = a;
            const address = component.file + ':' + e + ':' + f;
            const site = app.sites[address + chain];
            if (site !== undefined) el.dataset.site = site;
            else if (chain && app.sharedSites[address] != null) {
              el.dataset.site = app.sharedSites[address];
              // Reused bodies share the source site and may repeat the same
              // row keys. Keep their caller path in the instance identity.
              objects.get(el).caller = chain;
            }
            if (props.hatch) mounted.push(el);
          }
          if (props.navigationPresentation && props.navigationKey === topKey) top = el;
          objects.get(el).keys = keys;
          patch(el, a, props, text, vector);
          if (Object.hasOwn(views, a)) views[a](el, props);
          if (el !== cursor) {
            if (el.parentNode === parent && parent.moveBefore) parent.moveBefore(el, cursor);
            else parent.insertBefore(el, cursor);
          }
          cursor = el.nextElementSibling;
          next.set(key, el);
          if (d.length) children(el, d, scope, fill, component, keys, vector, chain);
          if (a === 'canvas') canvas.push(el);
        });
      }
      visit(body, s, '', slot, owner, instances);
      for (const [key, el] of old) if (!next.has(key)) el.remove();
      objects.get(parent).children = next;
    }
    if (!objects.has(root)) objects.set(root, {});
    children(root, def.view, state, null, def, []);
    present(top, focused);
    const main = root.firstElementChild,
      record = objects.get(main);
    if (record?.props.navigationBack) {
      main.dataset.canGoBack = String(constants.stack(state.nav).length > 1);
      record.back = state[record.props.navigationBack];
    }
    for (const el of mounted) hatch?.({ element: el, hatch: objects.get(el).props.hatch });
    for (const el of canvas) {
      const width = el.clientWidth,
        height = el.clientHeight,
        scale = devicePixelRatio;
      if (el.width !== Math.round(width * scale)) el.width = Math.round(width * scale);
      if (el.height !== Math.round(height * scale)) el.height = Math.round(height * scale);
      const ctx = el.getContext('2d');
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      draw('design', objects.get(el).props.surface, ctx, { width, height });
    }
    const idle = () => state.dataReady !== false && pending.size === 0;
    window.exact = {
      designHost: true,
      plan: app.digest,
      instanceOf: (el) => {
        const record = objects.get(el);
        return record?.caller ? [record.caller, ...record.keys] : record?.keys ?? [];
      },
      agentSettled: async () => idle(),
    };
    if (app.testing)
      Object.assign(window.exact, {
        read: () => state,
        pending: () => [...pending],
        idle,
        navigate: (url) => state.follow(url),
      });
    root.dataset.ready = 'true';
  };
}
