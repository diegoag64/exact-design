// The database belongs to this Ember origin, independent of the plan or route.
// Store meal rows by ID. The header preserves insertion order and the rest of
// the v1 journal. One transaction publishes both, or neither.
const name = 'dev.exactdesign.ember';
const preview = 'app:/data/ember.json';
const published = /^exact:persist:v1:([0-9a-f]{12}):journal$/;
const stores = ['header', 'entries'];

function validate(data) {
  const record = (v) => v && typeof v === 'object' && !Array.isArray(v);
  const id = (e) => typeof e?.id === 'string' && e.id.length > 0;
  const numbers = (obj, keys) => record(obj) && keys.every((key) => Number.isFinite(obj[key]));
  if (data?.v !== 1 || typeof data.seeded !== 'string' || !record(data.profile) ||
      (data.entrySequence !== undefined && (!Number.isSafeInteger(data.entrySequence) || data.entrySequence < 0)) ||
      !['name', 'goal', 'activity'].every((key) => typeof data.profile[key] === 'string') ||
      typeof data.profile.onboarded !== 'boolean' ||
      !numbers(data.profile, ['weight', 'target', 'height', 'age', 'calories', 'protein', 'carbs', 'fat', 'steps', 'water']) ||
      !record(data.water) || !Object.values(data.water).every(Number.isFinite) ||
      !record(data.moves) || !Object.values(data.moves).every((m) => numbers(m, ['steps', 'active', 'exercise'])) ||
      !Array.isArray(data.weights) || !data.weights.every((w) => typeof w?.day === 'string' && Number.isFinite(w.kg)) ||
      !Array.isArray(data.sessions) || !data.sessions.every((s) => id(s) && typeof s.day === 'string' &&
        typeof s.kind === 'string' && typeof s.when === 'string' && numbers(s, ['minutes', 'kcal', 'km'])) ||
      !Array.isArray(data.entries) ||
      !data.entries.every((e) => id(e) && typeof e.food === 'string' && typeof e.meal === 'string' &&
        typeof e.day === 'string') || new Set(data.entries.map((e) => e.id)).size !== data.entries.length)
    throw Error('Invalid journal');
  return data;
}

function legacyJournals() {
  const copies = new Map(), seen = new Set();
  let damaged = false;
  for (const key of Object.keys(localStorage).sort()) {
    const match = published.exec(key);
    if (!match && key !== preview) continue;
    const raw = localStorage.getItem(key);
    // Access errors must stop the entire import. A malformed value only
    // disqualifies that copy and requires an explicit choice of another.
    try {
      const journal = match ? JSON.parse(raw) : raw;
      if (journal === '' || seen.has(journal)) continue;
      const data = validate(JSON.parse(journal));
      copies.set(match ? 'Web ' + match[1] : 'Preview', data);
      seen.add(journal);
    } catch {
      damaged = true;
    }
  }
  if (damaged && !copies.size) throw Error('No readable journal');
  const prompt = damaged || copies.size > 1;
  return { choices: prompt ? journalChoices(copies) : copies, prompt, damaged };
}

// Show the same distinguishing details on otherwise identical cards.
// A build digest doesn't tell us which copy the user last edited.
function journalChoices(copies) {
  const count = (n, unit) => n + ' ' + unit + (n === 1 ? '' : 's');
  const cards = [...copies].map(([source, data]) => {
    const { profile, entries, sessions } = data;
    const details = [
      profile.name + ' · ' + profile.weight + ' kg',
      count(entries.length, 'food') + ' · ' + count(sessions.length, 'workout'),
      'Started ' + data.seeded + ' · ' + profile.calories + ' kcal/day',
    ];
    return { source, data, details };
  });
  // Refine ties one detail at a time. Only compare history for ambiguous
  // copies, including earlier days when the most recent totals match.
  const groups = new Map();
  for (const card of cards) {
    const key = JSON.stringify(card.details);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(card);
  }
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const facts = group.map(({ data }) => journalFacts(data));
    const keys = new Set(facts.flatMap((f) => [...f.keys()]));
    let distinct = 1;
    for (const key of keys) {
      const values = facts.map((f) => f.get(key) ?? 'Not logged');
      if (values.every((v) => v === values[0])) continue;
      const next = new Set(group.map((card, i) => JSON.stringify([card.details, values[i]]))).size;
      if (next === distinct) continue;
      group.forEach((card, i) => card.details.push(key + ' · ' + values[i]));
      distinct = next;
      if (distinct === group.length) break;
    }
  }
  return new Map(cards.map(({ source, data, details }) => {
    const label = [...details, source].map((s) => s.replace(/[\r\n\t]/g, ' ')).join('\t');
    return [label, data];
  }));
}

function journalFacts(data) {
  const facts = new Map();
  for (const day of Object.keys(data.water).sort().reverse())
    facts.set(day, data.water[day] + ' of ' + data.profile.water + ' glasses');
  for (const [key, value] of Object.entries(data.profile))
    facts.set(key, String(value));
  data.entries.forEach((e, i) => facts.set('Food ' + (i + 1), e.day + ' · ' + e.meal + ' · ' + e.food));
  data.sessions.forEach((s, i) => facts.set('Workout ' + (i + 1), s.day + ' · ' + s.kind + ' · ' + s.minutes + ' min · ' + s.when));
  for (const w of data.weights) facts.set('Weight on ' + w.day, w.kg + ' kg');
  for (const [day, m] of Object.entries(data.moves))
    facts.set('Activity on ' + day, m.steps + ' steps · ' + m.active + ' kcal · ' + m.exercise + ' min');
  return facts;
}

function open() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name, 1);
    let blocked = false;
    request.onupgradeneeded = () => {
      request.result.createObjectStore('header');
      request.result.createObjectStore('entries', { keyPath: 'id' });
    };
    request.onblocked = () => {
      blocked = true;
      reject(Error('Database upgrade blocked'));
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => blocked ? request.result.close() : resolve(request.result);
  });
}

function write(tx, previous, data, revision) {
  const { entries, ...fields } = validate(data);
  const rows = tx.objectStore('entries');
  const old = new Map(previous?.entries.map((e) => [e.id, e]));
  for (const e of entries) {
    if (JSON.stringify(old.get(e.id)) !== JSON.stringify(e)) rows.put(e);
    old.delete(e.id);
  }
  for (const id of old.keys()) rows.delete(id);
  tx.objectStore('header').put({ revision, fields, order: entries.map((e) => e.id) }, 'current');
}

// A write compares its base revision inside the readwrite transaction. On a
// conflict, return the winner so Contract can recompute its queued gesture.
function transact(db, previous, edit, choice, reopening = false) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(stores, edit || !previous ? 'readwrite' : 'readonly');
    let result;
    tx.onabort = () => reject(tx.error || Error('Journal transaction aborted'));
    tx.oncomplete = () => resolve(result);
    // An exception escaping an IDB callback becomes an uncaught page error.
    // Abort explicitly so malformed imports cannot leave a partial journal.
    const guard = (run) => () => {
      try { run(); } catch (error) {
        tx.abort();
        reject(error);
      }
    };
    const header = tx.objectStore('header').get('current');
    header.onsuccess = guard(() => {
      const current = header.result;
      const revision = current?.revision ?? 0;
      if (edit && previous.revision === revision) {
        const data = JSON.parse(edit.journal);
        write(tx, previous.data, data, revision + 1);
        result = { revision: revision + 1, data, saved: true };
      } else if (!current) {
        if (previous?.revision === 0) { result = previous; return; }
        if (previous) throw Error('Missing journal header');
        const { choices, prompt, damaged } = legacyJournals();
        if (prompt && !choices.has(choice)) {
          result = { choices: [...choices.keys()], damaged };
          return;
        }
        const data = choices.get(choice) ?? choices.values().next().value;
        if (data) write(tx, null, data, 1);
        result = { revision: data ? 1 : 0, data, imported: !!data };
      } else if (!reopening && previous?.revision === revision) {
        result = previous;
      } else {
        const rows = tx.objectStore('entries').getAll();
        rows.onsuccess = guard(() => {
          const byId = new Map(rows.result.map((row) => [row.id, row]));
          const entries = current.order.map((id) => byId.get(id));
          if (byId.size !== entries.length) throw Error('Unexpected journal rows');
          result = { revision, data: validate({ ...current.fields, entries }) };
        });
      }
    });
  });
}

export function journalView(send) {
  let db, channel, snapshot, closed = false, completed = 0, chosen = '';
  const notify = (text) => { if (!closed) send('message', text); };
  let retry = 0;
  function unavailable() {
    db?.close();
    db = undefined;
    chosen = '';
    notify('blocked:Could not open your Ember journal. Check browser storage and try again. Your previous data was left in place.');
  }
  const text = () => snapshot.data ? JSON.stringify(snapshot.data) : '';
  async function read(reopening = false) {
    if (!db || closed) return;
    // A reopened database can have a different journal at the same
    // revision. Reload its rows, but keep the missing-header safeguard.
    const next = await transact(db, snapshot, null, chosen, reopening);
    if (next.choices) return notify((next.damaged ? 'repair:' : 'choose:') + next.choices.join('\n'));
    if (!reopening && next === snapshot) return;
    snapshot = next;
    notify('read:' + text());
    if (next.imported && !closed) channel?.postMessage(next.revision);
  }
  // Serialize refreshes with acknowledgments so late reads cannot replace a
  // newer commit. Other tabs send only a wake-up, never a journal or an edit.
  async function connect() {
    if (closed || db) return;
    const connection = await open();
    if (closed) return connection.close();
    db = connection;
    db.onversionchange = unavailable;
    db.onclose = unavailable;
    if (!channel && typeof BroadcastChannel === 'function') {
      channel = new BroadcastChannel(name);
      channel.onmessage = refresh;
    }
    await read(true);
  }
  let tail = connect().catch(unavailable);
  function refresh() {
    if (!closed && db) tail = tail.then(read).catch(unavailable);
  }
  addEventListener('pageshow', refresh);
  addEventListener('focus', refresh);
  return {
    update({ ticket, proposal, choice, retryOpen }) {
      if (Number(retryOpen) > retry) {
        retry = Number(retryOpen);
        tail = tail.then(connect).catch(unavailable);
      }
      if (choice && choice !== chosen) {
        chosen = choice;
        refresh();
      }
      if (!proposal || Number(ticket) <= completed) return;
      const edit = JSON.parse(proposal);
      if (edit.ticket !== Number(ticket)) return;
      tail = tail.then(async () => {
        if (closed || !db || !snapshot || edit.ticket <= completed || edit.base !== text()) return;
        if (!edit.ok) {
          completed = edit.ticket;
          return notify('error:' + edit.error);
        }
        // A concurrent no-op can advance the revision without changing the
        // snapshot. In that case the resource inputs won't change, so retry here.
        do {
          snapshot = await transact(db, snapshot, edit);
        } while (!snapshot.saved && edit.base === text() && !closed);
        if (!snapshot.saved) return notify('read:' + text());
        completed = edit.ticket;
        notify('saved:' + text());
        if (!closed) channel?.postMessage(snapshot.revision);
      }).catch(() => {
        completed = edit.ticket;
        notify('error:Could not save your changes. Check available browser storage and try again.');
      });
    },
    destroy() {
      closed = true;
      removeEventListener('pageshow', refresh);
      removeEventListener('focus', refresh);
      channel?.close();
      db?.close();
    },
  };
}
