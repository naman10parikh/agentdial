import { describe, it, expect, vi, afterEach } from "vitest";
import { existsSync } from "node:fs";
import { rm } from "node:fs/promises";
import { join } from "node:path";

// Keep the real ~/.agentdial out of the test
vi.mock("../lib/constants.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/constants.js")>();
  const path = await import("node:path");
  const { tmpdir } = await import("node:os");
  const { randomUUID } = await import("node:crypto");
  const dir = path.join(tmpdir(), `agentdial-state-${randomUUID()}`);
  return {
    ...actual,
    CONFIG_DIR: dir,
    CREDENTIALS_DIR: path.join(dir, "credentials"),
  };
});

// A callback that carries a code but no state
vi.mock("../lib/oauth-server.js", () => ({
  startOAuthFlow: async () => ({ code: "foreign-code", state: undefined }),
}));

import { CONFIG_DIR } from "../lib/constants.js";
import { login } from "../lib/auth.js";

afterEach(async () => {
  vi.restoreAllMocks();
  await rm(CONFIG_DIR, { recursive: true, force: true });
});

describe("login state check", () => {
  it("rejects a callback with no state and saves no session", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
      Response.json({
        access_token: "foreign-token",
        expires_in: 3600,
        token_type: "Bearer",
        sub: "foreign-user",
      }),
    );

    await expect(login()).rejects.toThrow("state mismatch");
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(existsSync(join(CONFIG_DIR, "auth.json"))).toBe(false);
  });
});
