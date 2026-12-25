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

describe("setupTwilio after buying a number", () => {
  it("does not say it enabled channels that it only saved a number for", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/AvailablePhoneNumbers/")) {
        return Response.json({
          available_phone_numbers: [
            {
              phone_number: "+15550001111",
              friendly_name: "Test",
              capabilities: { voice: true, SMS: true, MMS: false, fax: false },
            },
          ],
        });
      }
      if (url.endsWith("/IncomingPhoneNumbers.json")) {
        return Response.json({ phone_number: "+15550001111", sid: "PN_test" });
      }
      return Response.json({ friendly_name: "Test", status: "active" });
    });
    // SID, auth token, buy a number, pick the first
    const answers = ["AC_test", "test-token", "y", "1"];
    const rl = {
      question: vi.fn(async () => answers.shift() ?? ""),
    } as unknown as Parameters<typeof setupTwilio>[0];

    expect(await setupTwilio(rl, "sms")).toBe(true);

    expect(store.get("voice.phone_number")).toBe("+15550001111");
    const printed = log.mock.calls.flat().join("\n");
    expect(printed).not.toContain("channels enabled");
    expect(printed).toContain("A channel you removed stays off");
  });
});
