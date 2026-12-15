// Only the compatibility publication needs the direct URL frame.
import * as studio from './studio.js';
import { mountFrame } from './frame.js';

export const abi = studio.abi;
export const roster = { ...studio.roster, 'studio-frame': {} };
export const { setProps, destroy } = studio;

export function create(tag, node, props, send) {
  if (tag !== 'studio-frame') return studio.create(tag, node, props, send);
  const view = mountFrame(node, send);
  view.update(JSON.parse(props));
  return view;
}
