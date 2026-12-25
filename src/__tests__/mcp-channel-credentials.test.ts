import { describe, it, expect, vi } from "vitest";

// Keep every read and write in a temporary folder, never the real ~/.agentdial
vi.mock("../lib/constants.js", async (importOriginal) => {
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = mkdtempSync(join(tmpdir(), "agentdial-mcp-creds-"));
  return {
    ...(await importOriginal<typeof import("../lib/constants.js")>()),
    CONFIG_DIR: dir,
    CONFIG_FILE: join(dir, "config.json"),
    CREDENTIALS_DIR: join(dir, "credentials"),
  };
});

import { handleToolCall } from "../commands/mcp-serve.js";
import { listCredentials } from "../lib/credentials.js";

describe("channel_add credentials", () => {
  it.each([[JSON.stringify({ bot_token: "abc" })], [{ bot_token: 123 }]])(
    "refuses %j and saves nothing",
    async (credentials) => {
      const result = await handleToolCall("channel_add", {
        channel: "telegram",
        credentials,
      });
      expect(result.content[0]!.text).toContain("Nothing was saved");
      expect(await listCredentials("telegram")).toEqual([]);
    },
  );

  it("still saves an object of text values", async () => {
    await handleToolCall("channel_add", {
      channel: "telegram",
      credentials: { bot_token: "abc" },
    });
    expect(await listCredentials("telegram")).toEqual(["bot_token"]);
  });
});
