import { journalView } from './storage.js';
import { renderRing } from './ring.js';

const sheet = document.createElement('link');
sheet.rel = 'stylesheet';
sheet.href = new URL('./ember.css', import.meta.url).href;
document.head.append(sheet);

export const abi = 1;
export const roster = { 'ember-ring': {}, 'ember-storage': {}, 'ember-controls': {} };

export function create(tag, element, raw, send) {
  if (tag === 'ember-controls') {
    const controls = globalThis.exact?.connectControls?.(send);
    controls?.update(JSON.parse(raw));
    return controls ?? { update() {}, destroy() {} };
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
