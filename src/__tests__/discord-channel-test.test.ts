import { describe, it, expect, vi, afterEach } from "vitest";

vi.mock("../lib/credentials.js", () => ({
  getCredential: async () => "saved-token",
  saveCredential: async () => undefined,
}));

import { DiscordAdapter } from "../adapters/discord.js";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("DiscordAdapter.test() before connect", () => {
  it("passes when Discord accepts the saved token", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response("{}", { status: 200 }));

    expect((await new DiscordAdapter().test()).ok).toBe(true);
    const init = fetchSpy.mock.calls[0]![1] as RequestInit;
    expect(init.headers).toEqual({ Authorization: "Bot saved-token" });
  });

  it("fails when Discord refuses the saved token", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response("{}", { status: 401 }),
    );

    const result = await new DiscordAdapter().test();
    expect(result.ok).toBe(false);
    expect(result.error).toContain("401");
  });
});
