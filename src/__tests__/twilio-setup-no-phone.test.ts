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

describe("setupTwilio without a phone number", () => {
  it("does not report success when no number was bought or entered", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(globalThis, "fetch").mockImplementation(
      async () =>
        new Response(
          JSON.stringify({ friendly_name: "Test", status: "active" }),
          { status: 200 },
        ),
    );
    // SID, auth token, decline the purchase, no phone number
    const answers = ["AC_test", "test-token", "n", ""];
    const rl = {
      question: vi.fn(async () => answers.shift() ?? ""),
    } as unknown as Parameters<typeof setupTwilio>[0];

    expect(await setupTwilio(rl, "sms")).toBe(false);

    expect(answers).toHaveLength(0);
    expect(store.get("sms.account_sid")).toBe("AC_test");
    expect(store.has("sms.phone_number")).toBe(false);
  });
});
