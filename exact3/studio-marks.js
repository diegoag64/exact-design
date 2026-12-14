import { render } from '../studio/render';

// Contract owns the scene and camera. A surface owns only the browser bitmap
// and the subscriptions needed to keep it sharp between Contract updates.
export function mountMarks(node) {
  const canvas = document.createElement('canvas');
  canvas.style.cssText = 'display:block;width:100%;height:100%';
  node.append(canvas);
  const ctx = canvas.getContext('2d');
  let args, resolution, queued = false;
  const draw = (cause) => {
    if (!args || !node.isConnected) return;
    const width = node.clientWidth, height = node.clientHeight, scale = devicePixelRatio;
    const w = Math.round(width * scale), h = Math.round(height * scale);
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    if (!w || !h) return;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    render(args, ctx, { width, height, cause });
  };
  const resize = new ResizeObserver(() => draw('resize'));
  resize.observe(node);
  // Moving between displays can change the pixel ratio without a CSS resize.
  const watchScale = () => {
    resolution = matchMedia(`(resolution: ${devicePixelRatio}dppx)`);
    resolution.addEventListener('change', watchScale, { once: true });
    draw('resize');
  };
  watchScale();
  const fonts = () => draw('font');
  document.fonts.addEventListener('loadingdone', fonts);
  return {
    update(p) {
      // The web publisher serializes module props as strings. The comparison
      // host passes Contract numbers and booleans directly.
      const next = [
        p.drawing, p.selection, Number(p.magnification), Number(p.panX), Number(p.panY),
        Number(p.dragX), Number(p.dragY), String(p.resizing) === 'true',
        String(p.snapping) === 'true', String(p.guidesOnly) === 'true',
      ];
      if (args && next.every((v, i) => v === args[i])) return;
      args = next;
      // Both hosts can create views before attaching them to the document.
      if (queued) return;
      queued = true;
      queueMicrotask(() => {
        queued = false;
        draw('props');
      });
    },
    destroy() {
      args = null;
      resize.disconnect();
      resolution.removeEventListener('change', watchScale);
      document.fonts.removeEventListener('loadingdone', fonts);
      canvas.remove();
    },
  };
}
