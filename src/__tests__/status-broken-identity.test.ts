import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  home: `${process.env["TMPDIR"] ?? "/tmp"}/agentdial-status-${process.pid}`,
}));

vi.mock("node:os", async (importOriginal) => ({
  ...(await importOriginal<typeof import("node:os")>()),
  homedir: () => state.home,
}));

import { cmdStatus } from "../commands/status.js";

describe("status: an IDENTITY.md that does not parse", () => {
  beforeEach(() => {
    mkdirSync(join(state.home, ".agentdial"), { recursive: true });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(state.home, { recursive: true, force: true });
  });

  it("reports the broken file instead of calling it missing", async () => {
    const identityFile = join(state.home, "IDENTITY.md");
    writeFileSync(
      identityFile,
      "---\nname: Spark\nchannels:\n  teams:\n    enabled: true\n---\n\nMy own prompt.\n",
    );
    writeFileSync(
      join(state.home, ".agentdial", "config.json"),
      JSON.stringify({ identityFile }),
    );
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);

    await cmdStatus({});

    const output = log.mock.calls.map((call) => String(call[0])).join("\n");
    expect(output).not.toContain("No IDENTITY.md found");
    expect(output).toContain("Could not read");
  });
});
