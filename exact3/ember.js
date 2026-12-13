import { session } from './session';
import { presenter } from './dom';
import { answer, invalidateBoard } from '../examples/ember/app';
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
const reload = session(
  app,
  'App',
  async (source, ...args) => {
    const run = () => {
      invalidateBoard();
      return answer(source, ...args);
    };
    return navigator.locks ? navigator.locks.request('ember-board', run) : run();
  },
  presenter(app),
);
addEventListener('storage', (e) => {
  if (e.key === 'app:/data/ember.json') reload(['board', 'day']);
});
if (!compare)
  setInterval(async () => {
    const reply = await fetch('/__dev/digest').catch(() => null);
    if (reply?.ok && (await reply.text()) !== app.version) location.reload();
  }, 2000);
