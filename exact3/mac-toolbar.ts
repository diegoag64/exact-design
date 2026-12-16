// Web centers the toolbar with a data-center translation. AppKit can center
// the same content in a full-width row, leaving the empty space pass-through.
export function macToolbar(source: string) {
  // Both drawers and the simulator's fit calculation reserve space above zoom.
  const wide = 'canvasWidth >= 800';
  const inset = 'viewport.width >= 1000 ? 64 : 120';
  if (source.split(inset).length !== 4) throw Error('Unexpected Studio drawer insets');
  source = source.replaceAll(inset, wide + ' ? 64 : 120');
  const start = /^( +)row class=FloatingBar display=\(panelOverlay \? "none" : "flex"\) position="absolute" bottom=16 left="50%" data-center="x" z-index=2:$/m;
  const zoom = 'right=16 bottom=(viewport.width >= 1000 ? 16 : 72) z-index=2:';
  const match = start.exec(source);
  const end = source.indexOf(zoom);
  if (!match || end < match.index) throw Error('Missing Studio toolbar or zoom controls');
  const indent = match[1];
  const next = source.lastIndexOf('\n', end);
  const buttons = source.slice(match.index + match[0].length, next);
  if (!buttons.includes('testId="toggle-native"') || !source.slice(next, end).startsWith('\n' + indent + 'row class=FloatingBar '))
    throw Error('Unexpected Studio toolbar layout');
  // At 800 points the 394-point toolbar clears the 173-point zoom bar
  // and its right inset, with room for a gap. Count only the visible canvas.
  return source.slice(0, match.index) +
    indent + 'row display=(panelOverlay ? "none" : "flex") position="absolute" bottom=16 left=0 width="100%" justify-content="center" pointer-events="none" z-index=2:\n' +
    indent + '  row class=FloatingBar pointer-events="auto":' +
    buttons.replace(/\n/g, '\n  ') +
    source.slice(next).replace(zoom, zoom.replace('viewport.width >= 1000', wide));
}
