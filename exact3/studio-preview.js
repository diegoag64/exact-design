import { element, elementEnded } from '../studio/modules/web/index';

// Contract selects the subject. The shared menu controls handle keys and
// focus, and the browser owns light dismissal of the auto popover.
function mountContextMenu(root, signal) {
  const menu = root.querySelector('#studio-menu');
  if (!menu) return;
  // The publisher rewrites inline styles on viewport updates. Keep the
  // pointer position in the editor's stylesheet so it survives each render.
  const style = document.createElement('style');
  style.textContent = `
    main #studio-menu:popover-open {
      position: fixed;
      inset: 0 auto auto 0;
      margin: 0;
      max-height: calc(100dvh - 16px);
      overflow-y: auto;
    }`;
  document.head.append(style);
  const position = style.sheet.cssRules[0].style;
  let point, pending, timer;
  const place = () => {
    if (!point || !menu.matches(':popover-open')) return;
    const { width, height } = menu.getBoundingClientRect();
    // Match Studio's context-point fallbacks. Flip around the pointer first.
    // If neither vertical side fits, dock in the nearer right-hand corner.
    const { x, y } = point;
    const right = Math.max(0, innerWidth - width - 8);
    const bottom = Math.max(0, innerHeight - height - 8);
    const left = x >= 0 && x + width <= innerWidth ? x
      : x >= width && x <= innerWidth ? x - width : right;
    const top = y >= 0 && y + height <= innerHeight ? y
      : y >= height && y <= innerHeight ? y - height : null;
    position.left = (top === null ? right : left) + 'px';
    position.top = (top ?? (y > innerHeight / 2 ? bottom : 8)) + 'px';
  };
  const open = () => {
    if (!pending) return;
    point = pending;
    pending = null;
    if (!menu.matches(':popover-open')) menu.showPopover();
    place();
  };
  const release = () => {
    if (!pending) return;
    clearTimeout(timer);
    timer = setTimeout(open, 0);
  };
  const cancel = () => {
    clearTimeout(timer);
    pending = null;
  };
  const request = (event) => {
    cancel();
    if (!event.target.closest('[data-context-menu="studio-menu"]')) return;
    if (event.target.closest('textarea,input,[contenteditable]')) {
      event.stopPropagation();
      return;
    }
    event.preventDefault();
    if (event.clientX || event.clientY) {
      pending = { x: event.clientX, y: event.clientY };
    } else {
      const rect = event.target.getBoundingClientRect();
      pending = { x: rect.left, y: rect.bottom };
    }
    // On macOS the release can otherwise immediately dismiss the popover.
    if (!event.buttons) release();
  };
  root.addEventListener('contextmenu', request, { capture: true, signal });
  window.addEventListener('keydown', (event) => {
    if (!pending || event.key !== 'Escape') return;
    cancel();
    event.preventDefault();
    event.stopImmediatePropagation();
  }, { capture: true, signal });
  window.addEventListener('mouseup', release, { capture: true, signal });
  window.addEventListener('pointerup', release, { capture: true, signal });
  window.addEventListener('pointercancel', cancel, { capture: true, signal });
  window.addEventListener('blur', cancel, { signal });
  window.addEventListener('resize', place, { signal });
  // Selection can change the available actions after the menu opens.
  const observer = new ResizeObserver(place);
  observer.observe(menu);
  signal.addEventListener('abort', () => {
    cancel();
    style.remove();
    observer.disconnect();
    if (menu.matches(':popover-open')) menu.hidePopover();
  }, { once: true });
}

// Streaming text, Markdown layout and composer resizing can all move the end.
// While reading older messages, leave the browser's scroll anchor alone.
function followTranscript(port, content) {
  let previousEnd = 0;
  const observer = new ResizeObserver(() => {
    if (!port.clientHeight) return; // The drawer stays mounted when hidden.
    // Read the position directly because the scroll event may still be pending.
    // Only moving above the old end pauses following. A send can already have
    // scrolled past it if a new line arrived before the composer resized.
    const end = port.scrollHeight - port.clientHeight;
    if (port.scrollTop >= previousEnd - 1) port.scrollTop = end;
    previousEnd = end;
  });
  observer.observe(port);
  observer.observe(content);
  return () => observer.disconnect();
}

// Stop bubbling at the drawer. Keep the browser's default scroll and the
// controls inside the drawer intact, including when there is no overflow.
function mountPanels(root, signal) {
  const stop = (event) => event.stopPropagation();
  // Keep paging inside the focused scroll area, even at its boundaries.
  // Keys on nested controls and modified shortcuts retain their defaults.
  root.addEventListener('keydown', event => {
    if (event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey ||
        event.metaKey || event.shiftKey) return;
    const port = event.target;
    if (!port.matches('[data-testid="chat-transcript"], [data-testid^="chat-code-"]')) return;
    const page = Math.max(1, port.clientHeight - 32);
    switch (event.key) {
      case 'Home': port.scrollTop = 0; break;
      case 'End': port.scrollTop = port.scrollHeight; break;
      case 'PageUp': port.scrollTop -= page; break;
      case 'PageDown': port.scrollTop += page; break;
      default: return;
    }
    event.preventDefault();
  }, { signal });
  let chat, native, content, release;
  let preview, setupTitle;
  function bind(previous, next) {
    if (previous !== next) {
      previous?.removeEventListener('wheel', stop);
      next?.addEventListener('wheel', stop, { passive: true });
    }
    return next;
  }
  function sync() {
    // Setup nests its header inside a centered card. The SDK only searches
    // direct headers, so focus the visible heading once when the card opens.
    const title = root.querySelector('[data-testid="onboarding-title"]');
    if (title !== setupTitle) {
      if (title) title.focus({ preventScroll: true });
      else if (setupTitle && document.activeElement === document.body) {
        // The menu item that opened Review is hidden when the panel closes.
        const buttons = root.querySelectorAll('[data-testid="project-connection"]');
        Array.from(buttons).find(button => button.getClientRects().length)?.focus({ preventScroll: true });
      }
      setupTitle = title;
    }
    // The two toolbars live in separate component copies. Present the
    // single Contract dialog once, when its live contents are mounted.
    const dialog = root.querySelector('dialog[data-testid="studio-preview"]');
    if (dialog !== preview) {
      preview = dialog;
      if (dialog) {
        dialog.showModal();
      } else if (document.activeElement === document.body) {
        // Removing a dialog via the close button skips native focus return.
        // The visible toolbar may have changed while Preview was open.
        const buttons = root.querySelectorAll('[data-testid="preview"]');
        [...buttons].find(button => button.getClientRects().length)?.focus({ preventScroll: true });
      }
    }
    chat = bind(chat, root.querySelector('[data-testid="chat-drawer"]'));
    native = bind(native, root.querySelector('[data-testid="native-drawer"]'));
    const port = chat?.querySelector('[data-testid="chat-transcript"]');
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

// The SDK handles visible logical shortcuts first. Its when_hidden policy
// matches literal IDs, but route instances qualify IDs with a dynamic suffix.
// Keep only the collapsed ActionBar commands available by their stable names.
function fallbackShortcut(root, event) {
  const target = event.target;
  if (event.defaultPrevented || event.isComposing || event.keyCode === 229 ||
      event.altKey || event.getModifierState('AltGraph') || !(target instanceof Element) ||
      (!root.contains(target) && target !== document.body && target !== document.documentElement) ||
      target.isContentEditable || target.closest('input,textarea,select,[role="textbox"],[role="combobox"],[role="menu"]') ||
      document.querySelector('dialog:modal') || !/^\p{L}$/u.test(event.key)) return;
  const physical = !/\p{Script=Latin}/u.test(event.key) && /^Key[A-Z]$/.test(event.code);
  if (!physical && !event.ctrlKey && !event.metaKey) return;
  const key = (physical ? event.code.slice(3) : event.key).toLowerCase();
  const chord = [event.metaKey && 'Meta', event.ctrlKey && 'Control', event.shiftKey && 'Shift', key]
    .filter(Boolean).join('+');
  for (const button of root.querySelectorAll('button[aria-keyshortcuts]')) {
    if (!button.getAttribute('aria-keyshortcuts').split(/\s+/).includes(chord) ||
        button.matches(':disabled,[aria-disabled=true]') || button.closest('[inert],dialog:not([open]),[popover]:not(:popover-open)')) continue;
    const visible = button.getClientRects().length && getComputedStyle(button).visibility === 'visible';
    if (visible && !physical) continue;
    if (!visible && !['undo', 'redo', 'save'].includes(button.dataset.testid)) continue;
    event.preventDefault();
    if (!event.repeat) button.click();
    return;
  }
}

// Contract keeps press and disabled paint on both hosts. The Mac compiler
// rejects hover and focus rows. Match their web cascade here: focus beats
// hover, and the publisher's more specific :active rules beat both.
function controlStyles(colors) {
  const enabled = ':where(:not(:disabled,[aria-disabled=true]))';
  return `
    main :is([data-look="tool"],[data-look="wash"],[data-look="reveal"])${enabled}:hover {
      box-shadow: inset 0 0 0 100px ${colors.wash} !important;
    }
    main [data-look="primary"]${enabled}:hover {
      box-shadow: inset 0 0 0 100px #ffffff1f !important;
    }
    main :is([data-look="row"],[data-look="crumb"])${enabled}:hover {
      background-color: ${colors.hover} !important;
    }
    main [data-look="secondary"]${enabled}:hover {
      background-color: ${colors.pressed} !important;
    }
    main [data-look="segment"]${enabled}:hover {
      border-color: ${colors.edge} !important;
    }
    main :is([data-look="segment"],[data-look="crumb"])${enabled}:hover {
      color: ${colors.ink} !important;
    }
    main :is([data-look="label"],[data-look="onboard"])${enabled}:hover {
      background-color: transparent !important;
    }
    main [data-look="menu"]${enabled}:is(:hover,:focus-visible) {
      background-color: ${colors.menu} !important;
    }
    main [data-look="reveal"]${enabled}:is(:hover,:focus-visible) {
      opacity: 1 !important;
    }
    main [data-look]:where(:not([data-look="label"]))${enabled}:focus-visible {
      box-shadow: inset 0 0 0 2px ${colors.accent} !important;
    }
    main [data-look="tool"]${enabled}:focus-visible {
      box-shadow: inset 0 0 0 2px ${colors.accent}, inset 0 0 0 3px ${colors.panel} !important;
    }
    main [data-look="primary"]${enabled}:focus-visible {
      box-shadow: 0 0 0 2px ${colors.accent} !important;
    }
    @media (forced-colors: active) {
      main [data-look]:focus-visible { outline: 2px solid Highlight !important; outline-offset: -2px; }
    }`;
}

// The root module owns the browser controls on both web hosts. The native
// hatch stays on main for macOS. Contract remains the source of selection.
export function mountEditor(node, signal) {
  const root = node.closest('main');
  if (!root) throw Error('The Studio module must be mounted inside the editor');
  const context = { element: root, hatch: 'preview-engines' };
  // Pending menus must consume Escape before the canvas capture listener.
  mountContextMenu(root, signal);
  element(context);
  mountPanels(root, signal);
  window.addEventListener('keydown', event => fallbackShortcut(root, event), { signal });

  // Exact3 emits literal :active rules with !important. Only override the
  // selected variants and the timeline's neutral ink, using compiled Forma.
  const style = document.createElement('style');
  const active = ':not(:disabled,[aria-disabled=true]):active';
  style.textContent = `
    ${paintRules(root, signal)}
    ${controlStyles(STUDIO_COLORS)}
    main [data-testid="editor-workspace"] { visibility: visible !important; }
    main [data-parked="on"] { visibility: hidden; }
    main [data-resize="vertical"] { resize: vertical; }
    main [data-select-all="true"] { -webkit-user-select: all; user-select: all; }
    /* followTranscript owns this scroll position. A Contract overflow
       binding also registers the transcript for route restoration, which
       resets newly arrived replies to the top after a discovery reload. */
    main [data-testid="chat-transcript"] { overflow-y: auto; }
    main [data-testid="chat-transcript"]:focus-visible,
    main [data-testid^="chat-code-"]:focus-visible {
      outline: 2px solid ${STUDIO_COLORS.accent};
      outline-offset: -2px;
    }
    @media (forced-colors: active) {
      main [data-testid="chat-transcript"]:focus-visible,
      main [data-testid^="chat-code-"]:focus-visible { outline-color: Highlight; }
    }
    /* The covered editor stays inert. Show its canvas behind setup even
       when the launch link is still waiting for the screen choices. */
    main:has([data-testid="onboarding"]) [inert] [data-testid="canvas-loading"] { display: none !important; }
    /* Contract hides closed menus even before the module starts. Only
       the browser's open popover belongs in the tab sequence. */
    main [popover="auto"]:popover-open { display: flex !important; }
    /* A popovertarget button is the implicit anchor. Use the roomier
       vertical side and keep edge menus inside the viewport. The canvas
       context menu has its own pointer position. */
    main [popover="auto"]:popover-open:not(#studio-menu) {
      position: fixed;
      inset: auto 8px;
      margin: 4px 0;
      position-area: bottom;
      justify-self: anchor-center;
      position-try-fallbacks: flip-block;
      position-try-order: most-height;
      max-height: calc(100% - 8px);
      overflow-y: auto;
    }
    /* Share any shortage equally, keeping dividers and icons intact. */
    main [data-center="x"]:has([data-testid="select-tool"]) {
      max-width: max(316px, 100% - 16px);
    }
    main [data-center="x"]:has([data-testid="select-tool"]) button {
      flex-shrink: 1 !important;
      min-width: 24px;
      padding-inline: 4px !important;
    }
    @media (forced-colors: none) {
      main select:not([multiple]) {
        --caret: light-dark(rgb(60 60 67 / 60%), rgb(235 235 245 / 60%));
        appearance: none;
        line-height: 1.4;
        background-image: linear-gradient(45deg, transparent 50%, var(--caret) 50%),
          linear-gradient(135deg, var(--caret) 50%, transparent 50%);
        background-size: 4px 4px;
        background-position: right 13px center, right 9px center;
        background-repeat: no-repeat;
      }
    }
    main [data-center="x"] { translate: -50% 0; }
    main [data-center="xy"] { translate: -50% -50%; }
    main [data-slide="240"] { transition: translate 240ms ease-out; }
    main [data-slide="320"] { transition: translate 320ms ease-out; }
    main [data-press-tone="selected"]${active},
    main [data-press-tone="selected"] > [data-press-tone="label"]${active},
    main [data-press-tone="tool"][aria-pressed=true]${active},
    main [data-press-tone="chip"][aria-pressed=true]${active} {
      background-color: ${STUDIO_COLORS.selected} !important;
    }
    main [data-press-tone="action"][aria-pressed=true]${active} {
      background-color: ${STUDIO_COLORS.action} !important;
    }
    main [data-press-tone="chip"][aria-pressed=false]${active} {
      color: ${STUDIO_COLORS.ink} !important;
    }`;
  document.head.append(style);
  signal.addEventListener('abort', () => {
    style.remove();
    elementEnded(context);
  }, { once: true });
}
