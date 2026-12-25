import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const store = vi.hoisted(() => ({ creds: {} as Record<string, string> }));

vi.mock("../lib/credentials.js", () => ({
  getCredential: vi.fn(
    async (channel: string, key: string) => store.creds[`${channel}.${key}`],
  ),
  saveCredential: vi.fn(async (channel: string, key: string, value: string) => {
    store.creds[`${channel}.${key}`] = value;
  }),
  listCredentials: vi.fn(async () => ["account_sid", "auth_token"]),
  listConfiguredChannels: vi.fn(async () => ["sms"]),
}));

import { runRecipe } from "../recipes/index.js";

function mockAccount(numbers: string[]): void {
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = new URL(String(input));
    if (!url.pathname.endsWith("/IncomingPhoneNumbers.json")) {
      return new Response(JSON.stringify({ status: "active" }));
    }
    const wanted = url.searchParams.get("PhoneNumber");
    return new Response(
      JSON.stringify({
        incoming_phone_numbers: numbers
          .filter((n) => !wanted || n === wanted)
          .map((n) => ({
            phone_number: n,
            capabilities: { voice: true, sms: true },
          })),
      }),
    );
  });
}

describe("sms recipe after the Twilio account changed", () => {
  beforeEach(() => {
    store.creds = {
      "sms.account_sid": "new-test-sid",
      "sms.auth_token": "new-test-token",
      "sms.phone_number": "+15550001111", // from the old account
    };
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("replaces a number the account does not hold", async () => {
    mockAccount(["+15550002222"]);

    const result = await runRecipe("sms");

    expect(store.creds["sms.phone_number"]).toBe("+15550002222");
    expect(result.errors).toEqual([]);
    expect(result.verified?.ok).toBe(true);
  });

  it("is not verified when the account has no number", async () => {
    mockAccount([]);

    const result = await runRecipe("sms");

    expect(result.errors).toHaveLength(1);
    expect(result.verified?.ok).toBe(false);
  });

  it("keeps a number the account holds", async () => {
    mockAccount(["+15550002222", "+15550001111"]);

    const result = await runRecipe("sms");

    expect(store.creds["sms.phone_number"]).toBe("+15550001111");
    expect(result.verified?.ok).toBe(true);
  });
});
