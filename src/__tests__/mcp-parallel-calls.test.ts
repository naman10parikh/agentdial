import { describe, it, expect, vi } from "vitest";

// Keep every read and write in a temporary folder, never the real ~/.agentdial
vi.mock("../lib/constants.js", async (importOriginal) => {
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = mkdtempSync(join(tmpdir(), "agentdial-mcp-parallel-"));
  return {
    ...(await importOriginal<typeof import("../lib/constants.js")>()),
    CONFIG_DIR: dir,
    CONFIG_FILE: join(dir, "config.json"),
    CREDENTIALS_DIR: join(dir, "credentials"),
  };
});

import { handleToolCall } from "../commands/mcp-serve.js";
import { loadConfig } from "../lib/config.js";

describe("parallel MCP tool calls", () => {
  it("keep every channel that was added", async () => {
    await handleToolCall("channel_add", { channel: "email" });
    await Promise.all(
      ["telegram", "discord", "slack"].map((channel) =>
        handleToolCall("channel_add", { channel }),
      ),
    );
    const { channels } = await loadConfig();
    expect(Object.keys(channels ?? {}).sort()).toEqual([
      "discord",
      "email",
      "slack",
      "telegram",
    ]);
  });
});
