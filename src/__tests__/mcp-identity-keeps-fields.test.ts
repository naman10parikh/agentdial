import { describe, it, expect, vi } from "vitest";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

// Keep every read and write in a temporary folder, never the real ~/.agentdial
vi.mock("../lib/constants.js", async (importOriginal) => {
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = mkdtempSync(join(tmpdir(), "agentdial-mcp-identity-"));
  return {
    ...(await importOriginal<typeof import("../lib/constants.js")>()),
    CONFIG_DIR: dir,
    CONFIG_FILE: join(dir, "config.json"),
    CREDENTIALS_DIR: join(dir, "credentials"),
  };
});

import { handleToolCall } from "../commands/mcp-serve.js";
import { updateConfig } from "../lib/config.js";
import { CONFIG_DIR } from "../lib/constants.js";

describe("identity_setup on an existing file", () => {
  it("keeps the gateway section that PROTOCOL.md defines", async () => {
    const identityFile = join(CONFIG_DIR, "IDENTITY.md");
    await updateConfig({ identityFile });
    await writeFile(
      identityFile,
      "---\nname: spark\ntagline: Old\nversion: 1.0.0\ngateway:\n  port: 8080\n  format: aip-v1\n---\n\n# spark\n\n> Old\n",
      "utf-8",
    );

    await handleToolCall("identity_setup", { name: "spark", tagline: "New" });

    const saved = await readFile(identityFile, "utf-8");
    expect(saved).toContain("tagline: New");
    expect(saved).toContain("port: 8080");
    expect(saved).toContain("format: aip-v1");
  });
});
