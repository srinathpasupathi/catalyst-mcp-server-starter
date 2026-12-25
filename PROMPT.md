# Prompt

Open this repo in your coding agent and paste this:

```text
Set up and deploy this MCP server to my own Catalyst by Zoho project.

Read README.md and AGENTS.md first and follow them. Then:

1. Check that I have Node.js 22 or later and the Catalyst CLI, and that I'm logged in. If I'm not, ask me to run `catalyst login` myself.
2. Ask me for my Catalyst org ID and project ID. Don't guess them or pick a project for me.
3. Tell me exactly how to create the KnowledgeNotes table in the console, with every column, type and setting from the README. Wait until I say it's done.
4. Link the folder with `catalyst init` as in the README and keep the existing catalyst.json.
5. Copy appsail/app-config.example.json to appsail/app-config.json and put a new random token in it. Don't print the token in chat. Check that git ignores the file.
6. Run `npm run install:app` and `npm test`. Stop if anything fails.
7. Show me the project you will deploy to and wait for my yes. Then run `catalyst deploy --only appsail:mcp-server`.
8. Run the checks under "Check it works" against the URL that deploy prints, and show me the results.
9. Show me how to connect my agent, with the token in an environment variable.

Don't weaken the token check to get past an error. If something in the README turns out to be wrong, tell me.
```
