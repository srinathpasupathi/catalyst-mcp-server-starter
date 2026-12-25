'use strict';

// A message that is safe to show to the MCP client.
class NoteError extends Error {}

// Log only these fields. The Catalyst SDK rejects with a plain object for API errors, and
// when project headers are missing its error carries all request headers, tokens included.
function describeError(err) {
  const { statusCode, code, message } = err || {};
  return JSON.stringify({ statusCode, code, message: String(message ?? err).slice(0, 300) });
}

module.exports = { NoteError, describeError };
