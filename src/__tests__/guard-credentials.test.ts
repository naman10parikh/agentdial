import { describe, it, expect } from "vitest";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const HOOK = fileURLToPath(
  new URL("../../hooks/guard-credentials.cjs", import.meta.url),
);

function denied(tool: string, input: Record<string, string>): boolean {
  const run = spawnSync(process.execPath, [HOOK], {
    input: JSON.stringify({ tool_name: tool, tool_input: input }),
    encoding: "utf-8",
  });
  expect(run.status).toBe(0);
  const out = JSON.parse(run.stdout) as {
    hookSpecificOutput?: { permissionDecision: string };
  };
  return out.hookSpecificOutput?.permissionDecision === "deny";
}

describe("guard-credentials hook", () => {
  it.each([
    "cat ~/.agentdial/credentials/telegram.json",
    "python3 -c \"print(open('/home/u/.agentdial/auth.json').read())\"",
    "node -e \"console.log(require('/home/u/.agentdial/agent.json'))\"",
    "node -e \"fs.readFileSync(path.join(os.homedir(), '.agentdial', 'auth.json'))\"",
    "while read l; do echo $l; done < ~/.agentdial/auth.json",
    "cd ~/.agentdial && cat auth.json",
  ])("denies: %s", (command) => {
    expect(denied("Bash", { command })).toBe(true);
  });

  it.each([
    "agentdial status --json",
    "cat ~/.agentdial/config.json",
    "node dist/index.js channels list",
  ])("allows: %s", (command) => {
    expect(denied("Bash", { command })).toBe(false);
  });

  it("denies Read and Grep of the credential folder", () => {
    expect(denied("Read", { file_path: "~/.agentdial/auth.json" })).toBe(true);
    expect(denied("Grep", { path: "/home/u/.agentdial" })).toBe(true);
    expect(denied("Grep", { path: "/home/u/.agentdial/credentials" })).toBe(
      true,
    );
    expect(denied("Grep", { path: "src" })).toBe(false);
  });
});
