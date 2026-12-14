import { connect, mountEditor } from '/studio-data.js';
import { renderReply } from './reply.js';

export const abi = 1;
export const roster = { 'studio-data': {}, 'studio-reply': {} };
const sessions = new WeakMap();

export function create(tag, node, props, send) {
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
  if (!sessions.has(node)) renderReply(node, JSON.parse(props).reply);
}
export function destroy(node) {
  sessions.get(node)?.abort();
  sessions.delete(node);
}
