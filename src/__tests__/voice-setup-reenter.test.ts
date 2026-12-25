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

it("voice setup asks again when Twilio refuses the saved credentials", async () => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(globalThis, "fetch").mockImplementation(
    async () => new Response("Authenticate", { status: 401 }),
  );
  state.creds = {
    voice: {
      account_sid: "ACtest",
      auth_token: "wrong-token",
      phone_number: "+15550001111",
    },
  };
  state.answers = ["ACtest", "right-token", "+15550001111", "1", "key"];

  await cmdVoiceSetup();

  expect(state.creds["voice"]?.["auth_token"]).toBe("right-token");
  expect(state.creds["voice"]?.["voice_provider"]).toBe("openai-realtime");
});

it.each([
  ["cannot be reached", async () => Promise.reject(new Error("fetch failed"))],
  [
    "is rate limiting",
    async () => new Response("Too Many Requests", { status: 429 }),
  ],
])(
  "voice setup keeps the saved credentials when Twilio %s",
  async (_name, reply) => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(globalThis, "fetch").mockImplementation(reply);
    state.creds = {
      voice: {
        account_sid: "ACtest",
        auth_token: "saved-token",
        phone_number: "+15550001111",
      },
    };
    state.answers = ["1", "key"];

    await cmdVoiceSetup();

    expect(state.creds["voice"]?.["auth_token"]).toBe("saved-token");
    expect(state.creds["voice"]?.["voice_provider"]).toBe("openai-realtime");
  },
);
