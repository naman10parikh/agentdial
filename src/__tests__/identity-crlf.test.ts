import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { parseIdentity } from "../lib/identity.js";
import { extractSystemPrompt } from "../lib/built-in-agent.js";

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "agentdial-crlf-"));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("IDENTITY.md with Windows line endings", () => {
  it("reads the frontmatter and the body", async () => {
    const filePath = join(dir, "IDENTITY.md");
    await writeFile(
      filePath,
      [
        "---",
        "name: spark",
        "tagline: Your AI concierge",
        "---",
        "",
        "## Boundaries",
        "",
        "No financial transactions",
        "",
      ].join("\r\n"),
      "utf-8",
    );

    const identity = await parseIdentity(filePath);
    expect(identity.name).toBe("spark");
    expect(identity.tagline).toBe("Your AI concierge");

    const prompt = await extractSystemPrompt(filePath);
    expect(prompt.startsWith("## Boundaries")).toBe(true);
    expect(prompt).toContain("No financial transactions");
    // Callers update the title with a plain "\n" match
    expect(prompt).not.toContain("\r");
  });
});
