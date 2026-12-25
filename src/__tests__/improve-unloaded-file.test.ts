// Keep the word "eval" out of this file's name: `vitest run eval` matches on the path.
import { describe, it, expect } from "vitest";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT = fileURLToPath(
  new URL("../../scripts/improve.mjs", import.meta.url),
);

/** Run a copy of the loop in a temporary repository, with stand-ins for npx and npm. */
function improve(evalExit: number) {
  const root = mkdtempSync(join(tmpdir(), "agentdial-improve-"));
  for (const dir of ["scripts", "eval", "bin"]) mkdirSync(join(root, dir));
  copyFileSync(SCRIPT, join(root, "scripts", "improve.mjs"));
  writeFileSync(join(root, "eval", "baseline.json"), '{"evals_passed":1}');

  // What vitest reports when one file passes and another cannot load
  const report = JSON.stringify({
    numPassedTests: 1,
    numFailedTests: 0,
    testResults: [
      { assertionResults: [{ status: "passed", title: "ok" }] },
      { assertionResults: [] },
    ],
  });
  const npx = [
    "#!/bin/sh",
    'for a in "$@"; do',
    '  case "$a" in',
    "    --outputFile=*) printf '%s' '" + report + "' > \"${a#*=}\" ;;",
    "  esac",
    "done",
    "exit " + String(evalExit),
  ].join("\n");
  writeFileSync(join(root, "bin", "npx"), npx + "\n", { mode: 0o755 });
  writeFileSync(join(root, "bin", "npm"), "#!/bin/sh\necho '{}'\n", {
    mode: 0o755,
  });

  return spawnSync(process.execPath, [join(root, "scripts", "improve.mjs")], {
    encoding: "utf-8",
    env: {
      ...process.env,
      PATH: join(root, "bin") + delimiter + (process.env.PATH ?? ""),
    },
  });
}

describe("improvement loop", () => {
  it("fails when an eval file did not run", () => {
    const run = improve(1);
    expect(run.stdout).toContain("an eval file did not run");
    expect(run.stdout).not.toContain("No regression.");
    expect(run.status).toBe(1);
  });

  it("passes when every eval file ran", () => {
    const run = improve(0);
    expect(run.stdout).toContain("No regression.");
    expect(run.status).toBe(0);
  });
});
