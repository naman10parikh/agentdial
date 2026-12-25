import { afterEach, describe, expect, it, vi } from "vitest";

const store = vi.hoisted(() => new Map<string, string>());

vi.mock("../lib/credentials.js", () => ({
  getCredential: async (channel: string, key: string) =>
    store.get(`${channel}.${key}`),
  saveCredential: async (channel: string, key: string, value: string) => {
    store.set(`${channel}.${key}`, value);
  },
}));

import { autoProvision } from "../lib/auth.js";

afterEach(() => {
  vi.unstubAllGlobals();
  store.clear();
});

describe("autoProvision email", () => {
  it("saves the inbox for the adapter and does not create a second one", async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(
          JSON.stringify({ inbox_id: "inbox_1", email: "spark@example.com" }),
          { status: 200 },
        ),
    );
    vi.stubGlobal("fetch", fetchMock);
    const options = {
      userName: "Test User",
      agentName: "Spark",
      agentMailApiKey: "test-key",
      skipPhone: true,
    };

    const first = await autoProvision(options);
    expect(first.email?.ok).toBe(true);
    expect(store.get("email.inbox_id")).toBe("inbox_1");
    expect(store.get("email.email_address")).toBe("spark@example.com");
    expect(store.get("email.agentmail_api_key")).toBe("test-key");

    await autoProvision(options);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
