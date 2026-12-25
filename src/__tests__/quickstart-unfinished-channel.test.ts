import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { setupSlackOAuth } = vi.hoisted(() => ({
  setupSlackOAuth: vi.fn(async () => false),
}));

vi.mock("node:readline/promises", () => ({
  createInterface: () => ({
    question: async (prompt: string) => {
      if (prompt.includes("Slack")) return "y";
      if (prompt.includes("Set up")) return "n";
      return "";
    },
    close: () => {},
  }),
}));
vi.mock("../lib/credentials.js", () => ({
  // slack.json holds an app_id from a setup that stopped before the bot token
  listConfiguredChannels: async () => ["slack"],
  getCredential: async (channel: string, key: string) =>
    channel === "slack" && key === "app_id" ? "A1" : undefined,
}));
vi.mock("../lib/config.js", () => ({
  ensureConfigDir: async () => {},
  loadConfig: async () => ({}),
  updateConfig: async () => ({}),
}));
vi.mock("../lib/built-in-agent.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/built-in-agent.js")>()),
  loadAgentConfig: async () => ({
    provider: "anthropic",
    apiKey: "test-key",
    systemPrompt: "",
  }),
  BuiltInAgent: { validateKey: async () => ({ valid: true }) },
}));
vi.mock("../commands/channel-flows.js", () => ({
  setupTelegramGuided: async () => false,
  setupDiscord: async () => false,
  setupSlackOAuth,
}));
vi.mock("../commands/serve.js", () => ({ cmdServe: async () => {} }));

import { cmdQuickstart } from "../commands/quickstart.js";

describe("quickstart after an unfinished channel setup", () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "agentdial-quickstart-"));
    vi.spyOn(console, "log").mockImplementation(() => {});
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await rm(dir, { recursive: true, force: true });
  });

  it("offers Slack again when its bot token was never saved", async () => {
    await cmdQuickstart({ file: join(dir, "IDENTITY.md") });
    expect(setupSlackOAuth).toHaveBeenCalledTimes(1);
  });
});
