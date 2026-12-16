import { uid } from './helpers.js';

// Keeps local boards and the cloud in step without losing unsaved edits.
//
// `meta` is stored next to the boards and survives restarts:
//   versions  board id → `updated_at` of the cloud row the local copy is based on
//   dirty     ids of boards with edits the cloud has not confirmed
//   deleted   ids of boards deleted locally but not yet in the cloud
//   legacy    true until the first merge, when we don't know how local data relates to the cloud
const newMeta = userId => ({ userId, versions: {}, dirty: [], deleted: [], legacy: true });

const without = (list, id) => list.filter(x => x !== id);
const withId = (list, id) => (list.includes(id) ? list : [...list, id]);
const sameVersion = (a, b) => !!a && !!b && Date.parse(a) === Date.parse(b);

// Postgres jsonb does not preserve key order, so compare without it.
const canonical = v => Array.isArray(v) ? v.map(canonical)
  : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, canonical(v[k])]))
  : v;
const sameContent = (a, b) => JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));

// The same board was edited both here and elsewhere. Returns the boards to keep.
// The cloud version keeps the id; anything else returned is uploaded as a new board.
function resolveConflict(local, cloud) {
  return [cloud, { ...local, id: uid(), name: `${local.name} (lokal kopia)` }];
}

function recordChange(meta, prev, next) {
  let { dirty, deleted } = meta;
  for (const b of next) {
    if (prev.find(p => p.id === b.id) !== b) dirty = withId(dirty, b.id);
    deleted = without(deleted, b.id);
  }
  for (const b of prev) {
    if (next.some(n => n.id === b.id)) continue;
    dirty = without(dirty, b.id);
    if (meta.versions[b.id]) deleted = withId(deleted, b.id);
  }
  return { ...meta, dirty, deleted };
}

function mergeCloud(local, rows, meta) {
  // An empty cloud means first login: upload everything.
  if (rows.length === 0) {
    return { boards: local, meta: { ...newMeta(meta.userId), dirty: local.map(b => b.id), legacy: false } };
  }

  const rowById = new Map(rows.map(r => [r.board_id, r]));
  const versions = {};
  const deleted = [];
  let dirty = [];
  const boards = [];

  for (const board of local) {
    const row = rowById.get(board.id);
    const isDirty = meta.dirty.includes(board.id);
    if (!row) {
      // Deleted elsewhere, unless there are edits here that would be lost.
      if (isDirty) { boards.push(board); dirty.push(board.id); }
      continue;
    }
    versions[board.id] = row.updated_at;
    if (!isDirty) {
      boards.push(sameVersion(meta.versions[board.id], row.updated_at) ? board : row.data);
    } else if (sameVersion(meta.versions[board.id], row.updated_at)) {
      boards.push(board);
      dirty.push(board.id);
    } else if (sameContent(board, row.data)) {
      boards.push(row.data);
    } else {
      const kept = resolveConflict(board, row.data);
      boards.push(...kept);
      dirty = dirty.concat(kept.filter(b => b !== row.data).map(b => b.id));
    }
  }

  for (const row of rows) {
    if (local.some(b => b.id === row.board_id)) continue;
    versions[row.board_id] = row.updated_at;
    // Our delete stands only if nobody has edited the board since.
    if (meta.deleted.includes(row.board_id) && sameVersion(meta.versions[row.board_id], row.updated_at)) {
      deleted.push(row.board_id);
    } else {
      boards.push(row.data);
    }
  }

  return { boards, meta: { userId: meta.userId, versions, dirty, deleted, legacy: false } };
}

export function createSyncEngine({ api, store, pushDelay = 500, retryDelay = 5000 }) {
  const listeners = new Set();
  let boards = store.loadBoards();
  let meta = store.loadMeta();
  let userId = null;
  let generation = 0; // bumped on start/stop so replies to an old session are ignored
  let needPull = false;
  let running = null;
  let timer = null;
  let failures = 0;
  let syncError = null;
  let diskError = null;
  let remoteQueue = [];
  let ownVersions = new Set(); // versions we wrote, to recognise their realtime echoes

  const getStatus = () => ({
    syncing: !!running,
    error: diskError || syncError,
    pending: meta ? meta.dirty.length + meta.deleted.length : 0,
  });
  const notify = () => listeners.forEach(fn => fn(boards, getStatus()));

  // Meta goes first: if we crash in between, a board is at worst uploaded unchanged.
  const commit = (nextBoards, nextMeta) => {
    boards = nextBoards;
    meta = nextMeta;
    try {
      if (meta) store.saveMeta(meta);
      store.saveBoards(boards);
      diskError = null;
    } catch (err) {
      console.error('Could not save boards locally:', err);
      diskError = err.message;
    }
    notify();
  };

  const backup = owner => {
    try { store.saveBackup(owner || 'unknown', boards); }
    catch (err) { console.error('Could not back up local boards:', err); }
  };

  const schedule = delay => {
    clearTimeout(timer);
    if (userId) timer = setTimeout(sync, delay);
  };

  const assertCurrent = gen => { if (gen !== generation) throw new Error('stale session'); };

  async function pull(gen) {
    needPull = false;
    let rows;
    try { rows = await api.fetchRows(userId); } catch (err) { needPull = true; throw err; }
    assertCurrent(gen);
    if (meta.legacy && rows.length > 0) {
      const differs = boards.some(b => !sameContent(b, rows.find(r => r.board_id === b.id)?.data));
      if (differs) backup(meta.previousUserId);
    }
    const merged = mergeCloud(boards, rows, meta);
    commit(merged.boards, merged.meta);
  }

  // Returns false if the cloud had changed underneath us and a pull is needed.
  async function push(gen) {
    for (const id of [...meta.dirty]) {
      const sent = boards.find(b => b.id === id);
      if (!sent) continue;
      const base = meta.versions[id];
      const version = base ? await api.update(userId, sent, base) : await api.insert(userId, sent);
      assertCurrent(gen);
      if (!version) return false;
      ownVersions.add(`${id}@${Date.parse(version)}`);
      // The board may have been edited or deleted while the request was in flight.
      const current = boards.find(b => b.id === id);
      commit(boards, {
        ...meta,
        versions: { ...meta.versions, [id]: version },
        dirty: current === sent ? without(meta.dirty, id) : meta.dirty,
        deleted: current ? meta.deleted : withId(meta.deleted, id),
      });
    }
    for (const id of [...meta.deleted]) {
      const removed = await api.remove(userId, id, meta.versions[id]);
      assertCurrent(gen);
      if (!removed) return false;
      const versions = { ...meta.versions };
      delete versions[id];
      commit(boards, { ...meta, versions, deleted: without(meta.deleted, id) });
    }
    return true;
  }

  async function run() {
    const gen = generation;
    try {
      for (let attempt = 0; attempt < 4; attempt++) {
        if (needPull) await pull(gen);
        if (!(await push(gen))) needPull = true;
        if (remoteQueue.some(isNews)) needPull = true;
        remoteQueue = [];
        if (!needPull) break;
      }
      syncError = null;
      failures = 0;
    } catch (err) {
      if (gen !== generation) return;
      console.error('Sync error:', err);
      syncError = err.message || 'Okänt fel';
      failures++;
    }
  }

  function sync() {
    if (!userId) return Promise.resolve();
    if (running) return running;
    clearTimeout(timer);
    const gen = generation;
    const current = run().finally(() => {
      if (running === current) running = null;
      if (gen !== generation) return;
      if (syncError) schedule(Math.min(retryDelay * 2 ** (failures - 1), 60000));
      else if (needPull || getStatus().pending) schedule(pushDelay);
      notify();
    });
    running = current;
    notify();
    return current;
  }

  const isNews = row => !sameVersion(meta.versions[row.board_id], row.updated_at)
    && !ownVersions.has(`${row.board_id}@${Date.parse(row.updated_at)}`);

  return {
    getBoards: () => boards,
    getStatus,
    sync,
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    requestPull() { needPull = true; schedule(0); },

    start(nextUserId) {
      generation++;
      running = null;
      userId = nextUserId;
      if (meta?.userId !== userId) {
        meta = { ...newMeta(userId), previousUserId: meta?.userId };
      }
      needPull = true;
      schedule(0);
    },

    stop() {
      generation++;
      clearTimeout(timer);
      userId = null;
      running = null;
      remoteQueue = [];
      ownVersions = new Set();
      syncError = null;
      failures = 0;
    },

    setBoards(updater) {
      const next = typeof updater === 'function' ? updater(boards) : updater;
      commit(next, meta && recordChange(meta, boards, next));
      // While retrying after an error, keep the backoff instead of hammering the server.
      if (!running && !syncError) schedule(pushDelay);
    },

    // A row from the realtime channel.
    applyRemote(row) {
      if (!userId || !row?.data || !row.board_id) return;
      if (running) { remoteQueue.push(row); return; }
      if (!isNews(row)) return;
      const exists = boards.some(b => b.id === row.board_id);
      if (meta.legacy || meta.dirty.includes(row.board_id) || meta.deleted.includes(row.board_id)) {
        needPull = true;
        schedule(0);
        return;
      }
      commit(
        exists ? boards.map(b => b.id === row.board_id ? row.data : b) : [...boards, row.data],
        { ...meta, versions: { ...meta.versions, [row.board_id]: row.updated_at } },
      );
    },
  };
}
