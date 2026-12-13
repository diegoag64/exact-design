// Exact3 projects fixed SVG lengths. Keep the variable geometry here and
// let Contract own the fraction, theme names, motion preference and labels.
function svg(tag, attributes) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  return node;
}

export function renderRing(element, props) {
  const { diameter, thickness, startColor, endColor, trackColor, ringName, still } = props;
  const center = diameter / 2;
  const fraction = Math.max(0, Math.min(1, Number(props.progressValue)));
  const key = [diameter, thickness, startColor, endColor, trackColor, ringName].join(':');
  if (element.dataset.geometry !== key) {
    const root = svg('svg', { width: diameter, height: diameter, viewBox: `0 0 ${diameter} ${diameter}` });
    const defs = svg('defs', {});
    const gradient = svg('linearGradient', { id: ringName, x1: '0%', y1: '0%', x2: '100%', y2: '100%' });
    gradient.append(
      svg('stop', { offset: '0%', 'stop-color': `var(--${startColor})` }),
      svg('stop', { offset: '100%', 'stop-color': `var(--${endColor})` }),
    );
    defs.append(gradient);
    const circle = { cx: center, cy: center, r: center - thickness / 2, fill: 'none', 'stroke-width': thickness };
    root.append(
      defs,
      svg('circle', { ...circle, stroke: `var(--${trackColor})` }),
      svg('circle', {
        ...circle,
        stroke: `url(#${ringName})`,
        'stroke-linecap': 'round',
        pathLength: 100,
        'stroke-dasharray': '100 100',
        transform: `rotate(-90 ${center} ${center})`,
      }),
    );
    element.replaceChildren(root);
    element.dataset.geometry = key;
  }
  const arc = element.firstElementChild.lastElementChild;
  arc.style.display = fraction > 0 ? '' : 'none';
  arc.setAttribute('stroke-dashoffset', 100 - 100 * fraction);
  arc.style.animation = String(still) === 'true' ? 'none' : 'ringIn 1.2s cubic-bezier(0.2, 0.8, 0.2, 1) both';
}
