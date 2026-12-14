import { element, elementEnded } from '../studio/modules/web/index';

// The root module owns the browser controls on both web hosts. The native
// hatch stays on main for macOS. Contract remains the source of selection.
export function mountEditor(node, signal) {
  const root = node.closest('main');
  if (!root) throw Error('The Studio module must be mounted inside the editor');
  const context = { element: root, hatch: 'preview-engines' };
  element(context);

  // Exact3 emits literal :active rules with !important. Only override the
  // selected variants and the timeline's neutral ink, using compiled Forma.
  const style = document.createElement('style');
  const active = ':not(:disabled,[aria-disabled=true]):active';
  style.textContent = `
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
