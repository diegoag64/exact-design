import { connect, mountEditor, mountMarks } from '/studio-data.js';
import { mountFrame } from './frame.js';
import { renderReply } from './reply.js';

export const abi = 1;
export const roster = { 'studio-data': {}, 'studio-reply': {}, 'studio-marks': {}, 'studio-frame': {} };
const sessions = new WeakMap();

export function create(tag, node, props, send) {
  if (tag === 'studio-marks' || tag === 'studio-frame') {
    const view = tag === 'studio-marks' ? mountMarks(node) : mountFrame(node, send);
    view.update(JSON.parse(props));
    return view;
  }
  if (tag === 'studio-reply') {
    setProps(node, props);
    return node;
  }
  const controller = new AbortController();
  sessions.set(node, controller);
  // Both hosts can call create before the module is attached to its parent.
  queueMicrotask(() => {
    if (!controller.signal.aborted) mountEditor(node, controller.signal);
  });
  connect(send, controller.signal).catch((error) => {
    if (!controller.signal.aborted) {
      console.error(error);
      send('message', 'unavailable');
    }
  });
  return node;
}

export function setProps(node, props) {
  if (sessions.has(node)) return;
  if (node.update) node.update(JSON.parse(props));
  else renderReply(node, JSON.parse(props).reply);
}
export function destroy(node) {
  if (node.destroy) return node.destroy();
  sessions.get(node)?.abort();
  sessions.delete(node);
}
