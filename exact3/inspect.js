let selected,
  shown = true;
function outline() {
  document.querySelectorAll('[data-design-selected]').forEach((el) => delete el.dataset.designSelected);
  if (shown && selected?.isConnected) selected.dataset.designSelected = '';
}
export function clearStudioSelection() {
  selected = null;
  outline();
}
export function showStudioOutlines(on) {
  shown = on;
  outline();
}
export function gate(e) {
  if (e.type !== 'pointerup') return;
  selected = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-site]');
  outline();
}
addEventListener(
  'pointerup',
  (e) => {
    if (document.getElementById('exact-inspect')) gate(e);
  },
  true,
);
