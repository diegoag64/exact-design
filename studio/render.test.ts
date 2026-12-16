import {test, expect} from 'bun:test';
import {render} from './render';
import {createWorkspace} from './workspace';
import type {Ctx2D, Frame} from './host';

function context() {
  const labels: string[] = [];
  let measures = 0, strokes = 0;
  const c = new Proxy({font: ''}, {get(target, key) {
    if (key === 'measureText') return (text: string) => { measures++; return {width: text.length * 6}; };
    if (key === 'fillText') return (text: string) => labels.push(text);
    if (key === 'stroke' || key === 'strokeRect') return () => { strokes++; };
    return key in target ? target[key as keyof typeof target] : () => {};
  }}) as unknown as Ctx2D;
  return {c, labels, measures: () => measures, strokes: () => strokes};
}
const frame = {width: 1280, height: 800} as Frame;

test('camera changes reuse label metrics and document edits invalidate the scene', () => {
  const ctx = context(), workspace = createWorkspace();
  const draw = (zoom: number) => render([JSON.stringify({...workspace, active: ''}), '', zoom, 0, 0, 0, 0, false, false], ctx.c, frame);
  draw(1);
  const measures = ctx.measures();
  draw(0.8);
  expect(ctx.measures()).toBe(measures);
  workspace.screens[0].name = 'Renamed';
  ctx.labels.length = 0;
  draw(1);
  expect(ctx.labels).toContain('Renamed');
  expect(ctx.labels).not.toContain('Home');
});

test('offscreen labels reappear when panned into view and active decorations remain', () => {
  const ctx = context(), workspace = createWorkspace();
  workspace.views[0].x = 2000;
  const draw = (pan: number, active = '') => render([JSON.stringify({...workspace, active}), '', 1, pan, 0, 0, 0, false, false], ctx.c, frame);
  draw(0);
  expect(ctx.labels).toEqual([]);
  draw(-2000);
  expect(ctx.labels).toContain('Home');
  ctx.labels.length = 0;
  draw(0, workspace.views[0].id);
  expect(ctx.labels).toContain('Home');
});

test('a font load remeasures labels and an empty truncation draws no text', () => {
  const ctx = context(), workspace = createWorkspace();
  const draw = (zoom: number, cause = 'args') => render([JSON.stringify({...workspace, active: ''}), '', zoom, 0, 0, 0, 0, false, false], ctx.c, {...frame, cause, causes: [cause]} as Frame);
  draw(1);
  const measures = ctx.measures();
  draw(1);
  expect(ctx.measures()).toBe(measures);
  draw(1, 'font');
  expect(ctx.measures()).toBeGreaterThan(measures);
  ctx.labels.length = 0;
  draw(0.01);
  expect(ctx.labels).toEqual([]);
});

test('guides only leaves titles and the selection to the view and still draws snap guides', () => {
  const ctx = context(), workspace = createWorkspace();
  const first = workspace.views[0];
  workspace.views.push({...first, id: 'aligned', y: first.y + first.height + 200});
  const draw = (snapping: boolean, guidesOnly: boolean) => render([JSON.stringify({...workspace, active: first.id}), first.id, 1, 0, 0, 0, 0, false, snapping, guidesOnly], ctx.c, frame);
  draw(false, true);
  expect(ctx.labels).toEqual([]);
  expect(ctx.strokes()).toBe(0);
  draw(true, true);
  expect(ctx.labels.some(label => label.includes('×'))).toBe(false);
  const guides = ctx.strokes();
  expect(guides).toBeGreaterThan(0);
  draw(true, false);
  expect(ctx.labels.some(label => label.includes('×'))).toBe(true);
  expect(ctx.strokes()).toBeGreaterThan(guides * 2);
});

test('frame titles and dimensions yield to nearby previews and return when space opens up', () => {
  const ctx = context(), workspace = createWorkspace();
  const first = workspace.views[0];
  workspace.views.push({...first, id: 'below', name: 'Below', y: first.height + 64});
  const drawing = JSON.stringify({...workspace, active: first.id});
  function draw(zoom: number, dy = 0) {
    ctx.labels.length = 0;
    render([drawing, first.id, zoom, 0, 0, 0, dy, false, false], ctx.c, frame);
    return ctx.labels;
  }
  expect(draw(0.2)).toEqual(['Home', 'Custom']);
  expect(draw(0.5)).toEqual(['Home', 'Custom', 'Home', 'Below']);
  expect(draw(1)).toContain('720 × 520');
  expect(draw(1, 55)).toEqual(['Home', 'Custom']);
  expect(draw(1)).toContain('Below');
});
