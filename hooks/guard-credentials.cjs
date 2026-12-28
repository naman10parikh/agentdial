#!/usr/bin/env node
/**
 * guard-credentials: a PreToolUse hook for Read, Edit, Write, Grep and Bash.
 *
 * AgentDial keeps every channel's credentials in ~/.agentdial/credentials/<channel>.json
 * and the login session in ~/.agentdial/auth.json. An agent never needs to read them:
 * the CLI and the MCP server load them itself. This hook denies any tool call that would
 * read, change, copy or print those files, so a token never enters the agent's context.
 *
 * Input: the hook JSON on stdin. Output: {} to allow, or a deny decision.
 * Test: echo '{"tool_name":"Read","tool_input":{"file_path":"~/.agentdial/auth.json"}}' | node hooks/guard-credentials.cjs
 */
const { posix } = require("node:path");

// Capitals do not matter in any pattern here: macOS opens .AgentDial/AUTH.json as the same file.
const GUARDED = /\.agentdial\/(credentials(\/|\b)|(auth|agent)\.json)/i;
// Any program can read a file (node, python, a shell redirect), so for Bash the names alone are
// enough, even when the folder and the file name are apart, as in path.join(home, ".agentdial", "auth.json").
const FOLDER = /\.agentdial\b/i;
const FILES = /\b(credentials|(auth|agent)\.json)\b/i;

function decide(tool, input, cwd) {
  // One file has many spellings: "//", "/./", "/x/../", or its bare name for a session inside the folder
  const here = String(cwd ?? "/");
  const full = (path) => posix.resolve(here, String(path ?? ""));
  if (["Read", "Edit", "Write"].includes(tool)) {
    return GUARDED.test(full(input?.file_path)) ? "a channel credential file" : null;
  }
  if (tool === "Grep") {
    // The folder can be named in the path or in the glob
    return /\.agentdial(\/|$)/i.test(full(input?.path)) || FOLDER.test(String(input?.glob ?? ""))
      ? "a search of the AgentDial credential folder"
      : null;
  }
  if (tool === "Bash") {
    const cmd = String(input?.command ?? "");
    // Inside credentials/ every .json is a key
    const named = FILES.test(cmd) || (GUARDED.test(here) && /\.json\b/i.test(cmd));
    return named && FOLDER.test(`${here} ${cmd}`) ? "a command that names a channel credential file" : null;
  }
  return null;
}

let raw = "";
process.stdin.on("data", (c) => (raw += c));
process.stdin.on("end", () => {
  let data = {};
  try {
    data = JSON.parse(raw || "{}");
  } catch {
    process.stdout.write("{}\n");
    return;
  }
  const what = decide(data.tool_name, data.tool_input, data.cwd);
  if (!what) {
    process.stdout.write("{}\n");
    return;
  }
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "deny",
        permissionDecisionReason:
          `AgentDial guard: blocked ${what}. Use \`agentdial status\` or \`agentdial channels list\`; ` +
          "they report each channel without exposing its token.",
      },
    }) + "\n",
  );
});
