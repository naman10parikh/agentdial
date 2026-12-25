import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const store = vi.hoisted(() => new Map<string, string>());

vi.mock("../lib/credentials.js", () => ({
  getCredential: vi.fn(async (channel: string, key: string) =>
    store.get(`${channel}.${key}`),
  ),
}));

import { VoiceAdapter } from "../adapters/voice.js";

beforeEach(() => {
  store.clear();
  store.set("voice.account_sid", "AC_test");
  store.set("voice.auth_token", "test-token");
  store.set("voice.phone_number", "+15550001111");
  vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
    Response.json({ status: "active" }),
  );
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("VoiceAdapter.test()", () => {
  it("passes with valid Twilio credentials when no voice provider was chosen", async () => {
    const adapter = new VoiceAdapter();
    await adapter.setup({ channel: "voice", enabled: true });
    expect(await adapter.test()).toEqual({ ok: true });
  });

  it("still fails when the chosen provider has no key", async () => {
    store.set("voice.voice_provider", "elevenlabs");
    const adapter = new VoiceAdapter();
    await adapter.setup({ channel: "voice", enabled: true });
    const result = await adapter.test();
    expect(result.ok).toBe(false);
    expect(result.error).toContain("elevenlabs_api_key");
  });
});
