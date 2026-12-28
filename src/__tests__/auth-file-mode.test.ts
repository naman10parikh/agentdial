import { afterEach, describe, expect, it, vi } from "vitest";
import { chmodSync, mkdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const modesAfterWrite = vi.hoisted(() => [] as string[]);

// Note who can read the file at the moment it has its text, before anything else runs
vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs/promises")>();
  return {
    ...actual,
    writeFile: async (...args: Parameters<typeof actual.writeFile>) => {
      await actual.writeFile(...args);
      modesAfterWrite.push(mode(String(args[0])));
    },
  };
});

// Write to a temporary folder, never the real ~/.agentdial
vi.mock("../lib/constants.js", async (importOriginal) => {
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const path = await import("node:path");
  return {
    ...(await importOriginal<typeof import("../lib/constants.js")>()),
    CONFIG_DIR: path.join(
      mkdtempSync(path.join(tmpdir(), "agentdial-auth-")),
      ".agentdial",
    ),
  };
});

import { saveAuthSession } from "../lib/auth.js";
import { CONFIG_DIR } from "../lib/constants.js";

const file = join(CONFIG_DIR, "auth.json");
const session = {
  accessToken: "test-token",
  expiresAt: Date.now() + 3_600_000,
  userId: "user_1",
};

function mode(path: string): string {
  return (statSync(path).mode & 0o777).toString(8);
}

afterEach(() => {
  modesAfterWrite.length = 0;
  rmSync(CONFIG_DIR, { recursive: true, force: true });
});

describe("saveAuthSession file mode", () => {
  it("creates auth.json as owner-only, in an owner-only folder", async () => {
    await saveAuthSession(session);
    expect(modesAfterWrite).toEqual(["600"]);
    expect(mode(CONFIG_DIR)).toBe("700");
  });

  it("tightens a file and a folder that others could read before it writes", async () => {
    mkdirSync(CONFIG_DIR);
    chmodSync(CONFIG_DIR, 0o755);
    writeFileSync(file, "{}");
    chmodSync(file, 0o644);
    await saveAuthSession(session);
    expect(modesAfterWrite).toEqual(["600"]);
    expect(mode(CONFIG_DIR)).toBe("700");
  });
});
