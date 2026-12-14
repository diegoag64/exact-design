import { journalView } from './storage.js';
import { renderRing } from './ring.js';

const sheet = document.createElement('link');
sheet.rel = 'stylesheet';
sheet.href = new URL('./ember.css', import.meta.url).href;
document.head.append(sheet);

export const abi = 1;
export const roster = { 'ember-ring': {}, 'ember-storage': {}, 'ember-controls': {} };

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
    queueMicrotask(() => element.closest('main')?.addEventListener('keydown', moveRadio, { signal: lifetime.signal }));
    return {
      update(props) { controls?.update(props); },
      destroy() {
        lifetime.abort();
        controls?.destroy();
      },
    };
  }
  if (tag === 'ember-storage') {
    const view = journalView(send);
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
