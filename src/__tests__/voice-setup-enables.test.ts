import { afterEach, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  creds: {} as Record<string, Record<string, string>>,
  config: {} as Record<string, unknown>,
  answers: [] as string[],
}));

vi.mock("node:readline/promises", () => {
  const createInterface = () => ({
    question: async () => state.answers.shift() ?? "",
    close: () => {},
  });
  return { createInterface, default: { createInterface } };
});

vi.mock("../lib/credentials.js", () => ({
  getCredential: async (ch: string, key: string) => state.creds[ch]?.[key],
  saveCredential: async (ch: string, key: string, value: string) => {
    state.creds[ch] = { ...state.creds[ch], [key]: value };
  },
  listCredentials: async (ch: string) => Object.keys(state.creds[ch] ?? {}),
}));

vi.mock("../lib/config.js", () => ({
  loadConfig: async () => state.config,
  updateConfig: async (updates: Record<string, unknown>) => {
    state.config = { ...state.config, ...updates };
    return state.config;
  },
}));

import { cmdVoiceSetup } from "../commands/voice.js";

afterEach(() => {
  vi.restoreAllMocks();
});

it("voice setup turns a removed voice channel back on and keeps the others", async () => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(globalThis, "fetch").mockImplementation(
    async () => new Response(JSON.stringify({ status: "active" })),
  );
  state.config = {
    channels: {
      voice: { channel: "voice", enabled: false },
      sms: { channel: "sms", enabled: false },
    },
  };
  state.creds = {
    voice: {
      account_sid: "ACtest",
      auth_token: "token",
      phone_number: "+15550001111",
    },
  };
  state.answers = ["1", "provider-key"];

  await cmdVoiceSetup();

  expect(state.config).toEqual({
    channels: {
      voice: { channel: "voice", enabled: true },
      sms: { channel: "sms", enabled: false },
    },
  });
});
