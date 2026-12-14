import { session } from './session';
import { presenter } from './dom';
import { create, destroy } from './studio/modules/web/index';
import { mountFrame } from './studio/modules/web/frame';
import { renderReply } from './studio/modules/web/reply';
import { mountMarks } from '/studio-data.js';
import { implementation as clipboardSession } from '/exact-pkg/clipboard/clipboard.mjs';

const app = await (await fetch('/contract.json')).json();
const mounted = new Map();

function releaseViews(all = false) {
  for (const [node, view] of mounted) {
    if (!all && node.isConnected) continue;
    view.destroy();
    mounted.delete(node);
  }
}

// Exercise the same JSON boundary as the publisher in the comparison host.
async function answer(name, args, signal) {
  if (!navigator.serviceWorker.controller || !Object.hasOwn(app.sources, name))
    throw Error('Studio data is unavailable');
  const body = Object.fromEntries(app.sources[name].map((key, i) => [key, args[i]]));
  const response = await fetch('/_studio/' + name, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });
  if (!response.ok) throw Error('Studio source failed: ' + name);
  return response.json();
}

const views = {
  'studio-frame'(node, props) {
    if (!mounted.has(node)) {
      const view = mountFrame(node, (event, ...args) => view.props[event]?.(null, ...args));
      mounted.set(node, view);
    }
    const view = mounted.get(node);
    view.props = props;
    view.update(props);
  },
  'studio-marks'(node, props) {
    if (!mounted.has(node)) mounted.set(node, mountMarks(node));
    mounted.get(node).update(props);
  },
  'studio-reply'(node, props) {
    renderReply(node, props.reply);
  },
  'studio-data'(node, props) {
    if (node.isConnected) return;
    create('studio-data', node, '{}', (event, ...args) => props[event](null, ...args));
    addEventListener('pagehide', (event) => { if (!event.persisted) destroy(node); });
  },
};
// Use the publisher's grant and foreground checks on the comparison host too.
const clipboard = clipboardSession({
  grants: STUDIO_GRANTS,
  foreground: () => document.visibilityState !== 'hidden',
});
addEventListener('pagehide', (event) => {
  if (event.persisted) return;
  releaseViews(true);
  clipboard.destroy();
});
const present = presenter(app, views);
session(app, 'Studio', answer, (frame) => {
  present(frame);
  // A project switch replaces the keyed editor. Wait until the presenter
  // finishes moving retained nodes before disposing disconnected ones.
  releaseViews();
}, { clipboard });
