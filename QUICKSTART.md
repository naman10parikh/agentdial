# agentdial — Quickstart

## Use the CLI

```bash
npm i -g agentdial        # or: npx agentdial setup
agentdial setup           # interactive: wire your agent into channels
agentdial serve           # run the gateway (webhooks → GatewayMessage → your backend)
agentdial status          # show configured channels
```

Define your agent in `IDENTITY.md` (see `PROTOCOL.md` for the AIP v1.0 spec). Credentials are
stored in `~/.agentdial/credentials/<channel>.json` — never in this repo.

## Develop

```bash
npm install && npm run build && npm test
node dist/index.js --help
```

## Where the harness lives

The agent-native harness formula (identity, memory, brain, skills, hooks, sub-agents, eval):
see `AGENTS.md` → "Where the harness is" and "Where things live".
