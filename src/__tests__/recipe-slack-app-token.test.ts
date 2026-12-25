import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const store = vi.hoisted(() => ({ creds: {} as Record<string, string> }));

vi.mock("../lib/credentials.js", () => ({
  getCredential: vi.fn(
    async (channel: string, key: string) => store.creds[`${channel}.${key}`],
  ),
  saveCredential: vi.fn(),
  listCredentials: vi.fn(async () => []),
  listConfiguredChannels: vi.fn(async () => []),
}));

import { slackRecipe } from "../recipes/slack.js";

describe("slack recipe verify", () => {
  beforeEach(() => {
    store.creds = { "slack.bot_token": "test-bot-token" };
    vi.spyOn(globalThis, "fetch").mockImplementation(
      async () => new Response(JSON.stringify({ ok: true, team: "Acme" })),
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("is not ok without the app_token the gateway needs", async () => {
    const result = await slackRecipe.verify();

    expect(result.ok).toBe(false);
    expect(result.error).toContain("app_token");
  });

  it("is ok with both tokens", async () => {
    store.creds["slack.app_token"] = "test-app-token";

    const result = await slackRecipe.verify();

    expect(result.ok).toBe(true);
  });
});
