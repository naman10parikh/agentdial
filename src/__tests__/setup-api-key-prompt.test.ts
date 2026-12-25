import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  home: `${process.env["TMPDIR"] ?? "/tmp"}/agentdial-setup-key-${process.pid}`,
  prompts: [] as string[],
  menuAnswers: [] as string[],
}));

vi.mock("node:os", async (importOriginal) => ({
  ...(await importOriginal<typeof import("node:os")>()),
  homedir: () => state.home,
}));

vi.mock("node:readline/promises", () => ({
  createInterface: () => ({
    question: async (prompt: string) => {
      state.prompts.push(prompt);
      if (prompt.startsWith("  >")) return state.menuAnswers.shift() ?? "";
      return /\(y\/n\)/i.test(prompt) ? "n" : "";
    },
    close: () => undefined,
  }),
}));

import { cmdSetup } from "../commands/setup.js";

const SAVED_KEY = "saved-anthropic-key-for-test";
const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));

describe("setup: the model API key prompt", () => {
  beforeEach(() => {
    for (const name of [
      "ANTHROPIC_API_KEY",
      "OPENAI_API_KEY",
      "TWILIO_ACCOUNT_SID",
      "TELEGRAM_BOT_TOKEN",
      "DISCORD_BOT_TOKEN",
      "SLACK_BOT_TOKEN",
      "SENDGRID_API_KEY",
    ]) {
      delete process.env[name];
    }
    state.prompts.length = 0;
    fetchMock.mockClear();
    vi.stubGlobal("fetch", fetchMock);
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    vi.spyOn(process, "cwd").mockReturnValue(state.home);
    mkdirSync(join(state.home, ".agentdial"), { recursive: true });
    writeFileSync(
      join(state.home, ".agentdial", "agent.json"),
      JSON.stringify({ provider: "anthropic", apiKey: SAVED_KEY }),
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    rmSync(state.home, { recursive: true, force: true });
  });

  it("keeps the saved key on Enter without printing it", async () => {
    state.menuAnswers = ["1", "1"];
    await cmdSetup({ file: join(state.home, "IDENTITY.md") });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(fetchMock.mock.calls)).toContain(SAVED_KEY);
    expect(state.prompts.join("\n")).not.toContain(SAVED_KEY);
  });

  it("does not send a saved Anthropic key to OpenAI", async () => {
    state.menuAnswers = ["1", "2"];
    await cmdSetup({ file: join(state.home, "IDENTITY.md") });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
