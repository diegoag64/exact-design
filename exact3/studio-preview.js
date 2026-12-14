import { element, elementEnded } from '../studio/modules/web/index';

// Streaming text, Markdown layout and composer resizing can all move the end.
// While reading older messages, leave the browser's scroll anchor alone.
function followTranscript(port, content) {
  let following = true;
  let height, viewport;
  const atEnd = () => port.scrollHeight - port.clientHeight - port.scrollTop <= 1;
  const remember = () => {
    // A scroll event can arrive before ResizeObserver settles a layout change.
    if (height === port.scrollHeight && viewport === port.clientHeight) following = atEnd();
  };
  const observer = new ResizeObserver(() => {
    if (!port.clientHeight) return; // The drawer stays mounted when hidden.
    height = port.scrollHeight;
    viewport = port.clientHeight;
    if (following) port.scrollTop = height - viewport;
    following = atEnd();
  });
  observer.observe(port);
  observer.observe(content);
  port.addEventListener('scroll', remember);
  return () => {
    observer.disconnect();
    port.removeEventListener('scroll', remember);
  };
}

// Stop bubbling at the drawer. Keep the browser's default scroll and the
// controls inside the drawer intact, including when there is no overflow.
function mountDrawers(root, signal) {
  const stop = (event) => event.stopPropagation();
  let chat, native, content, release;
  function bind(previous, next) {
    if (previous !== next) {
      previous?.removeEventListener('wheel', stop);
      next?.addEventListener('wheel', stop, { passive: true });
    }
    return next;
  }
  function sync() {
    chat = bind(chat, root.querySelector('#chat-drawer'));
    native = bind(native, root.querySelector('#native-drawer'));
    const port = chat?.querySelector('#chat-scroll');
    const next = port?.firstElementChild;
    if (next !== content) {
      release?.();
      content = next;
      release = content && followTranscript(port, content);
    }
  }
  const observer = new MutationObserver(sync);
  observer.observe(root, { childList: true, subtree: true });
  sync();
  signal.addEventListener('abort', () => {
    observer.disconnect();
    bind(chat, null);
    bind(native, null);
    release?.();
  }, { once: true });
}

// Contract owns the values. Only these paint properties need arbitrary numbers
// or colors that the publisher cannot enumerate as literal alternatives.
const paints = [
  ['layer-font', 'font-size', 'px'],
  ['layer-radius', 'border-radius', 'px'],
  ['layer-ink', 'color', 'type(<color>)'],
  ['swatch', 'background-color', 'type(<color>)'],
  ['swatch-dark', 'background-image', 'type(<color>)', (v) => `linear-gradient(135deg, transparent 50%, ${v} 50%)`],
  ['progress-offset', 'translate', 'type(<number>)', (v) => `calc(${v} * 1%)`],
];

function paintRules(root, signal) {
  const typed = CSS.supports('color', 'attr(data-layer-ink type(<color>))');
  if (!typed) mirrorPaintValues(root, signal);
  return paints.map(([key, property, type, format = (v) => v]) => {
    const value = typed ? `attr(data-${key} ${type})` : `var(--studio-${key})`;
    return `main [data-${key}]:not([data-${key}=""]) { ${property}: ${format(value)}; }`;
  }).join('\n');
}

// For browsers without typed attr(), supply validated values via CSS variables.
function mirrorPaintValues(root, signal) {
  const selector = paints.map(([key]) => `[data-${key}]`).join(',');
  const update = (el) => {
    for (const [key, , type] of paints) {
      const raw = el.getAttribute('data-' + key);
      const name = '--studio-' + key;
      if (raw === null && !el.style.getPropertyValue(name)) continue;
      const valid = raw && (type === 'type(<color>)'
        ? CSS.supports('color', raw) && !raw.includes('var(')
        : Number.isFinite(Number(raw)));
      const value = valid ? raw + (type === 'px' ? 'px' : '') : '';
      if (el.style.getPropertyValue(name) !== value) el.style.setProperty(name, value);
    }
  };
  const scan = (el) => {
    if (el.nodeType !== Node.ELEMENT_NODE) return;
    if (el.matches(selector)) update(el);
    el.querySelectorAll(selector).forEach(update);
  };
  scan(root);
  const observer = new MutationObserver((changes) => {
    for (const change of changes) {
      if (change.type === 'childList') change.addedNodes.forEach(scan);
      else if (change.attributeName !== 'style' || change.target.matches(selector)) update(change.target);
    }
  });
  observer.observe(root, {
    childList: true, subtree: true, attributeFilter: ['style', ...paints.map(([key]) => 'data-' + key)],
  });
  signal.addEventListener('abort', () => observer.disconnect(), { once: true });
}

// The root module owns the browser controls on both web hosts. The native
// hatch stays on main for macOS. Contract remains the source of selection.
export function mountEditor(node, signal) {
  const root = node.closest('main');
  if (!root) throw Error('The Studio module must be mounted inside the editor');
  const context = { element: root, hatch: 'preview-engines' };
  element(context);
  mountDrawers(root, signal);

  // Exact3 emits literal :active rules with !important. Only override the
  // selected variants and the timeline's neutral ink, using compiled Forma.
  const style = document.createElement('style');
  const active = ':not(:disabled,[aria-disabled=true]):active';
  style.textContent = `
    ${paintRules(root, signal)}
    main [data-center="x"] { translate: -50% 0; }
    main [data-center="xy"] { translate: -50% -50%; }
    main [data-slide="240"] { transition: translate 240ms ease-out; }
    main [data-slide="320"] { transition: translate 320ms ease-out; }
    main [data-press-tone="selected"]${active},
    main [data-press-tone="selected"] > [data-press-tone="label"]${active},
    main [data-press-tone="tool"][aria-pressed=true]${active},
    main [data-press-tone="chip"][aria-pressed=true]${active} {
      background-color: ${STUDIO_PRESS.selected} !important;
    }
    main [data-press-tone="action"][aria-pressed=true]${active} {
      background-color: ${STUDIO_PRESS.action} !important;
    }
    main [data-press-tone="chip"][aria-pressed=false]${active} {
      color: ${STUDIO_PRESS.ink} !important;
    }`;
  document.head.append(style);
  signal.addEventListener('abort', () => {
    style.remove();
    elementEnded(context);
  }, { once: true });
}
