import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { rm } from "node:fs/promises";

// Keep the real ~/.agentdial out of the test
vi.mock("../lib/constants.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/constants.js")>();
  const { join } = await import("node:path");
  const { tmpdir } = await import("node:os");
  const { randomUUID } = await import("node:crypto");
  const dir = join(tmpdir(), `agentdial-voice-${randomUUID()}`);
  return {
    ...actual,
    CONFIG_DIR: dir,
    CONFIG_FILE: join(dir, "config.json"),
    CREDENTIALS_DIR: join(dir, "credentials"),
  };
});

// The user presses Enter at every prompt
vi.mock("node:readline/promises", () => {
  const createInterface = () => ({
    question: async () => "",
    close: () => undefined,
  });
  return { createInterface, default: { createInterface } };
});

import { CONFIG_DIR } from "../lib/constants.js";
import { getCredential, saveCredential } from "../lib/credentials.js";
import { cmdVoiceSetup, cmdVoiceTest } from "../commands/voice.js";

let printed: string[] = [];

beforeEach(async () => {
  printed = [];
  vi.spyOn(console, "log").mockImplementation((...args: unknown[]) => {
    printed.push(args.join(" "));
  });
  vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
    Response.json({ friendly_name: "test", status: "active" }),
  );
  await saveCredential("sms", "account_sid", "AC_sms_test");
  await saveCredential("sms", "auth_token", "sms-token-test");
  await saveCredential("sms", "phone_number", "+15550001111");
});

afterEach(async () => {
  vi.restoreAllMocks();
  await rm(CONFIG_DIR, { recursive: true, force: true });
});

describe("voice commands with Twilio saved only for SMS", () => {
  it("voice test checks the SMS account and number, as the adapter does", async () => {
    await cmdVoiceTest({});

    const output = printed.join("\n");
    expect(output).not.toContain("Voice not configured");
    expect(output).toContain("Twilio credentials valid");
    expect(output).toContain("+15550001111");
    expect(String(vi.mocked(fetch).mock.calls[0]?.[0])).toContain(
      "AC_sms_test",
    );
  });

  it("voice setup reuses the SMS credentials instead of asking again", async () => {
    await cmdVoiceSetup();

    expect(await getCredential("voice", "account_sid")).toBe("AC_sms_test");
    expect(await getCredential("voice", "auth_token")).toBe("sms-token-test");
    expect(await getCredential("voice", "phone_number")).toBe("+15550001111");
  });

  it("voice setup does not save the SMS number with a different voice account", async () => {
    await saveCredential("voice", "account_sid", "AC_voice_test");
    await saveCredential("voice", "auth_token", "voice-token-test");

    await cmdVoiceSetup();

    expect(await getCredential("voice", "account_sid")).toBe("AC_voice_test");
    expect(await getCredential("voice", "phone_number")).toBeUndefined();
  });
});
