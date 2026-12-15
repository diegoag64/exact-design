// A wheel forwarded by a preview has window coordinates, just like a real wheel.
// Listen on the stage so a drawer can stop propagation before we see it.
class CanvasInput {
  constructor({ element, events }) {
    this.controller = new AbortController();
    const { signal } = this.controller;
    queueMicrotask(() => {
      if (signal.aborted) return;
      const stage = element.closest('[data-testid="canvas-stage"]');
      stage.addEventListener('wheel', event => {
        // Read the unit before the deltas, as the SDK does for line-mode mice.
        void event.deltaMode;
        const box = stage.getBoundingClientRect();
        event.preventDefault();
        events.emit('moved', {
          deltaX: event.deltaX, deltaY: event.deltaY,
          offsetX: event.clientX - box.left - stage.clientLeft,
          offsetY: event.clientY - box.top - stage.clientTop,
          zooming: event.ctrlKey || event.metaKey,
        });
      }, { passive: false, signal });
    });
  }
  destroy() { this.controller.abort(); }
}
export const roster = { 'canvas-input': { view: CanvasInput } };
