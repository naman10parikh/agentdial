import { describe, it, expect, vi, afterEach } from "vitest";

vi.mock("../lib/credentials.js", () => ({
  getCredential: vi.fn(async () => undefined),
  saveCredential: vi.fn(),
}));

import { VapiVoiceAdapter } from "../adapters/voice-vapi.js";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("VapiVoiceAdapter assistant model", () => {
  it("creates the assistant on a live Claude model that Vapi lists", async () => {
    const models: unknown[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      if (String(input).endsWith("/phone-number")) {
        return Response.json({ id: "pn_test", number: "+15550001111" });
      }
      const assistant = JSON.parse(String(init?.body)) as { model: unknown };
      models.push(assistant.model);
      return Response.json({ id: "as_test" });
    });

    await new VapiVoiceAdapter().provision({
      serverUrl: "https://example.com/webhook/voice",
    });

    expect(models).toEqual([
      { provider: "anthropic", model: "claude-sonnet-5-5" },
    ]);
  });
});
