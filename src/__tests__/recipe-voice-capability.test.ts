import { describe, it, expect, vi, afterEach } from "vitest";

vi.mock("../lib/credentials.js", () => ({
  getCredential: vi.fn(async (_channel: string, key: string) =>
    key === "phone_number" ? "+15550001111" : `test-${key}`,
  ),
  saveCredential: vi.fn(async () => undefined),
  listCredentials: vi.fn(async () => ["account_sid", "auth_token"]),
  listConfiguredChannels: vi.fn(async () => ["voice"]),
}));

import { runRecipe } from "../recipes/index.js";

function mockNumber(voice: boolean): void {
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) =>
    String(input).includes("/IncomingPhoneNumbers.json")
      ? new Response(
          JSON.stringify({
            incoming_phone_numbers: [
              {
                phone_number: "+15550001111",
                capabilities: { voice, sms: true },
              },
            ],
          }),
        )
      : new Response(JSON.stringify({ status: "active" })),
  );
}

describe("voice recipe and the number's voice capability", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("fails the step and the check on an SMS-only number", async () => {
    mockNumber(false);

    const result = await runRecipe("voice");

    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toContain("cannot take calls");
    expect(result.verified?.ok).toBe(false);
  });

  it("passes a number that can take calls", async () => {
    mockNumber(true);

    const result = await runRecipe("voice");

    expect(result.errors).toEqual([]);
    expect(result.verified?.ok).toBe(true);
  });
});
