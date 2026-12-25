'use strict';

const crypto = require('node:crypto');
const { NoteError } = require('./errors');

// note_title and note_tags are Var Char (255), note_body and search_text are Text (10,000).
const LIMITS = { title: 200, body: 8000, tag: 30, tags: 8, words: 5, searchText: 10000 };

const wordsIn = (text) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];

function searchWords(query) {
  const words = [...new Set(wordsIn(query))].filter((w) => w.length <= 50).slice(0, LIMITS.words);
  if (words.length === 0) throw new NoteError('Search needs at least one word or number.');
  return words;
}

// The token is only for add() below. Clients don't need to see it.
const withoutToken = ({ writeToken, ...note }) => note;

// getStore is called once, on first use, so listing tools never touches Catalyst.
function createNotes(getStore) {
  let store;
  const open = () => (store ??= getStore());

  return {
    async search(query, limit) {
      const words = searchWords(query);
      return (await (await open()).search(words, limit)).map(withoutToken);
    },

    async get(id) {
      const note = await (await open()).findById(id);
      if (!note) throw new NoteError(`No note with id ${id}.`);
      return withoutToken(note);
    },

    async recent(limit) {
      return (await (await open()).recent(limit)).map(withoutToken);
    },

    // The same title and body always give the same key, so a client that retries gets the
    // first note back. If two calls race, the unique column lets only one insert through.
    async add({ title, body, tags = [] }) {
      title = title.trim();
      body = body.trim();
      if (!title || !body) throw new NoteError('A note needs a title and a body.');
      tags = [...new Set(tags.map((t) => t.trim().toLowerCase()))];

      const key = crypto.createHash('sha256').update(JSON.stringify([title, body])).digest('hex');
      const db = await open();
      const existing = await db.findByKey(key);
      if (existing) return { created: false, note: withoutToken(existing) };

      const searchText = [title, tags.join(' '), body].join('\n').toLowerCase().slice(0, LIMITS.searchText);
      const writeToken = crypto.randomBytes(16).toString('hex');
      let insertError;
      try {
        await db.insert({ key, title, body, tags, searchText, writeToken });
      } catch (err) {
        insertError = err;
      }
      // Read it back in both cases. After an error it may still be there: someone else added
      // it first, or our insert worked and the reply got lost. The SDK resends a write when
      // the connection drops, so even a duplicate error can be about our own row.
      const note = await db.findByKey(key);
      if (note) return { created: note.writeToken === writeToken, note: withoutToken(note) };
      throw insertError || new Error('Inserted note was not found');
    },
  };
}

module.exports = { createNotes, searchWords, LIMITS };
