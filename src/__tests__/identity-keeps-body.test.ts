import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { parseIdentity, writeIdentity } from "../lib/identity.js";

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "agentdial-identity-"));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("writeIdentity over a file whose frontmatter does not validate", () => {
  it.each(["version: 1.0", "channels:\n  teams:\n    enabled: true"])(
    "keeps the written body (%s)",
    async (line) => {
      const file = join(dir, "IDENTITY.md");
      await writeFile(
        file,
        `---\nname: spark\n${line}\n---\n\n# spark\n\n## Boundaries\n\n- Never promise a refund\n`,
        "utf-8",
      );
      await expect(parseIdentity(file)).rejects.toThrow();

      // setup and quickstart pass no body when the parse failed
      await writeIdentity(file, { name: "spark", version: "1.0.0" });

      const raw = await readFile(file, "utf-8");
      expect(raw).toContain("- Never promise a refund");
      expect((await parseIdentity(file)).name).toBe("spark");
    },
  );
});
