'use strict';

const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const path = require('node:path');
const { startFakeCatalyst, catalystHeaders } = require('./fake-catalyst');

const appRequire = createRequire(path.join(__dirname, '../appsail/package.json'));
const { Client } = appRequire('@modelcontextprotocol/sdk/client/index.js');
const { StreamableHTTPClientTransport } = appRequire('@modelcontextprotocol/sdk/client/streamableHttp.js');
const { createApp } = require('../appsail/app');
const { createStore } = require('../appsail/store');

const WRITE = 'write-token-for-tests-0123456789abcdef';
const READ = 'read-token-for-tests-0123456789abcdef';

let fake;
let server;
let base;
let errors;
const realConsoleError = console.error;

function listen(env) {
  return new Promise((resolve) => {
    const s = createApp({ createStore, env }).listen(0, '127.0.0.1', () => resolve(s));
  });
}
const urlOf = (s) => `http://127.0.0.1:${s.address().port}`;
const stop = (s) => new Promise((resolve) => {
  s.close(resolve);
  s.closeAllConnections();
});

before(async () => {
  fake = await startFakeCatalyst({ KnowledgeNotes: ['note_key'] });
  server = await listen({ MCP_TOKEN: WRITE, MCP_READ_TOKEN: READ, ALLOWED_ORIGINS: 'https://ok.example' });
  base = urlOf(server);
});
after(async () => {
  console.error = realConsoleError;
  await stop(server);
  await fake.stop();
});
beforeEach(() => {
  fake.tables.KnowledgeNotes.rows.length = 0;
  fake.queries.length = 0;
  fake.requests.length = 0;
  fake.before = null;
  fake.dropReply = null;
  errors = [];
  console.error = (...args) => errors.push(args.join(' '));
});

async function connect(t, token = WRITE) {
  const client = new Client({ name: 'test', version: '1.0.0' });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`), {
    requestInit: { headers: { ...catalystHeaders, Authorization: `Bearer ${token}` } },
  }));
  t.after(() => client.close());
  return client;
}
async function call(client, name, args = {}) {
  const result = await client.callTool({ name, arguments: args });
  const { text } = result.content[0];
  return { isError: Boolean(result.isError), text, data: result.isError ? null : JSON.parse(text) };
}
const post = (body, headers = {}, url = base) => fetch(`${url}/mcp`, {
  method: 'POST',
  headers: {
    'content-type': 'application/json',
    accept: 'application/json, text/event-stream',
    ...catalystHeaders,
    ...headers,
  },
  body: typeof body === 'string' ? body : JSON.stringify(body),
});
const listTools = { jsonrpc: '2.0', id: 1, method: 'tools/list' };
const bearer = (token) => ({ authorization: `Bearer ${token}` });

test('an MCP client can add, search, list and get a note', async (t) => {
  const client = await connect(t);
  const added = await call(client, 'add_note', { title: 'VPN setup', body: 'Use the Blue profile.', tags: ['IT'] });
  assert.equal(added.data.created, true);
  const { id } = added.data.note;

  const found = await call(client, 'search_notes', { query: 'blue vpn' });
  assert.deepEqual(found.data.notes.map((n) => n.id), [id]);
  assert.equal(found.data.notes[0].preview, 'Use the Blue profile.');

  assert.equal((await call(client, 'list_recent_notes')).data.notes.length, 1);
  const { note } = (await call(client, 'get_note', { id })).data;
  assert.equal(note.body, 'Use the Blue profile.');
  assert.deepEqual(note.tags, ['it']);
  assert.deepEqual(Object.keys(note).sort(), ['body', 'created', 'id', 'tags', 'title']);
});

test('search needs every word, puts the newest first and respects the limit', async (t) => {
  const client = await connect(t);
  for (const title of ['alpha one', 'alpha two', 'beta one']) await call(client, 'add_note', { title, body: 'text' });
  const titles = async (args) => (await call(client, 'search_notes', args)).data.notes.map((n) => n.title);
  assert.deepEqual(await titles({ query: 'alpha' }), ['alpha two', 'alpha one']);
  assert.deepEqual(await titles({ query: 'alpha one' }), ['alpha one']);
  assert.deepEqual(await titles({ query: 'alpha', limit: 1 }), ['alpha two']);
  assert.deepEqual(await titles({ query: 'missing' }), []);
});

test('long notes come back shortened in lists and whole from get_note', async (t) => {
  const client = await connect(t);
  const body = 'x'.repeat(8000);
  const { id } = (await call(client, 'add_note', { title: 'Long', body })).data.note;
  assert.equal((await call(client, 'list_recent_notes')).data.notes[0].preview.length, 303);
  assert.equal((await call(client, 'get_note', { id })).data.note.body, body);
});

test('quotes and ZCQL in a search never reach the query', async (t) => {
  const client = await connect(t);
  await call(client, 'add_note', { title: 'secret', body: 'text' });
  fake.queries.length = 0;
  const result = await call(client, 'search_notes', { query: "x' OR ROWID > '0 * ? %" });
  assert.deepEqual(result.data.notes, []);
  assert.match(fake.queries[0],
    /WHERE search_text LIKE '\*x\*' AND search_text LIKE '\*or\*' AND search_text LIKE '\*rowid\*' AND search_text LIKE '\*0\*' ORDER/);
});

test('a search with no words, a bad id and a missing note give clear errors', async (t) => {
  const client = await connect(t);
  assert.match((await call(client, 'search_notes', { query: "'*'" })).text, /at least one word/);
  const bad = await call(client, 'get_note', { id: "1' OR '1'='1" });
  assert.equal(bad.isError, true);
  assert.equal(fake.queries.length, 0);
  assert.match((await call(client, 'get_note', { id: '99' })).text, /No note with id 99/);
});

test('the store refuses unsafe values even if a caller skips validation', async () => {
  const store = await createStore({ headers: catalystHeaders });
  await assert.rejects(store.findById("1' OR '1'='1"), /Unsafe id/);
  await assert.rejects(store.findByKey('abc'), /Unsafe key/);
  assert.throws(() => store.search(["a'b"], 5), /Unsafe word/);
  assert.throws(() => store.recent('5; DROP'), /Unsafe limit/);
  assert.equal(fake.queries.length, 0);
});

test('adding the same note twice keeps one row', async (t) => {
  const client = await connect(t);
  const first = await call(client, 'add_note', { title: 'Same', body: 'text' });
  const second = await call(client, 'add_note', { title: ' Same ', body: 'text' });
  assert.equal(second.data.created, false);
  assert.equal(second.data.note.id, first.data.note.id);
  assert.equal(fake.tables.KnowledgeNotes.rows.length, 1);
});

test('a later copy is still found if someone forgot to make note_key unique', async (t) => {
  const client = await connect(t);
  const table = fake.tables.KnowledgeNotes;
  t.after(() => { table.unique = ['note_key']; });
  table.unique = [];
  await call(client, 'add_note', { title: 'Same', body: 'text' });
  assert.equal((await call(client, 'add_note', { title: 'Same', body: 'text' })).data.created, false);
  assert.equal(table.rows.length, 1);
});

test('two adds at the same moment keep one row', { timeout: 5000 }, async (t) => {
  const client = await connect(t);
  // Hold both inserts until both calls have looked and found nothing.
  let waiting = [];
  fake.before = async ({ method, url }) => {
    if (method !== 'POST' || !url.endsWith('/row')) return false;
    await new Promise((resolve) => {
      waiting.push(resolve);
      if (waiting.length === 2) waiting.forEach((go) => go());
    });
    return false;
  };
  const args = { title: 'Race', body: 'text' };
  const results = await Promise.all([call(client, 'add_note', args), call(client, 'add_note', args)]);
  assert.equal(waiting.length, 2);
  assert.deepEqual(results.map((r) => r.data.created).sort(), [false, true]);
  assert.equal(results[0].data.note.id, results[1].data.note.id);
  assert.equal(fake.tables.KnowledgeNotes.rows.length, 1);
});

test('a lost reply to our own insert still counts as created', async (t) => {
  const client = await connect(t);
  let dropped = false;
  fake.dropReply = ({ method, url }) => !dropped && method === 'POST' && url.endsWith('/row') && (dropped = true);
  const result = await call(client, 'add_note', { title: 'Dropped', body: 'text' });
  assert.ok(dropped);
  assert.equal(result.data.created, true);
  assert.equal(fake.tables.KnowledgeNotes.rows.length, 1);
});

test('notes over the limits and odd tags are refused before the store', async (t) => {
  const client = await connect(t);
  for (const args of [
    { title: 'x'.repeat(201), body: 'text' },
    { title: 'x', body: 'y'.repeat(8001) },
    { title: 'x', body: 'y', tags: ['a,b'] },
    { title: '   ', body: 'y' },
  ]) {
    assert.equal((await call(client, 'add_note', args)).isError, true);
  }
  assert.equal(fake.requests.length, 0);
});

test('a store failure is an error for the client, with details only in the log', async (t) => {
  const client = await connect(t);
  fake.before = ({ reply }) => {
    reply(403, { error_code: 'NO_ACCESS', message: 'internal detail' });
    return true;
  };
  for (const [name, args] of [['list_recent_notes', {}], ['add_note', { title: 'a', body: 'b' }]]) {
    const result = await call(client, name, args);
    assert.equal(result.isError, true);
    assert.equal(result.text, 'The knowledge base is not available right now.');
  }
  assert.match(errors[0], /list_recent_notes failed: .*403.*NO_ACCESS/);
});

test('a failed insert is not reported as saved', async (t) => {
  const client = await connect(t);
  fake.before = ({ method, url, reply }) => {
    if (method !== 'POST' || !url.endsWith('/row')) return false;
    reply(500, { error_code: 'INTERNAL', message: 'nope' });
    return true;
  };
  assert.equal((await call(client, 'add_note', { title: 'a', body: 'b' })).isError, true);
});

test('without the Catalyst headers the call fails and no token gets logged', async () => {
  const res = await fetch(`${base}/mcp`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...bearer(WRITE) },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'list_recent_notes', arguments: {} } }),
  });
  assert.equal((await res.json()).result.isError, true);
  assert.match(errors[0], /Invalid project details/);
  assert.doesNotMatch(errors.join(), new RegExp(WRITE));
});

test('requests without a valid token are refused', async () => {
  for (const headers of [{}, bearer('wrong'), { authorization: `Basic ${WRITE}` }, { authorization: WRITE }]) {
    const res = await post(listTools, headers);
    assert.equal(res.status, 401);
    assert.equal(res.headers.get('www-authenticate'), 'Bearer');
  }
  assert.equal((await post(listTools, bearer(WRITE))).status, 200);
});

test('the read-only token cannot see or call add_note', async (t) => {
  const names = async (client) => (await client.listTools()).tools.map((tool) => tool.name).sort();
  assert.deepEqual(await names(await connect(t)), ['add_note', 'get_note', 'list_recent_notes', 'search_notes']);
  const reader = await connect(t, READ);
  assert.deepEqual(await names(reader), ['get_note', 'list_recent_notes', 'search_notes']);
  const result = await reader.callTool({ name: 'add_note', arguments: { title: 'a', body: 'b' } })
    .catch((err) => ({ isError: true, err }));
  assert.equal(result.isError, true);
  assert.equal(fake.requests.length, 0);
});

test('with no token, or a short one, nobody gets in', async () => {
  for (const env of [{}, { MCP_TOKEN: 'replace-me' }]) {
    const s = await listen(env);
    try {
      assert.equal((await post(listTools, bearer(env.MCP_TOKEN || ''), urlOf(s))).status, 503);
    } finally {
      await stop(s);
    }
  }
});

test('a browser origin must be on the list', async () => {
  assert.equal((await post(listTools, { ...bearer(WRITE), origin: 'https://evil.example' })).status, 403);
  assert.equal((await post(listTools, { ...bearer(WRITE), origin: 'https://ok.example' })).status, 200);
});

test('bad JSON, a huge body and other methods get plain errors', async () => {
  assert.equal((await post('{', bearer(WRITE))).status, 400);
  assert.equal((await post({ pad: 'x'.repeat(110 * 1024) }, bearer(WRITE))).status, 413);
  for (const method of ['GET', 'DELETE']) {
    assert.equal((await fetch(`${base}/mcp`, { method, headers: bearer(WRITE) })).status, 405);
  }
  assert.deepEqual(await (await fetch(`${base}/health`)).json(), { ok: true });
});

test('the SDK is called with admin scope and the right table', async (t) => {
  const client = await connect(t);
  await call(client, 'add_note', { title: 'a', body: 'b' });
  const insert = fake.requests.find((r) => r.url === '/baas/v1/project/1/table/KnowledgeNotes/row');
  assert.equal(insert.headers['x-catalyst-user'], 'admin');
  assert.deepEqual(Object.keys(insert.body[0]).sort(), ['note_body', 'note_key', 'note_tags', 'note_title', 'search_text', 'write_token']);
});
