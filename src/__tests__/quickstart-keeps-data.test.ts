import { describe, it, expect, vi } from "vitest";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

// Keep every read and write in a temporary folder, never the real ~/.agentdial
vi.mock("../lib/constants.js", async (importOriginal) => {
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join: joinPath } = await import("node:path");
  const dir = mkdtempSync(joinPath(tmpdir(), "agentdial-quickstart-"));
  return {
    ...(await importOriginal<typeof import("../lib/constants.js")>()),
    CONFIG_DIR: dir,
    CONFIG_FILE: joinPath(dir, "config.json"),
    CREDENTIALS_DIR: joinPath(dir, "credentials"),
  };
});

// Keep every default and decline each channel setup
vi.mock("node:readline/promises", async (importOriginal) => ({
  ...(await importOriginal<typeof import("node:readline/promises")>()),
  createInterface: () => ({
    question: async (prompt: string) => (prompt.includes("Set up") ? "n" : ""),
    close: () => undefined,
  }),
}));

vi.mock("../lib/built-in-agent.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/built-in-agent.js")>()),
  loadAgentConfig: async () => ({
    provider: "anthropic",
    apiKey: "test-key",
    systemPrompt: "",
  }),
  BuiltInAgent: { validateKey: async () => ({ valid: true }) },
}));

vi.mock("../commands/serve.js", () => ({ cmdServe: vi.fn() }));

import { cmdQuickstart } from "../commands/quickstart.js";
import { CONFIG_DIR, CONFIG_FILE } from "../lib/constants.js";
import { loadConfig } from "../lib/config.js";
import { parseIdentity } from "../lib/identity.js";
import { saveCredential } from "../lib/credentials.js";

describe("quickstart on an existing setup", () => {
  it("keeps the saved config, the identity channels and the personality text", async () => {
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    const file = join(CONFIG_DIR, "IDENTITY.md");
    await writeFile(
      file,
      '---\nname: Ava\ntagline: Concierge\nversion: "1.0.0"\nchannels:\n  sms:\n    enabled: true\n    handle: main-line\n---\n\n# Ava\n\n## Boundaries\n\nNever give medical advice.\n',
    );
    await writeFile(
      CONFIG_FILE,
      JSON.stringify({
        gatewayPort: 4000,
        channels: {
          sms: { channel: "sms", enabled: true },
          telegram: { channel: "telegram", enabled: false },
        },
      }),
    );

    await saveCredential("telegram", "bot_token", "test-token");

    await cmdQuickstart({ file });

    const config = await loadConfig();
    expect(config.identityFile).toBe(file);
    expect(config.gatewayPort).toBe(4000);
    expect(config.channels?.sms?.enabled).toBe(true);
    // Quickstart reports it as configured, so the gateway must accept it
    expect(config.channels?.telegram?.enabled).toBe(true);
    expect(await readFile(file, "utf-8")).toContain(
      "Never give medical advice.",
    );
    expect((await parseIdentity(file)).channels?.sms?.handle).toBe("main-line");
  });
});
