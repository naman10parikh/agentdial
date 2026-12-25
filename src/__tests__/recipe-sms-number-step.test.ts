import { describe, it, expect, vi, afterEach } from "vitest";

vi.mock("../lib/credentials.js", () => ({
  getCredential: vi.fn(async (_channel: string, key: string) =>
    key === "phone_number" ? undefined : `test-${key}`,
  ),
  saveCredential: vi.fn(async () => undefined),
  listCredentials: vi.fn(async () => ["account_sid", "auth_token"]),
  listConfiguredChannels: vi.fn(async () => ["sms"]),
}));

// runRecipe reads the config; keep it away from the real ~/.agentdial
vi.mock("../lib/config.js", () => ({
  loadConfig: vi.fn(async () => ({ gatewayPort: 3141 })),
}));

import { runRecipe } from "../recipes/index.js";

function mockTwilio(status: number, listBody: unknown): void {
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) =>
    String(input).includes("/IncomingPhoneNumbers.json")
      ? new Response(JSON.stringify(listBody), { status })
      : new Response(JSON.stringify({ status: "active" })),
  );
}

describe("sms recipe number step failures", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("reports the step as failed when Twilio returns an error", async () => {
    mockTwilio(503, { code: 20503, message: "Service unavailable" });

    const result = await runRecipe("sms");

    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toContain("503");
    expect(result.completedSteps).toBe(2);
  });

  it("reports the step as failed when the account has no number", async () => {
    mockTwilio(200, { incoming_phone_numbers: [] });

    const result = await runRecipe("sms");

    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toContain("No SMS number");
    expect(result.completedSteps).toBe(2);
  });
});
