import { journalView } from './storage.js';
import { renderRing } from './ring.js';

const sheet = document.createElement('link');
sheet.rel = 'stylesheet';
sheet.href = new URL('./ember.css', import.meta.url).href;
document.head.append(sheet);

export const abi = 1;
export const roster = { 'ember-ring': {}, 'ember-storage': {}, 'ember-controls': {} };

// Match the original app's mask rasterization at fractional icon sizes. Keep
// the publisher's SVG for inspection, forced colors and hosts blocking data URLs.
function mountIcons(root, signal) {
  const selector = 'svg[data-symbol][viewBox="0 0 256 256"]';
  function paint(svg) {
    const path = svg.querySelector(':scope > path:only-child');
    const d = path?.getAttribute('d');
    if (!d || !/^[Mm][a-zA-Z0-9.,+\s-]+$/.test(d) || path.getAttribute('fill-rule') !== 'nonzero') {
      svg.removeAttribute('data-ember-mask');
      svg.style.removeProperty('--ember-mask');
      return;
    }
    const mask = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256"><path d="${d}"/></svg>`;
    svg.style.setProperty('--ember-mask', `url("data:image/svg+xml,${encodeURIComponent(mask)}")`);
    svg.setAttribute('data-ember-mask', '');
  }
  const probe = new Image();
  probe.onload = () => {
    if (signal.aborted) return;
    root.querySelectorAll(selector).forEach(paint);
    const observer = new MutationObserver(records => {
      for (const { target, addedNodes, attributeName } of records) {
        // Live style edits can replace the whole style attribute. Ignore
        // our own mask write, but restore it after a publisher rewrite.
        if (attributeName === 'style' && (!target.hasAttribute('data-ember-mask') ||
            target.style.getPropertyValue('--ember-mask'))) continue;
        if (target.matches(selector)) paint(target);
        for (const node of addedNodes) {
          if (node.matches?.(selector)) paint(node);
          else node.querySelectorAll?.(selector).forEach(paint);
        }
      }
    });
    observer.observe(root, { subtree: true, childList: true, attributeFilter: ['data-symbol', 'style'] });
    signal.addEventListener('abort', () => observer.disconnect(), { once: true });
  };
  probe.src = 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/%3E';
}

// The publisher moves focus with Left/Right. Keep one Tab stop while
// exploring the strip, leaving route selection to the normal press action.
function mountTabs(root, signal) {
  const tabs = root.querySelector('[role="tablist"]');
  if (!tabs) return;
  const buttons = [...tabs.querySelectorAll('button[role="tab"]')];
  function setStop(stop) {
    for (const button of buttons) button.tabIndex = button === stop ? 0 : -1;
  }
  tabs.addEventListener('focusin', event => {
    if (buttons.includes(event.target)) setStop(event.target);
  }, { signal });
  tabs.addEventListener('focusout', event => {
    // Once focus leaves, re-enter on the selected screen, even after exploring another tab.
    if (tabs.contains(event.relatedTarget)) return;
    const selected = buttons.find(button => button.getAttribute('aria-selected') === 'true');
    if (selected) setStop(selected);
  }, { signal });
  tabs.addEventListener('keydown', event => {
    if (event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey)
      return;
    if (event.key !== 'Home' && event.key !== 'End') return;
    event.preventDefault();
    buttons.at(event.key === 'Home' ? 0 : -1)?.focus();
  }, { signal });
}

// In a sandboxed WebKit frame, traverseTo can reject with InvalidStateError
// after Contract already dismissed the sheet. Remember only the entry that
// opened it. Never step back through the enclosing Studio's joint history.
function mountSheetReturn(root, signal) {
  if (window === window.top || !window.navigation) return;
  let watch;
  signal.addEventListener('abort', () => watch?.disconnect(), { once: true });
  navigation.addEventListener('currententrychange', event => {
    if (event.navigationType !== 'push') return;
    watch?.disconnect();
    const sheet = root.querySelector('[data-sheet]');
    if (!sheet) return;
    const entry = navigation.currentEntry;
    const parent = event.from;
    const opener = document.activeElement;
    watch = new MutationObserver(() => {
      if (sheet.isConnected) return;
      watch.disconnect();
      // Leave successful traversal, other navigations and user focus alone.
      requestAnimationFrame(() => requestAnimationFrame(() => {
        if (signal.aborted || navigation.currentEntry !== entry || navigation.transition ||
            root.querySelector('[data-sheet]') || !parent.url) return;
        history.replaceState(null, '', parent.url);
        navigation.updateCurrentEntry({ state: parent.getState() });
        if (document.hasFocus() && document.activeElement === document.body && root.contains(opener))
          opener.focus({ preventScroll: true });
      }));
    });
    watch.observe(sheet.parentElement, { childList: true });
  }, { signal });
}

// Contract owns the selected value and tab stop. Route arrow keys through
// the same button press as a pointer so shared previews update together.
function moveRadio(event) {
  if (event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey)
    return;
  const group = event.target.closest?.('[role="radiogroup"]');
  if (!group || !event.target.matches('button[role="radio"]')) return;
  const horizontal = event.key === 'ArrowLeft' || event.key === 'ArrowRight';
  if (!horizontal && event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
  let step = event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 1;
  if (horizontal && getComputedStyle(group).direction === 'rtl') step *= -1;
  const choices = [...group.querySelectorAll('button[role="radio"]:enabled')].filter(
    button => !button.closest('[inert], [aria-disabled="true"]') && button.getClientRects().length,
  );
  const index = choices.indexOf(event.target);
  if (index < 0) return;
  event.preventDefault();
  const next = choices[(index + step + choices.length) % choices.length];
  if (next !== event.target) {
    next.focus();
    next.click();
  }
}

export function create(tag, element, raw, send) {
  if (tag === 'ember-controls') {
    const controls = globalThis.exact?.connectControls?.(send);
    controls?.update(JSON.parse(raw));
    const lifetime = new AbortController();
    // The publisher creates module views before attaching the route tree.
    queueMicrotask(() => {
      const root = element.closest('main');
      if (!root || lifetime.signal.aborted) return;
      root.addEventListener('keydown', moveRadio, { signal: lifetime.signal });
      mountTabs(root, lifetime.signal);
      mountSheetReturn(root, lifetime.signal);
      mountIcons(root, lifetime.signal);
    });
    return {
      update(props) { controls?.update(props); },
      destroy() {
        lifetime.abort();
        controls?.destroy();
      },
    };
  }
  if (tag === 'ember-storage') {
    // On a direct link the publisher handles route arrival before the journal
    // mounts the sheet. Leave subsequent navigation and embedded focus alone.
    let opening = window === window.top;
    const view = journalView((event, value) => {
      send(event, value);
      if (!opening || !value.startsWith('read:')) return;
      opening = false;
      queueMicrotask(() => {
        if (document.activeElement !== document.body) return;
        const title = element.closest('main')?.querySelector('[data-sheet] > header h1');
        if (!title) return;
        title.tabIndex = -1;
        title.focus({ preventScroll: true });
      });
    });
    view.update(JSON.parse(raw));
    return view;
  }
  setProps(element, raw);
  return element;
}

export function setProps(element, raw) {
  if (element.update) element.update(JSON.parse(raw));
  else renderRing(element, JSON.parse(raw));
}

export function destroy(element) {
  if (element.destroy) return element.destroy();
  element.replaceChildren();
  delete element.dataset.geometry;
}
