import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  home: `${process.env["TMPDIR"] ?? "/tmp"}/agentdial-setup-telegram-${process.pid}`,
  prompts: [] as string[],
}));

vi.mock("node:os", async (importOriginal) => ({
  ...(await importOriginal<typeof import("node:os")>()),
  homedir: () => state.home,
}));

vi.mock("node:readline/promises", () => ({
  createInterface: () => ({
    question: async (prompt: string) => {
      state.prompts.push(prompt);
      if (prompt.startsWith("  >")) return "2";
      return /\(y\/n\)/i.test(prompt) ? "n" : "";
    },
    close: () => undefined,
  }),
}));

import { cmdSetup } from "../commands/setup.js";

describe("setup: a saved Telegram token that Telegram refuses", () => {
  beforeEach(() => {
    for (const name of [
      "TWILIO_ACCOUNT_SID",
      "TELEGRAM_BOT_TOKEN",
      "DISCORD_BOT_TOKEN",
      "SLACK_BOT_TOKEN",
      "SENDGRID_API_KEY",
    ]) {
      delete process.env[name];
    }
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("{}", { status: 401 })),
    );
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    vi.spyOn(process, "cwd").mockReturnValue(state.home);
    mkdirSync(join(state.home, ".agentdial", "credentials"), {
      recursive: true,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    rmSync(state.home, { recursive: true, force: true });
  });

  it("offers a new bot and does not call the channel live", async () => {
    writeFileSync(
      join(state.home, ".agentdial", "credentials", "telegram.json"),
      JSON.stringify({ bot_token: "revoked" }),
    );
    const identityFile = join(state.home, "IDENTITY.md");

    await cmdSetup({ file: identityFile });

    expect(state.prompts.join("\n")).toContain("Set up a Telegram bot?");
    expect(readFileSync(identityFile, "utf-8")).not.toContain("telegram:");
  });
});
