import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const state = vi.hoisted(() => ({ enabled: true }));

vi.mock("../lib/credentials.js", () => ({
  getCredential: vi.fn(async () => "test-token"),
  listCredentials: vi.fn(async () => ["bot_token"]),
  saveCredential: vi.fn(async () => undefined),
  deleteCredential: vi.fn(async () => false),
  listConfiguredChannels: vi.fn(async () => ["telegram"]),
}));

vi.mock("../lib/config.js", () => ({
  loadConfig: vi.fn(async () => ({
    gatewayPort: 3141,
    channels: { telegram: { channel: "telegram", enabled: state.enabled } },
  })),
}));

import {
  getRecipe,
  getRecipeStatus,
  runRecipe,
  verifyAllRecipes,
} from "../recipes/index.js";

async function verifyTelegram() {
  return (await verifyAllRecipes()).find((r) => r.channel === "telegram");
}

describe("recipes and a channel turned off with channels remove", () => {
  beforeEach(() => {
    vi.spyOn(globalThis, "fetch").mockImplementation(
      async () =>
        new Response(
          JSON.stringify({ ok: true, result: { username: "spark_bot" } }),
          { status: 200 },
        ),
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("does not report a disabled channel as verified", async () => {
    state.enabled = false;

    const result = await verifyTelegram();
    expect(result?.ok).toBe(false);
    expect(result?.error).toContain("disabled");
    expect((await getRecipeStatus(getRecipe("telegram")!)).verified).toBe(
      false,
    );
    expect((await runRecipe("telegram")).verified?.ok).toBe(false);
  });

  it("still verifies an enabled channel", async () => {
    state.enabled = true;

    expect((await verifyTelegram())?.ok).toBe(true);
  });
});
