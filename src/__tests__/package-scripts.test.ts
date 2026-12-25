import { describe, it, expect } from "vitest";
import { readFile } from "node:fs/promises";

describe("package.json scripts", () => {
  it("use npm, as CI and the lockfile do", async () => {
    const raw = await readFile(
      new URL("../../package.json", import.meta.url),
      "utf-8",
    );
    const { scripts } = JSON.parse(raw) as { scripts: Record<string, string> };

    expect(scripts.prepublishOnly).toBe("npm run build && npm test");
    for (const command of Object.values(scripts)) {
      expect(command).not.toMatch(/\b(pnpm|yarn)\b/);
    }
  });
});
