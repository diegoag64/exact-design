import { lucidePaths } from '../tools/lucide.mjs';

// AppKit bakes each SVG before launch. Branch outside the SVG so the
// geometry is literal while the surrounding control still supplies its ink.
export async function macIcons() {
  const paths = await lucidePaths();
  // Contract inlines props. Bind the name once so a list lookup in the
  // caller doesn't run again for every candidate in the catalog.
  const choices = paths.map(([name, d], i) => `      ${i ? 'elif' : 'if'} glyph == ${JSON.stringify(name)}:
        svg width=size height=size viewBox="0 0 24 24" flex-shrink=0 aria-hidden=true pointer-events="none":
          path d=${JSON.stringify(d)}
            fill="none"
            stroke="currentColor"
            stroke-width=1.75
            stroke-linecap="round"
            stroke-linejoin="round"`);
  return `component Icon:
  props:
    name: string
    size: number
  view:
    for glyph in [name] key=glyph:
${choices.join('\n')}
      else:
        column width=size height=size flex-shrink=0 aria-hidden=true pointer-events="none"
`;
}
