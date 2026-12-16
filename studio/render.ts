import type { Ctx2D, Frame } from './host';
import type { Workspace } from './workspace';
import { snapTargets, type SnapTarget } from './snapping';
import { resolveLayer } from './model';

type View = Workspace['views'][number];
type Scene = Workspace & {active: string};
const scenes = new WeakMap<Ctx2D, {drawing: string; workspace: Scene; titleGaps: Map<string, number>; screens: Map<string, Scene['screens'][number]>}>();
const labelWidths = new WeakMap<Ctx2D, Map<string, number>>();

function labelWidth(c: Ctx2D, text: string) {
  let widths = labelWidths.get(c);
  if (!widths) labelWidths.set(c, widths = new Map());
  const key = `${c.font}\0${text}`;
  let width = widths.get(key);
  if (width === undefined) {
    width = c.measureText(text).width;
    if (widths.size >= 512) widths.clear();
    widths.set(key, width);
  }
  return width;
}

// Exact components render screen content. Canvas only draws editor decorations.
// With `guidesOnly` the view draws the titles and the selection as elements, and this draws the snap guides alone.
export function render(args: unknown[], c: Ctx2D, frame: Frame) {
  const [drawing, selected, zoom, panX, panY, dx, dy, resizing, snapping, guidesOnly] = args as [string, string, number, number, number, number, number, boolean, boolean, boolean];
  let scene = scenes.get(c);
  if (!scene || scene.drawing !== drawing) {
    const workspace = JSON.parse(drawing || '{}') as Scene;
    scene = {drawing, workspace, titleGaps: new Map(), screens: new Map((workspace.screens ?? []).map(screen => [screen.id, screen]))};
    scenes.set(c, scene);
  }
  const {workspace, screens} = scene;
  // A loaded face can change text widths, so cached label metrics start over.
  if (frame.cause === 'font' || frame.causes?.includes('font')) labelWidths.delete(c);
  c.clearRect(0, 0, frame.width, frame.height);
  c.save(); c.translate(panX, panY); c.scale(zoom, zoom);
  const views = workspace.views ?? [];
  const activeView = views.find(view => view.id === workspace.active);
  const activeBounds = activeView && activeView.id === selected ? {
    ...activeView,
    x: activeView.x + (resizing ? 0 : dx), y: activeView.y + (resizing ? 0 : dy),
    width: Math.max(100, activeView.width + (resizing ? dx : 0)),
    height: Math.max(100, activeView.height + (resizing ? dy : 0)),
  } : activeView;
  for (const view of views) {
    const active = view === activeView;
    const frameSelected = active && selected === view.id;
    const bounds = activeBounds && active ? activeBounds : view;
    const {x: vx, y: vy, width: vw, height: vh} = bounds;
    // Retain the active frame's handles and snap guides even outside the view.
    // The margin includes the label above the frame in screen pixels.
    if (!active && (panX + (vx + vw) * zoom < -32 || panX + vx * zoom > frame.width + 32 || panY + (vy + vh) * zoom < -32 || panY + vy * zoom > frame.height + 32)) continue;
    if (!guidesOnly) {
      // Cache world-space clearance across camera updates. Only the selected
      // frame moves during a drag, so check it separately from static frames.
      let gap = scene.titleGaps.get(view.id);
      if (gap === undefined || frameSelected && (dx || dy)) {
        gap = Infinity;
        for (const other of workspace.views) {
          if (other.id !== view.id && other.id !== workspace.active) gap = Math.min(gap, gapAbove(bounds, other));
        }
        if (!frameSelected || (!dx && !dy)) scene.titleGaps.set(view.id, gap);
      }
      if (!active && activeBounds) gap = Math.min(gap, gapAbove(bounds, activeBounds));
      drawMarks(c, bounds, screens.get(view.screenId)!, active, selected, zoom, dx, dy, resizing, gap * zoom, workspace.views);
    }
    if (frameSelected && snapping) {
      const targets = snapTargets(view, workspace.views);
      const tx = targets.x.find(t => Math.abs(t.value - vx) < 0.001);
      const ty = targets.y.find(t => Math.abs(t.value - vy) < 0.001);
      if (tx) drawGuide(c,tx,true,vx,vy,vw,vh,zoom);
      if (ty) drawGuide(c,ty,false,vx,vy,vw,vh,zoom);
    }
  }
  c.restore();
}

function gapAbove(view: View, other: View) {
  if (other.x >= view.x + view.width || other.x + other.width <= view.x || other.y >= view.y) return Infinity;
  return view.y - other.y - other.height;
}

/** A frame's title, and the selection's outline, handle and size badge. */
function drawMarks(c: Ctx2D, view: View, screen: Scene['screens'][number], active: boolean, selected: string, zoom: number, dx: number, dy: number, resizing: boolean, gap: number, views: View[]) {
  const {x: vx, y: vy, width: vw, height: vh} = view;
  const frameSelected = active && selected === view.id;
  c.save(); c.translate(vx,vy);
  // Labels stay at 11 CSS pixels. Measuring at that size also reuses metrics
  // across zoom levels instead of measuring a different font on every tick.
  c.save(); c.scale(1 / zoom, 1 / zoom);
  if (gap >= 20) drawLabel(c, screen.name, view.name, vw * zoom, frameSelected);
  c.restore();
  if (frameSelected) drawSize(c, view, views, zoom);
  const original = active && !screen.source ? screen.layers.find(n => n.id === selected) : undefined;
  let n = original && {...original};
  if(n) {
    if(resizing) { n.width=Math.max(1,n.width+dx); n.height=Math.max(1,n.height+dy); n.right-=dx; }
    else { n.x+=dx; n.y+=dy; }
    n=resolveLayer(n,vw);
  }
  if(n || frameSelected) {
    const x=frameSelected?0:n!.x, y=frameSelected?0:n!.y;
    const w=frameSelected?vw:n!.width, h=frameSelected?vh:n!.height;
    c.strokeStyle = '#0d99ff'; c.lineWidth = 1 / zoom; c.strokeRect(x,y,w,h);
    const hx=x+w,hy=y+h;
    c.fillStyle='#ffffff'; c.fillRect(hx-3/zoom,hy-3/zoom,6/zoom,6/zoom); c.strokeRect(hx-3/zoom,hy-3/zoom,6/zoom,6/zoom);
  }
  c.restore();
}

/** Frame title: screen name, then the viewport in a quieter tone, truncated rather than squeezed. */
function drawLabel(c: Ctx2D, name: string, variant: string, width: number, selected: boolean) {
  const size = 11, y = -8;
  c.font = `500 ${size}px system-ui`; c.textBaseline = 'alphabetic'; c.textAlign = 'left';
  const fit = (text: string, room: number) => {
    if (labelWidth(c, text) <= room) return text;
    let end = text.length; while (end > 1 && labelWidth(c, text.slice(0, end) + '…') > room) end--;
    return end > 1 ? text.slice(0, end) + '…' : '';
  };
  const first = fit(name, width);
  if (!first) return;
  c.fillStyle = selected ? '#0d99ff' : '#8c8c8c'; c.fillText(first, 0, y);
  if (first !== name) return;
  const gap = 6, offset = labelWidth(c, name) + gap;
  c.font = `${size}px system-ui`; const rest = fit(variant, width - offset);
  if (rest) { c.fillStyle = selected ? '#0d99ffb3' : '#8c8c8cb3'; c.fillText(rest, offset, y); }
}

/** Figma-style size badge centred under the selected frame. */
function drawSize(c: Ctx2D, view: View, views: View[], zoom: number) {
  const {width, height} = view;
  const text = `${Math.round(width)} × ${Math.round(height)}`;
  c.font = `500 ${10 / zoom}px system-ui`; c.textBaseline = 'middle'; c.textAlign = 'center';
  const w = c.measureText(text).width + 10 / zoom, h = 16 / zoom, x = width / 2 - w / 2, y = height + 8 / zoom;
  // A badge can be wider than its frame. Reserve title space above neighbors.
  const left = view.x + x, top = view.y + y;
  if (views.some(other => other.id !== view.id && other.x < left + w && other.x + other.width > left
    && other.y - 20 / zoom < top + h && other.y + other.height > top)) return;
  c.fillStyle = '#0d99ff'; c.beginPath(); c.roundRect(x, y, w, h, 3 / zoom); c.fill();
  c.fillStyle = '#ffffff'; c.fillText(text, width / 2, y + h / 2 + 0.5 / zoom);
}

function drawGuide(c: Ctx2D, target: SnapTarget, horizontal: boolean, x: number, y: number, width: number, height: number, zoom: number) {
  c.save(); c.strokeStyle='#e44c91'; c.fillStyle='#e44c91'; c.lineWidth=1/zoom;
  const line = (x1: number,y1: number,x2: number,y2: number) => {c.beginPath();c.moveTo(x1,y1);c.lineTo(x2,y2);c.stroke();};
  if (!target.gap) {
    if(horizontal) line(target.guide,Math.min(target.start,y)-12/zoom,target.guide,Math.max(target.end,y+height)+12/zoom);
    else line(Math.min(target.start,x)-12/zoom,target.guide,Math.max(target.end,x+width)+12/zoom,target.guide);
  } else {
    const end = horizontal ? (x>target.guide?x:x+width) : (y>target.guide?y:y+height);
    const cross = horizontal ? y-30/zoom : x-14/zoom;
    if(horizontal) {
      line(target.guide,cross,end,cross);line(target.guide,cross-3/zoom,target.guide,cross+3/zoom);line(end,cross-3/zoom,end,cross+3/zoom);
    } else {
      line(cross,target.guide,cross,end);line(cross-3/zoom,target.guide,cross+3/zoom,target.guide);line(cross-3/zoom,end,cross+3/zoom,end);
    }
    c.font=`${10/zoom}px system-ui`;c.textAlign='center';c.textBaseline='bottom';
    c.fillText(`${Math.round(Math.abs(end-target.guide))}`,horizontal?(target.guide+end)/2:cross,horizontal?cross-4/zoom:(target.guide+end)/2);
  }
  c.restore();
}
