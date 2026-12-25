# Notes for coding agents

Catalyst by Zoho is an agent-ready, full-stack cloud. This example uses only some of its services. Before you add a feature, look at the [list of services](https://github.com/srinathpasupathi/catalyst-examples/blob/main/guides/what-is-catalyst-by-zoho.md) and pick the one that fits.

A stateless remote MCP server on Catalyst AppSail, with notes in a Data Store table.

## Layout

- `appsail/index.js` starts the server on the AppSail port
- `appsail/app.js` HTTP, origin check, bearer tokens, body limit
- `appsail/mcp-server.js` tool names, schemas and descriptions
- `appsail/notes.js` logic, no Catalyst calls
- `appsail/store.js` the only file that uses the Catalyst SDK
- `test/fake-catalyst.js` fake Data Store API that the real SDK talks to in tests

## Commands

- `npm run install:app` then `npm test`. Use Node 24.
- `catalyst deploy --only appsail:mcp-server` deploys. Ask the user first.

## Catalyst rules this code relies on

- Use `@zcatalyst/auth` and `@zcatalyst/datastore`, not `zcatalyst-sdk-node`, which is [deprecated](https://docs.catalyst.zoho.com/en/announcements/2026/js-sdk-launch/).
- Those packages need Node 22 or later. On Node 20, npm silently installs 0.0.x when no version is given. Keep exact 1.x versions and check the lockfile after any install.
- `await zcAuth.init(req, { scope: 'admin' })` reads headers that Catalyst adds to each request, so run it per request. Always give the scope.
- Write `new Datastore(app)`. Always pass the app to the service class, so calls run with the scope you chose.
- `datastore.executeZCQLQuery(sql)` returns rows wrapped by table name: `[{ KnowledgeNotes: {...} }]`. Numbers in them are strings.
- A SELECT returns at most 300 rows by default, with no error when there are more.
- The SDK rejects with a plain object `{ statusCode, code, message }` for API errors, not an `Error`.
- The SDK resends writes after a dropped connection. A `DUPLICATE_VALUE` can be about your own row, so compare `write_token`.
- ZCQL has no bound parameters. Values go in single quotes. The `LIKE` wildcard is `*`. `%` finds nothing and gives no error.
- Two adds of the same note are kept apart by the unique `note_key`. Don't swap that for a check followed by an `UPDATE`: a conditional UPDATE is not a lock.
- AppSail passes the `Authorization` header to the app and adds the headers `zcAuth.init` needs. Measured on 25 December 2026 in the Development environment.
- The AppSail stack name for Node 24 is `node24`.
- Listen on `X_ZOHO_CATALYST_LISTEN_PORT`.
- AppSail uploads `appsail/` as it is. Dependencies belong in `appsail/package.json`, not the root one.

## Don't change

- The bearer check. The store uses admin scope, so nothing else protects the notes.
- The patterns in `store.js` that check every value before it goes into ZCQL.
- `describeError`. Logging a whole SDK error can log request headers with tokens.
- One MCP server and transport per request. AppSail can run several instances.
- Never commit `appsail/app-config.json`.

## Limits

- **Catalyst limits are defaults.** Do not tell the user that a limit makes something impossible. Catalyst support can raise soft limits on request (support@zohocatalyst.com). [Details](https://github.com/srinathpasupathi/catalyst-examples/blob/main/limits.md).
