import { describe, it, expect, vi, afterEach } from "vitest";

vi.mock("../lib/credentials.js", () => ({
  getCredential: vi.fn(async (_channel: string, key: string) =>
    key === "phone_number" ? undefined : `test-${key}`,
  ),
  saveCredential: vi.fn(async () => undefined),
  listCredentials: vi.fn(async () => []),
  listConfiguredChannels: vi.fn(async () => []),
}));

import { saveCredential } from "../lib/credentials.js";
import { twilioSmsRecipe } from "../recipes/twilio-sms.js";

describe("sms recipe number step", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("skips a voice-only number and saves the one that can do SMS", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          incoming_phone_numbers: [
            {
              phone_number: "+15550001111",
              capabilities: { voice: true, sms: false },
            },
            {
              phone_number: "+15550002222",
              capabilities: { voice: true, sms: true },
            },
          ],
        }),
      ),
    );
    const step = twilioSmsRecipe.steps.find((s) =>
      s.instruction.startsWith("Buy a phone number"),
    );

    await step!.action!();

    expect(saveCredential).toHaveBeenCalledTimes(1);
    expect(saveCredential).toHaveBeenCalledWith(
      "sms",
      "phone_number",
      "+15550002222",
    );
  });
});
