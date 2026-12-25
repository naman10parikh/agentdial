import { describe, it, expect, vi } from "vitest";
import { chmodSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// Write to a temporary folder, never the real ~/.agentdial
vi.mock("../lib/constants.js", async (importOriginal) => {
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const path = await import("node:path");
  return {
    ...(await importOriginal<typeof import("../lib/constants.js")>()),
    CONFIG_DIR: mkdtempSync(path.join(tmpdir(), "agentdial-agent-")),
  };
});

import { saveAgentConfig } from "../lib/built-in-agent.js";
import { CONFIG_DIR } from "../lib/constants.js";

const file = join(CONFIG_DIR, "agent.json");
const config = {
  provider: "openai" as const,
  apiKey: "test-key",
  systemPrompt: "",
};

describe("saveAgentConfig file mode", () => {
  it("creates agent.json as owner-only", async () => {
    rmSync(file, { force: true });
    await saveAgentConfig(config);
    expect(statSync(file).mode & 0o777).toBe(0o600);
  });

  it("tightens an agent.json that others could read", async () => {
    writeFileSync(file, "{}");
    chmodSync(file, 0o644);
    await saveAgentConfig(config);
    expect(statSync(file).mode & 0o777).toBe(0o600);
  });
});
