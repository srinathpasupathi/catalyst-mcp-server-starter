# Test results

What happened when this server ran on a live Catalyst project.
I work on Catalyst at Zoho. The tests were run with Claude Code.

## Setup

| | |
|---|---|
| Test date | 25 December 2026, about 08:50 to 09:10 IST |
| Catalyst environment | Development |
| Data centre | India |
| AppSail | Stack `node24` (ran Node.js 24.22.3), 512 MB |
| CLI | `zcatalyst-cli` 1.27.2 |
| Client | `@modelcontextprotocol/sdk` 1.32.3, Streamable HTTP over HTTPS |
| Data | Made-up notes |

This was one short session, so treat it as what happened, not a guarantee.

## Deploy

```bash
npm run install:app
npm test
catalyst deploy --only appsail:mcp-server
```

```
ℹ tests 22
ℹ pass 22
ℹ fail 0

✔ DEPLOYMENT SUCCESSFUL: mcp-server
```

## Access

| Request to `/mcp` | Result |
|---|---|
| No token, wrong token, or `Basic` instead of `Bearer` | 401 with `WWW-Authenticate: Bearer` |
| Right token | 200 |
| MCP client with no token or a wrong one | Refused while connecting, with a 401 |
| Read-only token | Sees three tools. Calling `add_note` fails with "Tool add_note not found" |
| `Origin` not on the list | 403 |
| `Origin` on the list | 200 |
| GET | 405 |
| Body that isn't JSON | 400 |
| 110 KB body | 413 |
| Server deployed with a token that's too short | 503 for everyone |

AppSail passed the `Authorization` header to the app, and added the headers that `zcAuth.init` reads.

## Tools

The curl commands from the README, with a real URL and token:

```bash
curl -s -o /dev/null -w '%{http_code}\n' -X POST $MCP_URL
```

```
401
```

`add_note` with the title "VPN setup" and the body "Use the Blue profile.", with the ID replaced:

```json
{"result":{"content":[{"type":"text","text":"{\"created\":true,\"note\":{\"id\":\"NOTE_ID\",\"title\":\"VPN setup\",\"body\":\"Use the Blue profile.\",\"tags\":[],\"created\":\"2026-12-25 08:54:49:271\"}}"}]},"jsonrpc":"2.0","id":1}
```

| Test | Result |
|---|---|
| Add the same note again | `created: false`, same ID |
| Search "blue vpn" | Found |
| Search with one word that isn't there | No notes |
| Search `x' OR ROWID > '0 * ? %` | No notes, no error |
| Get a note by ID, a missing ID, and `1' OR '1'='1` | The note, "No note with id 99", and a validation error |
| Quotes, a backslash, a line break, Japanese and emoji in a note | Came back unchanged |
| 200-character title, body at the 8,000 limit, 8 tags of 30 | Title and body came back unchanged in ASCII, Chinese, Tamil and emoji |

Most calls took 50 to 160 ms from a computer in India.

## The same note added at the same moment

| Test | Result |
|---|---|
| 8 `add_note` calls over HTTPS, 3 rounds | Each round: 1 created, 7 got the existing note |
| 20 adds started together inside one running instance, 5 rounds | Each round: 1 created, 19 got the existing note, one ID |

The second test used a temporary route that isn't in this repo.

## ZCQL

These queries went to the same table through the Catalyst SDK:

| Condition | Result |
|---|---|
| `search_text LIKE '*blue*'` | Found |
| `search_text LIKE '*BLUE*'` | Found, although the text is lower case |
| `search_text LIKE '%blue%'` | No rows, no error |
| `search_text LIKE 'blue'` | No rows |
| `search_text LIKE '*unicode*'` | Found `ünïcode` |
| `note_title LIKE 'V?N*'` | Found "VPN setup" |
| `ROWID = '...'` and `ROWID = ...` | Both found the row |

`search_text` is a Text column with no search index.

## Only tested locally

- Data Store errors, and a dropped connection after an insert

## Not tested

- Claude Code and Cursor as clients
- App User permissions on the table
- Production environment and other data centres
- Many users or a large number of notes
