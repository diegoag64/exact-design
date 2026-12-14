import { journalView } from './ember/modules/web/storage.js';
import { renderRing } from './ember/modules/web/ring.js';
import { session } from './session';
import { presenter } from './dom';
import * as sources from './ember/app';
const compare = document.documentElement.dataset.before;
const app = await (
  await fetch(compare ? '/.exact/gen/' + compare + '/contract.json' : '/contract.json')
).json();
window.__exactDesignBuild = crypto.randomUUID();
addEventListener(
  'click',
  (e) => {
    if (document.getElementById('exact-inspect')) {
      e.stopImmediatePropagation();
      e.preventDefault();
    }
  },
  true,
);
const present = presenter(app, undefined, undefined, {
  'ember-ring': renderRing,
  'ember-storage': (element, props) => {
    if (!element.storageView) {
      const view = journalView((_, message) => props.message(null, message));
      element.storageView = view;
      addEventListener('pagehide', (event) => { if (!event.persisted) view.destroy(); });
    }
    element.storageView.update(props);
  },
});
// Only transient controls are shared by Studio frames. Each frame owns its
// queue and reads the committed journal from the same origin database.
const local = new Set(['journal', 'storageReady', 'storageError', 'edits', 'ticket', 'choices', 'choice']);
session(app, 'App', (source, args) => sources[source](...args), present, local);
if (!compare)
  setInterval(async () => {
    const reply = await fetch('/__dev/digest').catch(() => null);
    if (reply?.ok && (await reply.text()) !== app.version) location.reload();
  }, 2000);
