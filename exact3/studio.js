import { session } from './session';
import { presenter } from './dom';
import { create, destroy } from './studio/modules/web/index';
import { renderReply } from './studio/modules/web/reply';
import { render } from '../studio/render';
import { implementation as clipboardSession } from '/exact-pkg/clipboard/clipboard.mjs';

const app = await (await fetch('/contract.json')).json();
const draw = (_surface, args, ctx, frame) => render(args, ctx, frame);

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
addEventListener('pagehide', (event) => { if (!event.persisted) clipboard.destroy(); });
session(app, 'Studio', answer, presenter(app, draw, views), { clipboard });
