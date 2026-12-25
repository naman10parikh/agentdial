import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const { adapter } = vi.hoisted(() => ({
  adapter: { setup: vi.fn(), test: vi.fn() },
}));

vi.mock("../adapters/index.js", () => ({
  hasAdapter: () => true,
  getAdapter: () => adapter,
  getAlternateAdapter: () => undefined,
}));
vi.mock("../lib/config.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/config.js")>()),
  loadConfig: vi.fn(async () => ({ channels: {} })),
}));
vi.mock("../lib/credentials.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/credentials.js")>()),
  listCredentials: vi.fn(async () => ["bot_token"]),
  listConfiguredChannels: vi.fn(async () => ["telegram"]),
  getCredential: vi.fn(async () => "test-token"),
}));
vi.mock("../lib/ui.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/ui.js")>()),
  success: vi.fn(),
  error: vi.fn(),
  info: vi.fn(),
  warn: vi.fn(),
  heading: vi.fn(),
  table: vi.fn(),
}));

import { cmdChannelTest } from "../commands/channels.js";
import { loadConfig } from "../lib/config.js";
import { listCredentials } from "../lib/credentials.js";

describe("`channels test` exit code", () => {
  const exitCode = process.exitCode;

  beforeEach(() => {
    process.exitCode = 0;
    adapter.setup.mockReset().mockResolvedValue(undefined);
    adapter.test.mockReset().mockResolvedValue({ ok: true });
  });
  afterEach(() => {
    process.exitCode = exitCode;
  });

  // With a channel named, and with none, which tests them all
  it.each(["telegram", undefined])(
    "is 1 after a failed test, 0 after a pass (channel: %s)",
    async (channel) => {
      await cmdChannelTest(channel);
      expect(process.exitCode).toBe(0);

      adapter.test.mockResolvedValueOnce({ ok: false, error: "refused" });
      await cmdChannelTest(channel);
      expect(process.exitCode).toBe(1);

      process.exitCode = 0;
      adapter.setup.mockRejectedValueOnce(new Error("bad token"));
      await cmdChannelTest(channel);
      expect(process.exitCode).toBe(1);

      process.exitCode = 0;
      vi.mocked(listCredentials).mockResolvedValueOnce([]);
      await cmdChannelTest(channel);
      expect(process.exitCode).toBe(1);
    },
  );

  it("stays 0 when the only failing channel is turned off", async () => {
    vi.mocked(loadConfig).mockResolvedValueOnce({
      channels: { telegram: { channel: "telegram", enabled: false } },
    } as unknown as Awaited<ReturnType<typeof loadConfig>>);
    adapter.test.mockResolvedValueOnce({ ok: false, error: "refused" });
    await cmdChannelTest();
    expect(process.exitCode).toBe(0);
  });
});
