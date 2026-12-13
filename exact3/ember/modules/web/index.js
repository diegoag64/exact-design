import { renderRing } from './ring.js';

const sheet = document.createElement('link');
sheet.rel = 'stylesheet';
sheet.href = new URL('./ember.css', import.meta.url).href;
document.head.append(sheet);

export const abi = 1;
export const roster = { 'ember-ring': {} };

export function create(tag, element, raw) {
  setProps(element, raw);
  return element;
}

export function setProps(element, raw) {
  renderRing(element, JSON.parse(raw));
}

export function destroy(element) {
  element.replaceChildren();
  delete element.dataset.geometry;
}
