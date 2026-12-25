import { describe, it, expect, vi } from "vitest";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

// Keep every read and write in a temporary folder, never the real ~/.agentdial
vi.mock("../lib/constants.js", async (importOriginal) => {
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join: joinPath } = await import("node:path");
  const dir = mkdtempSync(joinPath(tmpdir(), "agentdial-identity-"));
  return {
    ...(await importOriginal<typeof import("../lib/constants.js")>()),
    CONFIG_DIR: dir,
    CONFIG_FILE: joinPath(dir, "config.json"),
    CREDENTIALS_DIR: joinPath(dir, "credentials"),
  };
});

import { handleToolCall } from "../commands/mcp-serve.js";
import { CONFIG_DIR, CONFIG_FILE } from "../lib/constants.js";
import { parseIdentity } from "../lib/identity.js";

describe("identity_setup on an existing identity", () => {
  it("renames the agent and keeps everything the caller did not send", async () => {
    const file = join(CONFIG_DIR, "IDENTITY.md");
    await writeFile(CONFIG_FILE, JSON.stringify({ identityFile: file }));
    await writeFile(
      file,
      '---\nname: Ava\ntagline: Concierge\nversion: "2.1.0"\nchannels:\n  telegram:\n    enabled: true\n---\n\n# Ava\n\n## Boundaries\n\nNever give medical advice.\n',
    );

    await handleToolCall("identity_setup", { name: "Nova" });

    const identity = await parseIdentity(file);
    expect(identity.name).toBe("Nova");
    expect(identity.tagline).toBe("Concierge");
    expect(identity.version).toBe("2.1.0");
    expect(identity.channels?.telegram?.enabled).toBe(true);
    const raw = await readFile(file, "utf-8");
    expect(raw).toContain("# Nova\n");
    expect(raw).toContain("Never give medical advice.");
  });
});
