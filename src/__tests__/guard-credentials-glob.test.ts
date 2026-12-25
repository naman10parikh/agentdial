import { describe, it, expect } from "vitest";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const HOOK = fileURLToPath(
  new URL("../../hooks/guard-credentials.cjs", import.meta.url),
);

function grepDenied(input: Record<string, string>): boolean {
  const run = spawnSync(process.execPath, [HOOK], {
    input: JSON.stringify({ tool_name: "Grep", tool_input: input }),
    encoding: "utf-8",
  });
  expect(run.status).toBe(0);
  return run.stdout.includes('"deny"');
}

describe("guard-credentials hook, Grep glob", () => {
  it("denies a glob that names the credential folder", () => {
    expect(
      grepDenied({
        pattern: "token",
        path: "/home/u",
        glob: "**/.agentdial/**",
      }),
    ).toBe(true);
  });

  it("allows an ordinary glob", () => {
    expect(
      grepDenied({ pattern: "token", path: "src", glob: "**/*.ts" }),
    ).toBe(false);
  });
});
