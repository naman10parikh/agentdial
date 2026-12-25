import { describe, it, expect, vi, beforeAll } from "vitest";

// Keep every read and write in a temporary folder, never the real ~/.agentdial
vi.mock("../lib/constants.js", async (importOriginal) => {
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = mkdtempSync(join(tmpdir(), "agentdial-state-"));
  return {
    ...(await importOriginal<typeof import("../lib/constants.js")>()),
    CONFIG_DIR: dir,
    CONFIG_FILE: join(dir, "config.json"),
    CREDENTIALS_DIR: join(dir, "credentials"),
  };
});
vi.mock("../lib/ui.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/ui.js")>()),
  heading: vi.fn(),
  table: vi.fn(),
}));

import { cmdChannelList } from "../commands/channels.js";
import { handleToolCall } from "../commands/mcp-serve.js";
import { cmdStatus } from "../commands/status.js";
import { updateConfig } from "../lib/config.js";
import { saveCredential } from "../lib/credentials.js";
import { table } from "../lib/ui.js";
import type { TableRow } from "../lib/ui.js";

// Telegram as setup leaves it: credentials and no config entry. Slack was removed.
beforeAll(async () => {
  await saveCredential("telegram", "bot_token", "test-token");
  await saveCredential("slack", "bot_token", "test-token");
  await updateConfig({
    channels: { slack: { channel: "slack", enabled: false } },
  });
});

describe("a channel with credentials and no config entry", () => {
  it("is enabled in `channels list`, as it is in serve", async () => {
    await cmdChannelList();
    const rows = vi.mocked(table).mock.calls[0]![1] as TableRow[];
    const status = (name: string): string =>
      rows.find((r) => r["Channel"] === name)?.["Status"] ?? "";
    expect(status("Telegram")).toContain("enabled");
    expect(status("Slack")).toContain("disabled");
    expect(status("Discord")).toContain("not configured");
  });

  it("is enabled in `status --json`", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    await cmdStatus({ json: true });
    const output = JSON.parse(String(log.mock.calls[0]![0])) as {
      channels: Array<{ name: string; enabled: boolean }>;
    };
    log.mockRestore();
    const enabled = (name: string): boolean | undefined =>
      output.channels.find((c) => c.name === name)?.enabled;
    expect(enabled("telegram")).toBe(true);
    expect(enabled("slack")).toBe(false);
  });

  it("is enabled in the MCP tool channel_list", async () => {
    const result = await handleToolCall("channel_list", {});
    const rows = JSON.parse(result.content[0]!.text) as Array<{
      channel: string;
      status: string;
    }>;
    const status = (name: string): string | undefined =>
      rows.find((r) => r.channel === name)?.status;
    expect(status("telegram")).toBe("enabled");
    expect(status("slack")).toBe("disabled");
  });
});
