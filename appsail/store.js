'use strict';

// The only file that talks to Catalyst.
const { zcAuth } = require('@zcatalyst/auth');
const { Datastore } = require('@zcatalyst/datastore');

const TABLE = 'KnowledgeNotes';
const COLUMNS = 'ROWID, note_title, note_body, note_tags, write_token, CREATEDTIME';

// ZCQL has no bound parameters, and its docs don't say how to escape a quote. So nothing
// goes into a query unless it matches one of these patterns exactly.
const SAFE = {
  id: /^\d{1,19}$/,
  key: /^[0-9a-f]{64}$/,
  word: /^[\p{L}\p{N}]{1,50}$/u,
};

function safe(kind, value) {
  if (typeof value !== 'string' || !SAFE[kind].test(value)) throw new Error(`Unsafe ${kind} for ZCQL`);
  return value;
}

function safeLimit(value) {
  if (!Number.isInteger(value) || value < 1 || value > 50) throw new Error('Unsafe limit for ZCQL');
  return value;
}

const toNote = (row) => ({
  id: String(row.ROWID),
  title: row.note_title,
  body: row.note_body,
  tags: row.note_tags ? row.note_tags.split(',') : [],
  created: row.CREATEDTIME,
  writeToken: row.write_token,
});

async function createStore(req) {
  // Admin scope, because MCP clients send our own token and there is no signed-in Catalyst
  // user. The bearer check in app.js has already run by now.
  const app = await zcAuth.init(req, { scope: 'admin' });
  // Always pass the app to the service class, so calls run with the scope you chose.
  const datastore = new Datastore(app);

  async function select(rest) {
    const rows = await datastore.executeZCQLQuery(`SELECT ${COLUMNS} FROM ${TABLE} ${rest}`);
    return (rows || []).map((row) => toNote(row[TABLE]));
  }

  return {
    async findById(id) {
      return (await select(`WHERE ROWID = '${safe('id', id)}'`))[0] || null;
    },
    async findByKey(key) {
      return (await select(`WHERE note_key = '${safe('key', key)}'`))[0] || null;
    },
    // In ZCQL the LIKE wildcard is *, not %.
    search(words, limit) {
      const where = words.map((w) => `search_text LIKE '*${safe('word', w)}*'`).join(' AND ');
      return select(`WHERE ${where} ORDER BY CREATEDTIME DESC LIMIT ${safeLimit(limit)}`);
    },
    recent(limit) {
      return select(`ORDER BY CREATEDTIME DESC LIMIT ${safeLimit(limit)}`);
    },
    async insert({ key, title, body, tags, searchText, writeToken }) {
      await datastore.table(TABLE).insertRow({
        note_key: key,
        note_title: title,
        note_body: body,
        note_tags: tags.join(','),
        search_text: searchText,
        write_token: writeToken,
      });
    },
  };
}

module.exports = { createStore };
