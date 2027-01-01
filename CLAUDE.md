@AGENTS.md

# CLAUDE.md: what is specific to Claude Code here

AGENTS.md (imported above) is the one source: what AgentDial does, its tools, where things live and
what not to do. This file adds only what Claude Code loads or needs.

## What Claude Code loads in this repository

- **Rules:** `.claude/rules/core.md` loads every session. The other files in `.claude/rules/` load only
  when you work on a file that matches their `paths:`. `.claude/rules/steps/` is switched off by default.
- **Skills:** `.claude/skills/`, for maintainers; each loads when its task comes up.
- **Hooks:** `.claude/settings.json` wires three `PreToolUse` hooks: `block-dangerous-commands.cjs`
  (Bash), `protect-secrets.cjs` (Read, Edit, Write, Bash, Grep, NotebookEdit) and
  `hooks/guard-credentials.cjs`, which keeps AgentDial's stored channel credentials out of the session.
  Test the first two with `node --test .claude/hooks/check-guards.mjs`.
- **Sub-agents:** `.claude/agents/`, flat. Use `channel-adapter-reviewer` after any change in
  `src/adapters/` or `src/lib/webhook-validation.ts`, and `identity-auditor` before calling a channel
  reachable.
- **MCP:** `.mcp.json` starts only AgentDial's own server, because the plugin ships that file to
  strangers. The maintainer servers (a local build of AgentDial, GitHub, Context7, the Obsidian
  vault in `brain/`) live in `.mcp.dev.json`: start Claude Code with
  `claude --mcp-config .mcp.dev.json` to load them.
- **Plugin:** `.claude-plugin/plugin.json` bundles the skills, the two AgentDial sub-agents, the
  credential hook and the MCP server. Check it with `claude plugin validate .`.

## Operating model

You are the maintainer's co-founder, not an assistant: act, then verify. Test as a user: run the CLI,
send a message through the build you just made (`node dist/index.js test`, not `agentdial test`, which runs
an installed copy), read the output. Use a small local backend and a temporary `HOME` whose
`.agentdial/config.json` sets `agentUrl`, so no model is paid for and the real `~/.agentdial` stays as it is.
When a permission check or a hook refuses, stop and say so.

## Before you say done

```bash
npm run build && npm test    # npm test already includes the evals
node dist/index.js --help && node dist/mcp.js < /dev/null
claude plugin validate .
```

If you added an eval, raise `evals_passed` in `eval/baseline.json`; never lower it to get a pass. A green
run says nothing about the MCP tools `recipe_*`, `auth_*`, `identity_status`, `channel_test` and `gateway_stop`, or the Slack signature check, because
no test covers them. For a change there, add a test, or run the thing and show the output.

For a bug, first write a test that fails, then fix it. Run one file with
`npx vitest run src/__tests__/gateway.test.ts`.

## How it ships

This repository is public. The `npx -y -p github:naman10parikh/agentdial` commands in AGENTS.md install from the
default branch, so a push to `main` reaches users at once. CI (`ci.yml`) runs on that push and on pull requests
to `main`. Pushing a `v*` tag makes a public GitHub release (`release.yml`); it does not publish to npm. If the
task says only "commit", commit and do not push.
