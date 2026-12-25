import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const store = vi.hoisted(() => ({ creds: {} as Record<string, string> }));

vi.mock("../lib/credentials.js", () => ({
  getCredential: vi.fn(
    async (channel: string, key: string) => store.creds[`${channel}.${key}`],
  ),
  saveCredential: vi.fn(),
  listCredentials: vi.fn(async () => []),
  listConfiguredChannels: vi.fn(async () => []),
}));

import { twilioSmsRecipe } from "../recipes/twilio-sms.js";
import { voiceRecipe } from "../recipes/voice.js";

describe("Twilio recipe verify and the phone number", () => {
  beforeEach(() => {
    store.creds = {
      "sms.account_sid": "test-sid",
      "sms.auth_token": "test-token",
      "voice.account_sid": "test-sid",
      "voice.auth_token": "test-token",
    };
    vi.spyOn(globalThis, "fetch").mockImplementation(
      async () =>
        new Response(
          JSON.stringify({ friendly_name: "Acme", status: "active" }),
        ),
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each([twilioSmsRecipe, voiceRecipe])(
    "$channel is not ok when no number is saved",
    async (recipe) => {
      const result = await recipe.verify();

      expect(result.ok).toBe(false);
      expect(result.error).toContain("phone_number");
    },
  );

  it.each([twilioSmsRecipe, voiceRecipe])(
    "$channel is ok on the saved SMS number",
    async (recipe) => {
      store.creds["sms.phone_number"] = "+15550001111";

      const result = await recipe.verify();

      expect(result.ok).toBe(true);
      expect(result.details).toContain("+15550001111");
    },
  );
});
