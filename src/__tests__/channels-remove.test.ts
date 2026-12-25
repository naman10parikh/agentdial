import { describe, it, expect, vi } from "vitest";

// Keep every read and write in a temporary folder, never the real ~/.agentdial
vi.mock("../lib/constants.js", async (importOriginal) => {
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = mkdtempSync(join(tmpdir(), "agentdial-remove-"));
  return {
    ...(await importOriginal<typeof import("../lib/constants.js")>()),
    CONFIG_DIR: dir,
    CONFIG_FILE: join(dir, "config.json"),
    CREDENTIALS_DIR: join(dir, "credentials"),
  };
});

import { cmdChannelRemove } from "../commands/channels.js";
import { loadConfig } from "../lib/config.js";
import { saveCredential } from "../lib/credentials.js";

describe("channels remove", () => {
  it("disables a channel that has credentials but no config entry, as setup leaves it", async () => {
    await saveCredential("telegram", "bot_token", "test-token");
    await cmdChannelRemove("telegram");
    expect((await loadConfig()).channels?.telegram?.enabled).toBe(false);
  });

  it("saves nothing for a channel that was never set up", async () => {
    await cmdChannelRemove("discord");
    expect((await loadConfig()).channels?.discord).toBeUndefined();
  });
});
