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

describe("autoProvision run twice at once", () => {
  it("buys one phone number", async () => {
    let accounts = 0;
    let bought = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string) => {
        const url = String(input);
        if (url.includes("/AvailablePhoneNumbers/")) {
          return new Response(
            JSON.stringify({
              available_phone_numbers: [{ phone_number: "+15550000001" }],
            }),
          );
        }
        if (url.includes("/IncomingPhoneNumbers.json")) {
          bought++;
          return new Response(
            JSON.stringify({ phone_number: "+15550000001", sid: "PN1" }),
          );
        }
        accounts++;
        return new Response(
          JSON.stringify({
            sid: `ACsub${String(accounts)}`,
            auth_token: "sub-token",
            friendly_name: "agentdial-test",
            status: "active",
            owner_account_sid: "ACmaster",
          }),
        );
      }),
    );
    const options = {
      userName: "test",
      agentName: "Spark",
      twilioMasterSid: "ACmaster",
      twilioMasterToken: "master-token",
      skipEmail: true,
    };

    const results = await Promise.all([
      autoProvision(options),
      autoProvision(options),
    ]);

    expect(accounts).toBe(1);
    expect(bought).toBe(1);
    expect(results.filter((r) => r.phone?.ok)).toHaveLength(1);
  });
});
