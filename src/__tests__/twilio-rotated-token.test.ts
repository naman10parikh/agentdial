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

// Setup opens the Twilio console in a browser; keep the test from doing so
vi.mock("node:child_process", async (importOriginal) => ({
  ...(await importOriginal<typeof import("node:child_process")>()),
  exec: vi.fn(),
}));

import { setupTwilio } from "../commands/channel-flows.js";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("setupTwilio after the auth token was rotated", () => {
  it("keeps the saved number and does not offer to buy another", async () => {
    store.set("sms.account_sid", "AC_test");
    store.set("sms.auth_token", "old-token");
    store.set("sms.phone_number", "+15550001111");
    vi.spyOn(console, "log").mockImplementation(() => {});
    const newAuth = `Basic ${Buffer.from("AC_test:new-token").toString("base64")}`;
    const urls: string[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      urls.push(String(input));
      if (new Headers(init?.headers).get("authorization") !== newAuth) {
        return new Response("Authenticate", { status: 401 });
      }
      return Response.json({ friendly_name: "Test", status: "active" });
    });
    const answers = ["AC_test", "new-token"];
    const question = vi.fn(async () => answers.shift() ?? "");
    const rl = { question } as unknown as Parameters<typeof setupTwilio>[0];

    expect(await setupTwilio(rl, "whatsapp")).toBe(true);

    expect(question).toHaveBeenCalledTimes(2);
    expect(urls.some((u) => u.includes("PhoneNumbers"))).toBe(false);
    expect(store.get("sms.auth_token")).toBe("new-token");
    expect(store.get("sms.phone_number")).toBe("+15550001111");
    expect(store.get("whatsapp.phone_number")).toBe("+15550001111");
  });
});
