import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSyncEngine } from '../src/utils/syncEngine.js';

// In-memory stand-in for the Supabase boards table. Set `down` to simulate an outage.
function createServer() {
  let clock = 0;
  const rows = new Map();
  const stamp = () => new Date(Date.UTC(2026, 0, 1) + ++clock).toISOString();
  const check = () => { if (server.down) throw new Error('526'); };
  const server = {
    down: false,
    beforeReply: null,
    rows,
    put(board) { rows.set(board.id, { board_id: board.id, data: board, updated_at: stamp() }); return rows.get(board.id); },
    api: {
      async fetchRows() { check(); return [...rows.values()]; },
      async insert(_user, board) {
        check();
        if (rows.has(board.id)) return null;
        const version = server.put(board).updated_at;
        await server.beforeReply?.();
        return version;
      },
      async update(_user, board, version) {
        check();
        if (rows.get(board.id)?.updated_at !== version) return null;
        const next = server.put(board).updated_at;
        await server.beforeReply?.();
        return next;
      },
      async remove(_user, id, version) {
        check();
        if (rows.get(id)?.updated_at !== version) return false;
        return rows.delete(id);
      },
    },
  };
  return server;
}

// A device's localStorage. Creating a second engine on it simulates an app restart.
function createDevice(boards) {
  const disk = { boards, meta: null, backups: {} };
  return {
    disk,
    loadBoards: () => structuredClone(disk.boards),
    saveBoards: b => { disk.boards = structuredClone(b); },
    loadMeta: () => structuredClone(disk.meta),
    saveMeta: m => { disk.meta = structuredClone(m); },
    saveBackup: (owner, b) => { disk.backups[owner] = structuredClone(b); },
  };
}

const open = (t, server, device, user = 'u1') => {
  const engine = createSyncEngine({ api: server.api, store: device, pushDelay: 1e6, retryDelay: 1e6 });
  t.after(() => engine.stop());
  if (user) engine.start(user);
  return engine;
};
const board = (id, name = id) => ({ id, name });
const rename = (engine, id, name) => engine.setBoards(bs => bs.map(b => b.id === id ? { ...b, name } : b));
const names = engine => engine.getBoards().map(b => b.name).sort();
const cloudNames = server => [...server.rows.values()].map(r => r.data.name).sort();

async function syncedDevice(t, server, boards) {
  boards.forEach(b => server.put(b));
  const device = createDevice([]);
  const engine = open(t, server, device);
  await engine.sync();
  return { device, engine };
}

test('edits made during an outage survive a restart and reach the cloud', async t => {
  const server = createServer();
  const { device, engine } = await syncedDevice(t, server, [board('a', 'old')]);
  server.down = true;
  rename(engine, 'a', 'new');
  await engine.sync();
  engine.stop();
  server.down = false;
  const restarted = open(t, server, device);
  await restarted.sync();
  assert.deepEqual(names(restarted), ['new']);
  assert.deepEqual(cloudNames(server), ['new']);
});

test('a failed save is reported as an error with unsaved boards, and clears on recovery', async t => {
  const server = createServer();
  const { engine } = await syncedDevice(t, server, [board('a')]);
  server.down = true;
  rename(engine, 'a', 'new');
  await engine.sync();
  assert.equal(engine.getStatus().error, '526');
  assert.equal(engine.getStatus().pending, 1);
  server.down = false;
  await engine.sync();
  assert.deepEqual(engine.getStatus(), { syncing: false, error: null, pending: 0 });
});

test('a failed save is retried without any user action', async t => {
  const server = createServer();
  server.put(board('a'));
  const engine = createSyncEngine({ api: server.api, store: createDevice([]), pushDelay: 1, retryDelay: 5 });
  t.after(() => engine.stop());
  engine.start('u1');
  await engine.sync();
  server.down = true;
  rename(engine, 'a', 'new');
  await engine.sync();
  server.down = false;
  await new Promise(r => setTimeout(r, 60));
  assert.deepEqual(cloudNames(server), ['new']);
});

test('a newer cloud version replaces an unedited local board', async t => {
  const server = createServer();
  const { engine } = await syncedDevice(t, server, [board('a', 'old')]);
  server.put(board('a', 'from phone'));
  engine.requestPull();
  await engine.sync();
  assert.deepEqual(names(engine), ['from phone']);
});

test('a board edited on two devices keeps both versions', async t => {
  const server = createServer();
  const { engine } = await syncedDevice(t, server, [board('a', 'old')]);
  server.put(board('a', 'from phone'));
  rename(engine, 'a', 'from laptop');
  await engine.sync();
  assert.deepEqual(names(engine), ['from laptop (lokal kopia)', 'from phone']);
  assert.deepEqual(cloudNames(server), ['from laptop (lokal kopia)', 'from phone']);
  assert.equal(engine.getBoards().find(b => b.id === 'a').name, 'from phone');
});

test('editing one board does not overwrite other boards in the cloud', async t => {
  const server = createServer();
  const { engine } = await syncedDevice(t, server, [board('a'), board('b')]);
  server.put(board('b', 'b from phone'));
  rename(engine, 'a', 'a2');
  await engine.sync();
  assert.deepEqual(cloudNames(server), ['a2', 'b from phone']);
});

test('an edit made while a save is in flight is saved too', async t => {
  const server = createServer();
  const { engine } = await syncedDevice(t, server, [board('a')]);
  rename(engine, 'a', 'first');
  server.beforeReply = () => { server.beforeReply = null; rename(engine, 'a', 'second'); };
  await engine.sync();
  await engine.sync();
  assert.deepEqual(cloudNames(server), ['second']);
  assert.deepEqual(names(engine), ['second']);
});

test('a board deleted offline is deleted from the cloud after restart', async t => {
  const server = createServer();
  const { device, engine } = await syncedDevice(t, server, [board('a'), board('b')]);
  server.down = true;
  engine.setBoards(bs => bs.filter(b => b.id !== 'a'));
  engine.stop();
  server.down = false;
  const restarted = open(t, server, device);
  await restarted.sync();
  assert.deepEqual(names(restarted), ['b']);
  assert.deepEqual(cloudNames(server), ['b']);
});

test('a board edited elsewhere after a local delete is restored', async t => {
  const server = createServer();
  const { engine } = await syncedDevice(t, server, [board('a'), board('b')]);
  server.put(board('a', 'a from phone'));
  engine.setBoards(bs => bs.filter(b => b.id !== 'a'));
  await engine.sync();
  assert.deepEqual(names(engine), ['a from phone', 'b']);
});

test('a board deleted while its first save is in flight does not come back', async t => {
  const server = createServer();
  const { engine } = await syncedDevice(t, server, [board('a')]);
  engine.setBoards(bs => [...bs, board('n')]);
  server.beforeReply = () => { server.beforeReply = null; engine.setBoards(bs => bs.filter(b => b.id !== 'n')); };
  await engine.sync();
  await engine.sync();
  assert.deepEqual(cloudNames(server), ['a']);
});

test('a board deleted elsewhere disappears, unless it has local edits', async t => {
  const server = createServer();
  const { engine } = await syncedDevice(t, server, [board('a'), board('b'), board('c')]);
  server.rows.delete('a');
  server.rows.delete('b');
  rename(engine, 'b', 'b edited');
  await engine.sync();
  assert.deepEqual(names(engine), ['b edited', 'c']);
  assert.deepEqual(cloudNames(server), ['b edited', 'c']);
});

test('first login with an empty cloud uploads the local boards', async t => {
  const server = createServer();
  const engine = open(t, server, createDevice([board('a')]));
  await engine.sync();
  assert.deepEqual(cloudNames(server), ['a']);
});

test('upgrading without sync history backs up differing local boards before the cloud wins', async t => {
  const server = createServer();
  server.put(board('a', 'cloud'));
  const device = createDevice([board('a', 'local')]);
  const engine = open(t, server, device);
  await engine.sync();
  assert.deepEqual(names(engine), ['cloud']);
  assert.deepEqual(device.disk.backups, { unknown: [board('a', 'local')] });
});

test('unsaved edits are not uploaded to another account', async t => {
  const server = createServer();
  const { device, engine } = await syncedDevice(t, server, [board('a')]);
  server.down = true;
  rename(engine, 'a', 'private');
  engine.stop();
  const other = createServer();
  other.put(board('z'));
  const engine2 = open(t, other, device, 'u2');
  await engine2.sync();
  assert.deepEqual(cloudNames(other), ['z']);
  assert.deepEqual(device.disk.backups, { u1: [board('a', 'private')] });
});

test('edits made while signed out are kept when the same user signs in again', async t => {
  const server = createServer();
  const { engine } = await syncedDevice(t, server, [board('a')]);
  engine.stop();
  rename(engine, 'a', 'signed out edit');
  engine.start('u1');
  await engine.sync();
  assert.deepEqual(cloudNames(server), ['signed out edit']);
});

test('realtime: applies foreign changes but ignores echoes of our own older saves', async t => {
  const server = createServer();
  const { engine } = await syncedDevice(t, server, [board('a')]);
  rename(engine, 'a', 'one');
  await engine.sync();
  const echo = { ...server.rows.get('a') };
  rename(engine, 'a', 'two');
  await engine.sync();
  engine.applyRemote(echo);
  assert.deepEqual(names(engine), ['two']);
  engine.applyRemote(server.put(board('a', 'from phone')));
  assert.deepEqual(names(engine), ['from phone']);
  assert.equal(engine.getStatus().pending, 0);
});

test('realtime: a foreign change arriving during a save is not lost', async t => {
  const server = createServer();
  const { engine } = await syncedDevice(t, server, [board('a')]);
  rename(engine, 'a', 'mine');
  server.beforeReply = () => {
    server.beforeReply = null;
    engine.applyRemote(server.rows.get('a'));
    engine.applyRemote(server.put(board('a', 'from phone')));
  };
  await engine.sync();
  assert.deepEqual(names(engine), ['from phone']);
});

test('a full local disk is reported instead of throwing', async t => {
  const server = createServer();
  const { device, engine } = await syncedDevice(t, server, [board('a')]);
  device.saveBoards = () => { throw new Error('QuotaExceededError'); };
  rename(engine, 'a', 'new');
  assert.equal(engine.getStatus().error, 'QuotaExceededError');
});
