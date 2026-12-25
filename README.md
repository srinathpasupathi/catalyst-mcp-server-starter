# Remote MCP server starter on Catalyst by Zoho

A remote MCP server that gives coding agents a shared team knowledge base, running on [Catalyst by Zoho](https://catalyst.zoho.com/).
Agents such as Claude Code and Cursor can search your team's notes, read them and add new ones.

I work on Catalyst at Zoho. This is my own example, not an official Zoho product.

**About Catalyst by Zoho:** it is an [agent-ready, full-stack cloud](https://catalyst.zoho.com/). One project brings front-end hosting, functions, app hosting, databases, file storage, sign-in, jobs, events and AI services. Coding agents can work with it through [agent skills](https://catalyst.zoho.com/catalyst-agent-skills.html), an [MCP server](https://docs.catalyst.zoho.com/en/ai-toolkit/catalyst-mcp-server/overview/) and a [CLI mode without prompts](https://docs.catalyst.zoho.com/en/ai-toolkit/ni-cli/motivation/).

## Status

Deployed to a live Catalyst project and measured on 25 December 2026, in the Development environment in the India data centre. [RESULTS.md](RESULTS.md) has the details.

- **Run live:** the official MCP SDK client over HTTPS, all four tools, wrong and missing tokens, the read-only token, the origin check, notes at the size limits, and copies of one note added at the same moment. AppSail passed the `Authorization` header through.
- **Only tested locally:** what happens when the Data Store fails or a reply gets lost. The 22 automated tests cover this on Node.js 24, with the real Catalyst SDK and a small fake Data Store API.
- **Not tested:** the Claude Code and Cursor setups below, the Production environment, other data centres and heavy load.

## How it works

```
Claude Code, Cursor, ...
   |  POST /mcp  (Streamable HTTP, bearer token)
   v
AppSail app "mcp-server"
   |  app.js         token and origin checks
   |  mcp-server.js  the MCP tools
   |  notes.js       search words, duplicates, limits
   |  store.js       the only file that calls Catalyst
   v
Data Store table "KnowledgeNotes"
```

| Tool | What it does |
| --- | --- |
| `search_notes` | Finds notes that contain every word in the query. Uses the first 5 different words. |
| `list_recent_notes` | Lists the newest notes. |
| `get_note` | Returns the full text of one note. |
| `add_note` | Saves a note. Hidden from clients that use the read-only token. |

It's stateless: each request gets a new MCP server object, and there are no sessions or streams.

## Set it up

The quickest way is to clone the repo, open it in a coding agent, and paste the prompt from [PROMPT.md](PROMPT.md).

To do it yourself you need Node.js 22 or later (I use 24), a Catalyst project, and the Catalyst CLI (`npm install -g zcatalyst-cli`, then `catalyst login`).

1. In the Catalyst console, create a Data Store table named `KnowledgeNotes` with these columns:

   | Column | Type | Settings |
   | --- | --- | --- |
   | `note_key` | Var Char, 64 | Mandatory, **Unique** |
   | `note_title` | Var Char, 255 | Mandatory |
   | `note_body` | Text | Mandatory |
   | `note_tags` | Var Char, 255 | |
   | `search_text` | Text | Mandatory |
   | `write_token` | Var Char, 32 | Mandatory |

2. In the table's **Scopes and Permissions**, take away all App User permissions. The server uses admin scope and doesn't need them.

3. Link the folder to your project. Check afterwards that the content of `catalyst.json` is unchanged. The project ID is in the [General settings](https://docs.catalyst.zoho.com/en/getting-started/set-up-a-catalyst-project/general-settings/) of your project, and the org ID is part of the [console URL](https://docs.catalyst.zoho.com/en/getting-started/catalyst-organizations/).

   ```bash
   catalyst init --org YOUR_ORG_ID -p YOUR_PROJECT_ID -ni
   ```

4. Make a token, copy the config file, and put the token in it as `MCP_TOKEN`. Git ignores this file.

   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   cp appsail/app-config.example.json appsail/app-config.json
   ```

5. Test and deploy. Deploy prints the app's URL.

   ```bash
   npm run install:app
   npm test
   catalyst deploy --only appsail:mcp-server
   ```

Settings, all under `env_variables` in `appsail/app-config.json`:

| Name | Needed | What it's for |
| --- | --- | --- |
| `MCP_TOKEN` | Yes | Can read and add notes. At least 32 characters. |
| `MCP_READ_TOKEN` | No | Can only read. At least 32 characters. |
| `ALLOWED_ORIGINS` | No | Comma-separated origins, such as `https://app.example.com`, for MCP clients that run in a browser. |

A token that's too short is ignored. If that leaves no token, the server refuses everyone.

## Check it works

```bash
export MCP_URL=https://YOUR_APP_URL/mcp
export TEAM_NOTES_TOKEN=your-token

# No token, so this prints 401
curl -s -o /dev/null -w '%{http_code}\n' -X POST $MCP_URL

# Add a note
curl -s -X POST $MCP_URL \
  -H "Authorization: Bearer $TEAM_NOTES_TOKEN" \
  -H 'Content-Type: application/json' \
  -H 'Accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"add_note","arguments":{"title":"VPN setup","body":"Use the Blue profile."}}}'

# Find it again
curl -s -X POST $MCP_URL \
  -H "Authorization: Bearer $TEAM_NOTES_TOKEN" \
  -H 'Content-Type: application/json' \
  -H 'Accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"search_notes","arguments":{"query":"blue vpn"}}}'
```

## Connect your agent

**Claude Code**

```bash
claude mcp add --transport http team-notes https://YOUR_APP_URL/mcp --header "Authorization: Bearer your-token"
```

To share it with your team, commit this as `.mcp.json`. Each person sets `TEAM_NOTES_TOKEN` on their own machine. See the [Claude Code docs](https://code.claude.com/docs/en/mcp).

```json
{
  "mcpServers": {
    "team-notes": {
      "type": "http",
      "url": "https://YOUR_APP_URL/mcp",
      "headers": { "Authorization": "Bearer ${TEAM_NOTES_TOKEN}" }
    }
  }
}
```

**Cursor**, in `.cursor/mcp.json` or `~/.cursor/mcp.json`:

```json
{
  "mcpServers": {
    "team-notes": {
      "url": "https://YOUR_APP_URL/mcp",
      "headers": { "Authorization": "Bearer ${env:TEAM_NOTES_TOKEN}" }
    }
  }
}
```

**Other clients** should work if they support Streamable HTTP and let you set a header. Clients that only support OAuth sign-in won't work with this server.

## Things that can catch you out

- **Use Node.js 22 or later.** The `@zcatalyst/*` 1.x packages need it. On Node 20, `npm install @zcatalyst/auth` gives you 0.0.x and doesn't warn you. The versions here are pinned, and a test checks the lockfile.
- **The token is the only lock.** The server uses admin scope, so anyone with `MCP_TOKEN` can read and add notes. To change it, edit `app-config.json` and deploy again.
- **Notes can carry prompt injection.** Anyone who can add a note can write text that tries to steer the agents reading it. The server tells clients to treat notes as information, but a model may not listen. Give most people the read-only token.
- **ZCQL uses `*` in `LIKE`, not `%`.** See the [WHERE docs](https://docs.catalyst.zoho.com/en/cloud-scale/help/zcql/where/). In the live test `LIKE '%blue%'` gave no error and no rows. Only letters and numbers from a search go into the query.
- **Search ignores accents.** In the live test a search for `unicode` also found `ünïcode`.
- **`note_key` has to be unique.** That's what stops two identical notes being saved at the same moment. Without it, only copies sent one after the other are caught.
- **The SDK can send a write twice.** When the connection drops it tries again, so an insert can say `DUPLICATE_VALUE` about the row it just made. `write_token` shows whose row it is.
- **A note can be 8,000 characters.** By default, a Text column [holds 10,000](https://docs.catalyst.zoho.com/en/cloud-scale/help/data-store/columns/), and `search_text` has to fit the title and tags too.
- **`created` is in your project's time zone.** It looks like `2026-12-25 08:40:07:706`, which JavaScript's `new Date()` can't read.
- **A request has 30 seconds by default.** That's [AppSail's limit](https://docs.catalyst.zoho.com/en/serverless/help/appsail/appsail-basics/), and one reason there are no long-lived streams here.
- **AppSail doesn't install packages for you.** The `predeploy` script runs `npm ci` in `appsail/` first.

## When not to use this

- You need to know who did what. Everyone with the same token looks the same. Use OAuth and give each person an account.
- You need search by meaning, spelling correction or ranking. This only matches words.
- The notes hold secrets or personal data.
- The server only has to work on your own machine. A local stdio MCP server is simpler.

## Limits

Limits of Catalyst itself that this repo mentions are defaults or what one test project showed, not fixed ceilings. Catalyst support can raise soft limits on request: write to support@zohocatalyst.com with your project, the limit and the number you need. See [Catalyst limits and how to raise them](https://github.com/srinathpasupathi/catalyst-examples/blob/main/limits.md).

## Related examples

- [catalyst-agent-memory](https://github.com/srinathpasupathi/catalyst-agent-memory): give coding agents a memory that lasts between sessions
- [catalyst-ai-support-triage](https://github.com/srinathpasupathi/catalyst-ai-support-triage): sort support messages with Claude and fall back to a person
- [catalyst-docs-qa](https://github.com/srinathpasupathi/catalyst-docs-qa): answer questions from your own documents, with checked citations
- [catalyst-document-archive](https://github.com/srinathpasupathi/catalyst-document-archive): scan documents and find them by the words in them

All examples, sorted by what you want to build: [catalyst-examples](https://github.com/srinathpasupathi/catalyst-examples).

## License

[MIT](LICENSE)
