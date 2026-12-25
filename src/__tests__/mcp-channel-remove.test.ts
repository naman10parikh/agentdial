import { describe, it, expect, vi } from "vitest";

// Keep every read and write in a temporary folder, never the real ~/.agentdial
vi.mock("../lib/constants.js", async (importOriginal) => {
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = mkdtempSync(join(tmpdir(), "agentdial-mcp-remove-"));
  return {
    ...(await importOriginal<typeof import("../lib/constants.js")>()),
    CONFIG_DIR: dir,
    CONFIG_FILE: join(dir, "config.json"),
    CREDENTIALS_DIR: join(dir, "credentials"),
  };
});

import { handleToolCall } from "../commands/mcp-serve.js";
import { loadConfig } from "../lib/config.js";
import { saveCredential } from "../lib/credentials.js";

describe("channel_remove", () => {
  it("disables a channel that has credentials but no config entry, as setup leaves it", async () => {
    await saveCredential("telegram", "bot_token", "test-token");
    const result = await handleToolCall("channel_remove", {
      channel: "telegram",
    });
    expect(result.content[0]!.text).toContain("disabled");
    expect((await loadConfig()).channels?.telegram?.enabled).toBe(false);
  });
});
