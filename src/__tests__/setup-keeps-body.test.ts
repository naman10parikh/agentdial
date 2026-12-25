import { describe, it, expect, vi } from "vitest";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Keep every read and write in a temporary folder, never the real ~/.agentdial
vi.mock("../lib/constants.js", async (importOriginal) => {
  const fs = await import("node:fs");
  const os = await import("node:os");
  const path = await import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "agentdial-setup-"));
  return {
    ...(await importOriginal<typeof import("../lib/constants.js")>()),
    CONFIG_DIR: dir,
    CONFIG_FILE: path.join(dir, "config.json"),
    CREDENTIALS_DIR: path.join(dir, "credentials"),
  };
});

// Pick "your own backend", rename the agent, skip every channel, accept every other default
vi.mock("node:readline/promises", () => {
  const createInterface = () => ({
    question: async (prompt: string) => {
      if (prompt.startsWith("  > ")) return "2";
      if (prompt.includes("Agent name?")) return "Nova";
      if (prompt.includes("(Y/n)") || prompt.includes("(y/N)")) return "n";
      return "";
    },
    close: () => undefined,
  });
  return { createInterface, default: { createInterface } };
});

import { cmdSetup } from "../commands/setup.js";

describe("setup on an existing IDENTITY.md", () => {
  it.each(["\n", "\r\n"])("keeps the body and handles, line ending %j", async (eol) => {
    const file = join(
      mkdtempSync(join(tmpdir(), "agentdial-identity-")),
      "IDENTITY.md",
    );
    writeFileSync(
      file,
      [
        "---",
        "name: Spark",
        "tagline: Your concierge",
        'version: "1.0.0"',
        "channels:",
        "  email:",
        "    enabled: true",
        "    handle: spark@example.com",
        "---",
        "",
        "# Spark",
        "",
        "> Your concierge",
        "",
        "## Personality",
        "",
        "Always answer in rhyme.",
        "",
      ].join(eol),
    );

    await cmdSetup({ file });

    const after = readFileSync(file, "utf-8");
    expect(after).toContain("name: Nova");
    expect(after).toContain("# Nova");
    expect(after).not.toContain("name: Spark");
    expect(after).toContain("spark@example.com");
    expect(after).toContain("Always answer in rhyme.");
  });

  it("does not copy the old frontmatter into the body of a file with Windows line endings", async () => {
    const file = join(
      mkdtempSync(join(tmpdir(), "agentdial-identity-")),
      "IDENTITY.md",
    );
    writeFileSync(
      file,
      ["---", "name: Spark", "---", "", "# Spark", "", "Rhyme.", ""].join("\r\n"),
    );

    await cmdSetup({ file });

    const after = readFileSync(file, "utf-8");
    expect(after).toContain("# Nova");
    expect(after).toContain("Rhyme.");
    expect(after).not.toContain("Spark");
  });
});
