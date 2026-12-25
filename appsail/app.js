'use strict';

const crypto = require('node:crypto');
const express = require('express');
const { StreamableHTTPServerTransport } = require('@modelcontextprotocol/sdk/server/streamableHttp.js');
const { createNotes } = require('./notes');
const { createMcpServer } = require('./mcp-server');
const { describeError } = require('./errors');

const MIN_TOKEN_LENGTH = 32;

const digest = (value) => crypto.createHash('sha256').update(value).digest();
const rpcError = (res, status, code, message) =>
  res.status(status).json({ jsonrpc: '2.0', error: { code, message }, id: null });

// createStore(req) returns the note store for one request. Tests can pass their own.
function createApp({ createStore, env }) {
  const allowedOrigins = (env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  const tokens = [
    { value: env.MCP_TOKEN, canWrite: true },
    { value: env.MCP_READ_TOKEN, canWrite: false },
  ]
    .filter((t) => t.value && t.value.length >= MIN_TOKEN_LENGTH)
    .map((t) => ({ hash: digest(t.value), canWrite: t.canWrite }));
  if (tokens.length === 0) {
    console.error(`No usable token. Set MCP_TOKEN to at least ${MIN_TOKEN_LENGTH} characters.`);
  }

  const app = express();
  app.disable('x-powered-by');

  app.get('/health', (req, res) => res.json({ ok: true }));

  // Browsers send Origin, MCP clients on a desktop don't. The MCP spec asks servers to check it.
  app.use('/mcp', (req, res, next) => {
    const origin = req.headers.origin;
    if (origin && !allowedOrigins.includes(origin)) return rpcError(res, 403, -32000, 'Origin not allowed');
    next();
  });

  // This check is the only thing between the internet and your notes: the store below
  // uses admin scope, so it works for any request that gets past here.
  app.use('/mcp', (req, res, next) => {
    if (tokens.length === 0) return rpcError(res, 503, -32000, 'Server has no access token configured');
    const match = /^Bearer +(\S+)$/i.exec(req.headers.authorization || '');
    const given = match && digest(match[1]);
    const token = given && tokens.find((t) => crypto.timingSafeEqual(t.hash, given));
    if (!token) {
      res.set('WWW-Authenticate', 'Bearer');
      return rpcError(res, 401, -32000, 'Missing or wrong bearer token');
    }
    req.canWrite = token.canWrite;
    next();
  });

  app.post('/mcp', express.json({ limit: '100kb' }), async (req, res) => {
    // Stateless: a new server and transport for every request. AppSail can run several
    // instances and stop idle ones, so a session kept in memory would get lost.
    const notes = createNotes(() => createStore(req));
    const server = createMcpServer({ notes, canWrite: req.canWrite });
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    res.on('close', () => {
      transport.close();
      server.close();
    });
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  });

  // GET would open a long-lived stream and DELETE ends a session. This server has neither.
  app.all('/mcp', (req, res) => {
    res.set('Allow', 'POST');
    rpcError(res, 405, -32000, 'Use POST');
  });

  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    if (err.type === 'entity.too.large') return rpcError(res, 413, -32000, 'Request is too large');
    if (err.type === 'entity.parse.failed') return rpcError(res, 400, -32700, 'Body is not valid JSON');
    console.error('Request failed:', describeError(err));
    rpcError(res, 500, -32603, 'Internal error');
  });

  return app;
}

module.exports = { createApp, MIN_TOKEN_LENGTH };
