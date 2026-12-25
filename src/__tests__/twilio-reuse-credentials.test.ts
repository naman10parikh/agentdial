import { describe, it, expect, vi, afterEach } from "vitest";

const store = vi.hoisted(() => new Map<string, string>());

vi.mock("../lib/credentials.js", () => ({
  getCredential: vi.fn(async (channel: string, key: string) =>
    store.get(`${channel}.${key}`),
  ),
  saveCredential: vi.fn(async (channel: string, key: string, value: string) => {
    store.set(`${channel}.${key}`, value);
  }),
}));

import { setupTwilio } from "../commands/channel-flows.js";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("setupTwilio with saved SMS credentials", () => {
  it("saves them for WhatsApp too, so its webhooks can be checked", async () => {
    store.set("sms.account_sid", "AC_test");
    store.set("sms.auth_token", "test-token");
    store.set("sms.phone_number", "+15550001111");
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(globalThis, "fetch").mockImplementation(
      async () =>
        new Response(
          JSON.stringify({ friendly_name: "Test", status: "active" }),
          { status: 200 },
        ),
    );
    const rl = { question: vi.fn() } as unknown as Parameters<
      typeof setupTwilio
    >[0];

    expect(await setupTwilio(rl, "whatsapp")).toBe(true);

    expect(store.get("whatsapp.account_sid")).toBe("AC_test");
    expect(store.get("whatsapp.auth_token")).toBe("test-token");
    expect(store.get("whatsapp.phone_number")).toBe("+15550001111");
  });
});
