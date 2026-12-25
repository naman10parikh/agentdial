import { afterEach, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  creds: {} as Record<string, Record<string, string>>,
  config: {} as Record<string, unknown>,
  answers: [] as string[],
  prompts: [] as string[],
}));

vi.mock("node:readline/promises", () => {
  const createInterface = () => ({
    question: async (prompt: string) => {
      state.prompts.push(prompt);
      return state.answers.shift() ?? "";
    },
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

it("voice setup never prints a saved provider key, and Enter keeps it", async () => {
  const lines: string[] = [];
  vi.spyOn(console, "log").mockImplementation((line?: unknown) => {
    lines.push(String(line ?? ""));
  });
  vi.spyOn(globalThis, "fetch").mockImplementation(
    async () => new Response(JSON.stringify({ status: "active" })),
  );
  state.creds = {
    voice: {
      account_sid: "ACtest",
      auth_token: "token",
      phone_number: "+15550001111",
      voice_provider: "openai-realtime",
      openai_api_key: "fake-saved-value",
    },
  };
  state.answers = ["", ""];

  await cmdVoiceSetup();

  expect(state.prompts.some((p) => p.includes("openai_api_key"))).toBe(true);
  expect([...state.prompts, ...lines].join("\n")).not.toContain(
    "fake-saved-value",
  );
  expect(state.creds["voice"]?.["openai_api_key"]).toBe("fake-saved-value");
});
