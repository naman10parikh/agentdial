import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  home: `${process.env["TMPDIR"] ?? "/tmp"}/agentdial-setup-config-${process.pid}`,
}));

vi.mock("node:os", async (importOriginal) => ({
  ...(await importOriginal<typeof import("node:os")>()),
  homedir: () => state.home,
}));

vi.mock("node:readline/promises", () => ({
  createInterface: () => ({
    question: async (prompt: string) => {
      if (prompt.startsWith("  >")) return "2";
      return /\(y\/n\)/i.test(prompt) ? "n" : "";
    },
    close: () => undefined,
  }),
}));

import { cmdSetup } from "../commands/setup.js";

describe("setup: config.json", () => {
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
      vi.fn(async () => {
        throw new Error("no network in tests");
      }),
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

  it("keeps saved settings and marks the live channels as enabled", async () => {
    const configFile = join(state.home, ".agentdial", "config.json");
    writeFileSync(
      configFile,
      JSON.stringify({
        gatewayPort: 8080,
        logLevel: "debug",
        channels: { email: { channel: "email", enabled: false } },
      }),
    );
    writeFileSync(
      join(state.home, ".agentdial", "credentials", "discord.json"),
      JSON.stringify({ bot_token: "fake" }),
    );

    await cmdSetup({ file: join(state.home, "IDENTITY.md") });

    const config = JSON.parse(readFileSync(configFile, "utf-8"));
    expect(config.gatewayPort).toBe(8080);
    expect(config.logLevel).toBe("debug");
    expect(config.channels.email.enabled).toBe(false);
    expect(config.channels.discord.enabled).toBe(true);
  });
});
