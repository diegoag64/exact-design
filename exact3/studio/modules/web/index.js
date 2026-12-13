import { connect } from '/studio-data.js';

export const abi = 1;
export const roster = { 'studio-data': {} };
const sessions = new WeakMap();

export function create(tag, node, props, send) {
  const controller = new AbortController();
  sessions.set(node, controller);
  connect(send, controller.signal).catch((error) => {
    if (!controller.signal.aborted) {
      console.error(error);
      send('message', 'unavailable');
    }
  });
  return node;
}

export function setProps() {}
export function destroy(node) {
  sessions.get(node)?.abort();
  sessions.delete(node);
}
