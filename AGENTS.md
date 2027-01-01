# AGENTS.md: AgentDial

> The one set of instructions for every coding agent (Codex, Cursor, OpenCode, Copilot, Claude Code,
> Gemini CLI) and for people. `CLAUDE.md` and `GEMINI.md` import this file.

## What it does

AgentDial is the reference implementation of the **Agent Identity Protocol (AIP)**. One `IDENTITY.md`
file declares who an agent is. AgentDial stores each channel's credentials, runs a webhook gateway,
turns every inbound message from Telegram, Discord, Slack, SMS, WhatsApp, email or voice into one
`GatewayMessage` (`{ id, channel, from, text, timestamp }`), sends it to any HTTP agent backend, and
formats the reply for the channel it came from. The backend contract is a full
`GatewayMessage` in and `{ text }` out, with optional `cards` and `actions`. The full spec is [`PROTOCOL.md`](PROTOCOL.md); it also defines Teams, Messenger and a web widget
as channel types (section 1.3). Those, and iMessage, are planned: AgentDial has no adapter for them
yet. `channels add` enables nothing for `imessage` or `web`; a site can still reach the agent through `POST /message`.
Telegram, Discord and Slack need no payment details.

## Its tools and how to call them

**Command line.** Run `npx -y -p github:naman10parikh/agentdial agentdial <command>`, or `agentdial
<command>` after `npm i -g agentdial`. Every command has `--help`.

| Command | What it does |
| --- | --- |
| `setup [--file IDENTITY.md]` | Interactive wizard: create the identity and pick channels. |
| `quickstart` | From an API key to a live agent in one guided flow. |
| `channels add\|remove\|list\|test <channel>` | Manage one channel's configuration and check it. |
| `recipes`, `recipes run <channel>`, `recipes verify` | Print a platform's setup steps and check what `channels add` saved. |
| `serve [-p 3141] [-a <agent-url>] [--tunnel]` | Run the gateway. `--tunnel` opens a public HTTPS address for webhooks. |
| `status [--json]` | Show each configured channel's state. |
| `test [-c <channel>] [-m <text>]` | Send one message to the agent backend and print the reply. It uses no channel or webhook. With no saved agent URL it calls the model API if a key is set, which costs money. A backend failure still exits 0. |
| `voice setup`, `voice test -n <phone>` | Configure the Twilio voice channel, then check its saved credentials. `voice test` places no call, even with `-n`. |
| `login`, `logout`, `whoami` | The optional AgentDial account (managed channels). With Twilio master credentials in the environment, a first `login` buys a phone number without asking. Get a person's yes first, or pass `--skip-provision`. |
| `mcp-serve` | Start the MCP server (same as the `agentdial-mcp` bin). |
| `memory-search <query> [--json]` | Search memory, brain and docs with BM25. Use a clone's `node dist/index.js`: an installed copy has only the README. |
| `sandbox-run "<command>" [--json]` | Run untrusted code in an E2B microVM, never on the host. Needs `E2B_API_KEY`. |

**MCP server.** `npx -y -p github:naman10parikh/agentdial agentdial-mcp` speaks JSON-RPC over stdio.
In Claude Code: `claude mcp add --transport stdio agentdial -- npx -y -p github:naman10parikh/agentdial agentdial-mcp`.

| Tool | What it does | Required |
| --- | --- | --- |
| `identity_status` | Read the agent's name, tagline, version and channels from IDENTITY.md, and the gateway settings from the saved config. | - |
| `identity_setup` | Create or update IDENTITY.md. An update changes only the name, tagline and agent URL you pass. The channels list, the written body and every field you leave out stay. Front matter comments and custom channel keys are lost. | name |
| `channel_add` | Add and enable a channel, optionally with credentials. A planned channel (`imessage`, `web`) is not enabled and saves nothing. | channel |
| `channel_remove` | Disable a channel. | channel |
| `channel_test` | Report whether credentials are saved for one channel, or all. It does not contact the platform; use `recipe_verify` for that. | - |
| `channel_list` | List every supported channel with status, cost and setup time. Planned channels show the status `planned`. | - |
| `gateway_start` | Start the gateway on a port, on this machine only (127.0.0.1); needs an agent URL. It refuses a webhook whose channel secret is missing or wrong. For Twilio and Vapi use `agentdial serve`. | - |
| `gateway_stop` | Stop the gateway. | - |
| `recipe_list` | List the setup recipes with friction tier, cost, steps and status. | - |
| `recipe_run` | Run one channel's recipe; returns all its manual steps, done or not. | channel |
| `recipe_verify` | Check every configured channel with its API (email: only SendGrid, voice: only Twilio). | - |
| `auth_status`, `auth_login`, `auth_logout` | The optional AgentDial account session. | - |
| `auth_provision` | Provision managed channels for a signed-in user. With Twilio master credentials in the environment it creates a sub-account and buys a phone number, with no confirmation. That costs money, so get a person's yes first, or pass `skip_phone`. | agent_name |
| `send_message` | Format text for a channel and return the payload. It does not deliver the message yet, so it returns `ok: false` and `delivered: false`. | channel, to, text |

**Skills** (in [`skills/`](skills/)): `give-agent-identity` (put an agent on a channel),
`add-channel-adapter`, `add-mcp-tool` and `debug-webhook-signature` (for working on AgentDial itself).

**Sub-agents** (in `.claude/agents/`): `channel-adapter-reviewer` (reviews a channel adapter for AIP
compliance and webhook safety) and `identity-auditor` (audits an IDENTITY.md and reports which channels
are truly reachable), plus two general ones: `performance-analyzer` and `security-reviewer`. They read
and report; the parent edits.

## Where things live

| Path | What lives here |
| --- | --- |
| `src/index.ts`, `src/mcp.ts` | The two bins: `agentdial` (CLI) and `agentdial-mcp` (MCP server). |
| `src/commands/` | One file per CLI verb, including `mcp-serve.ts` (the 16 MCP tools). |
| `src/adapters/` | Per-platform inbound and outbound: telegram, discord, slack, twilio-sms, twilio-whatsapp, email (SendGrid), email-agentmail, voice (Twilio), voice-vapi. |
| `src/recipes/` | Guided per-channel setup flows. |
| `src/lib/` | gateway, identity, auth, credentials, webhook-validation, tunnel, run-log (observability), memory-index (BM25), sandbox (E2B). |
| `src/__tests__/`, `eval/` | Unit tests and behavioral evals, all mocked, no outside network. Tests cover the checks in `serve`, the Twilio signature, the credential hook and the MCP tools `identity_setup`, `channel_add`, `channel_remove`, `channel_list`, `gateway_start` and `send_message`. The `recipe_*` and `auth_*` tools, `identity_status`, `channel_test`, `gateway_stop` (called only to clean up) and the Slack signature check have none yet. |
| `identity/` | AgentDial's own SOUL, BRAND, HEARTBEAT and MEMORY. |
| `memory/`, `brain/` | Long-term memory (`MEMORY.md`, append-only `LEARNINGS.md`) and the Obsidian knowledge graph (hub: `brain/MOC - agentdial.md`). |
| `skills/`, `hooks/`, `.claude/` | Skills, the plugin's hooks, and the maintainer harness (rules, skills, agents, hooks, settings). |
| `.claude-plugin/`, `gemini-extension.json`, `.well-known/agent-card.json` | Claude Code plugin, Gemini CLI extension, A2A agent card. |
| `dsip.json`, `scripts/improve.mjs`, `.github/workflows/` | The self-improvement contract, its loop, CI and the daily loop. |
| `docs/recipes/`, `templates/`, `landing/` | Channel recipes, the IDENTITY.md template, the landing page. |


## Build, test, run

```bash
npm install          # use npm, as CI does; the lockfile is package-lock.json. Also builds dist/
npm test             # unit tests and behavioral evals together
npm run eval         # the evals alone
npm run improve      # the self-improvement loop; writes logs/improve/latest.md
node dist/index.js --help
```

## Commit grammar

Conventional commits, scoped to the part touched, so a change reverts cleanly at skill, component or
release level: `feat(channel): <name>`, `feat(adapter): <platform>`, `feat(skill): <name>`,
`feat(recipe): <channel>`, `fix(gateway): ...`, `fix(webhook-validation): ...`, `docs: ...`, `test: ...`,
`chore: ...`.

## What not to do

- Never commit a credential. Channel credentials live in `~/.agentdial/credentials/<channel>.json`
  (folder `0700`, files `0600`), the login session in `~/.agentdial/auth.json`, and the built-in agent's
  model API key in `~/.agentdial/agent.json`. The repository carries `.env.example` placeholders only.
- Never read those files from an agent session; ask the CLI (`status`, `channels list`). The plugin's
  hook blocks the common ways only: Read, Edit, Write, a Grep of that folder, and any shell command that
  names one of those files. A script file or a wildcard can still get past it, so the rule is yours to keep.
- Never change the agent backend contract (`GatewayMessage` in, `{ text }` out) to fit a channel.
- Never turn off webhook signature validation (Twilio HMAC-SHA1, Slack HMAC-SHA256 with replay
  protection, Telegram secret token, Svix for AgentMail, `x-vapi-secret` for Vapi). A signed webhook whose
  secret is not saved gets a 403. `serve --tunnel` makes and registers Telegram's `webhook_secret`. No setup
  flow saves Slack's `signing_secret`, AgentMail's `agentmail_webhook_secret` (under `email`) or
  `vapi_webhook_secret` (under `voice`): save them as `channel_add` credentials.
- `POST /message`, and any webhook with no platform signature, needs `Authorization: Bearer <token>` with the
  value of `AGENTDIAL_GATEWAY_TOKEN`. With no token set, only a direct call from the same machine is let in,
  never one through a tunnel or from a web page. If you run your own reverse proxy, set the token.
  `GET /health` answers anyone, but names the agent's URL only to a caller that passes this check.
- The gateway started by the MCP tool `gateway_start` makes the same checks and listens on 127.0.0.1 only.
  `serve` still listens on every network interface.
- Never add live API calls to the tests; keep them mocked and deterministic.
- Never claim a channel is reachable until a real message has made the round trip.

## Where the harness is

The maintainer harness is in `.claude/`. `rules/core.md` loads in every chat; the other rules load only
for matching files. `skills/` holds maintainer skills, separate from the product's own in the root
[`skills/`](skills/). `settings.json` wires the hooks.

Smaller models: read the files in `.claude/rules/steps/` before you start. Do not edit `.claude/settings.json` for this: it also wires the guards.
