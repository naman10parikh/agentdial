import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  home: `${process.env["TMPDIR"] ?? "/tmp"}/agentdial-setup-twilio-${process.pid}`,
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

describe("setup: a Twilio account with no phone number", () => {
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
    vi.spyOn(process, "cwd").mockReturnValue(state.home);
    mkdirSync(join(state.home, ".agentdial", "credentials"), {
      recursive: true,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(state.home, { recursive: true, force: true });
  });

  it("does not call SMS, WhatsApp and Voice live", async () => {
    writeFileSync(
      join(state.home, ".agentdial", "credentials", "sms.json"),
      JSON.stringify({ account_sid: "fake", auth_token: "fake" }),
    );
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const identityFile = join(state.home, "IDENTITY.md");

    await cmdSetup({ file: identityFile });

    const output = log.mock.calls.map((call) => String(call[0])).join("\n");
    expect(output).toContain("0 channels live");
    const identity = readFileSync(identityFile, "utf-8");
    expect(identity).not.toContain("sms:");
    expect(identity).not.toContain("whatsapp:");
    expect(identity).not.toContain("voice:");
  });
});
