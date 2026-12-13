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
// Preserve the original v1 bytes so existing previews and reloads see the
// same journal. BroadcastChannel only synchronizes transient controls.
const key = 'app:/data/ember.json';
const journal = {
  slot: 'journal',
  read: () => localStorage.getItem(key) ?? '',
  write: (value) => localStorage.setItem(key, value),
  subscribe(refresh) {
    addEventListener('storage', (e) => {
      if (e.key === key || e.key === null) refresh();
    });
    addEventListener('pageshow', refresh);
  },
  mutate([, ...inputs], commit) {
    // Every write takes the journal first. Re-read it under the lock and
    // keep the lock through the Contract's success action and storage write.
    const run = () => commit([journal.read(), ...inputs]);
    return navigator.locks ? navigator.locks.request('ember-board', run) : run();
  },
};
const present = presenter(app, undefined, undefined, { 'ember-ring': renderRing });
session(app, 'App', (source, args) => sources[source](...args), present, journal);
if (!compare)
  setInterval(async () => {
    const reply = await fetch('/__dev/digest').catch(() => null);
    if (reply?.ok && (await reply.text()) !== app.version) location.reload();
  }, 2000);
