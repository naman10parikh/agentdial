import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// What auto-provision saves for an AgentMail inbox
const saved: Record<string, string> = {
  inbox_id: "inbox-1",
  email_address: "spark@example.com",
  agentmail_api_key: "test-key",
};

vi.mock("../lib/config.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/config.js")>()),
  loadConfig: vi.fn(async () => ({ channels: {} })),
}));
vi.mock("../lib/credentials.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/credentials.js")>()),
  listCredentials: vi.fn(async () => Object.keys(saved)),
  listConfiguredChannels: vi.fn(async () => ["email"]),
  getCredential: vi.fn(async (_channel: string, key: string) => saved[key]),
  saveCredential: vi.fn(async () => undefined),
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
import { success, error, table } from "../lib/ui.js";

describe("`channels test` with saved AgentMail credentials", () => {
  const exitCode = process.exitCode;
  const fetchMock = vi.fn(
    async (url: string) =>
      new Response("{}", {
        status: url.startsWith("https://api.agentmail.to/") ? 200 : 401,
      }),
  );

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    process.exitCode = exitCode;
  });

  it("checks the AgentMail key, not SendGrid", async () => {
    await cmdChannelTest("email");
    expect(error).not.toHaveBeenCalled();
    expect(success).toHaveBeenCalledWith("Email: connected");
    expect(fetchMock).toHaveBeenCalled();
  });

  it("does the same when all channels are tested", async () => {
    await cmdChannelTest();
    const rows = vi.mocked(table).mock.calls[0]![1];
    expect(rows[0]!["Details"]).toBe("Connected");
  });
});
