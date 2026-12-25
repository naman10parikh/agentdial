# Changelog

## Unreleased

### Fixed

- **The gateway refuses what it cannot check.** A webhook whose secret is not saved now gets a 403 instead of passing. AgentMail and Vapi webhooks are checked, and a JSON body no longer skips the check on `/webhook/voice`. `POST /message` needs the token in `AGENTDIAL_GATEWAY_TOKEN`, except for a direct call from the same machine when no token is set. `serve --tunnel` creates and registers Telegram's webhook secret. The MCP tool `gateway_start` makes the same checks and listens on 127.0.0.1 only.
- **`send_message` says it does not deliver.** It returns `ok: false` and `delivered: false` with the formatted payload.
- **`agent.json` is owner-only.** The file with the model API key is saved with 0600 permissions.
- **The credential hook blocks scripts too.** Any shell command that names a guarded AgentDial file is denied.
- **Planned channels are marked as planned.** `imessage` and `web` were listed as channels, but neither has an adapter. `channels list` and the MCP tool `channel_list` now show them as planned. `channels add` and `channel_add` enable nothing and save no credentials for them. `setup` no longer enables `web` by default, and the channel names in help text and errors carry "(planned)". A site can still reach the agent through the gateway's `POST /message`.

## 1.0.0 (2026-03-28)

Initial release.

### Features

- **Agent Identity Protocol (AIP) v1.0** -- single `IDENTITY.md` file defines agent name, personality, channels, and backend URL with YAML frontmatter
- **7 channel adapters** -- Telegram, Discord, Slack, SMS, WhatsApp, Email, Voice. (This line first said 10 and also listed Teams, Messenger and a web widget; those never shipped and are planned.)
- **Unified gateway** -- normalizes all incoming messages to `GatewayMessage` format and routes to any HTTP agent backend
- **Per-channel response formatting** -- Markdown for Telegram, embeds for Discord, blocks for Slack, plain text fallback
- **Interactive setup wizard** -- `agentdial setup` guides through identity creation and channel configuration
- **Secure credential storage** -- per-channel JSON files in `~/.agentdial/credentials/` with 0600 permissions
- **Voice support** -- Twilio-based voice calls with speech-to-text and text-to-speech
- **Rich responses** -- cards with images, action buttons (URL, callback, reply), and metadata
- **MCP server mode** -- `agentdial mcp-serve` integrates with Claude Code as a tool provider
- **Channel management CLI** -- add, remove, list, and test channels individually or all at once
- **Zod-validated schemas** -- all message types, configs, and identity files validated at runtime
- **Zero lock-in** -- agent backend is any HTTP endpoint that accepts JSON POST requests
