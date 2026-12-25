import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { login } = vi.hoisted(() => ({ login: vi.fn() }));
vi.mock("../lib/auth.js", () => ({
  login,
  loadAuthSession: vi.fn(async () => null),
  clearAuthSession: vi.fn(),
  isAuthenticated: vi.fn(async () => false),
  autoProvision: vi.fn(async () => ({ channels: [] })),
}));

import { cmdLogin } from "../commands/login.js";

describe("login exit code", () => {
  const before = process.exitCode;

  beforeEach(() => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    process.exitCode = undefined;
  });

  afterEach(() => {
    process.exitCode = before;
    vi.restoreAllMocks();
  });

  /** Log in, then clear the exit code so it cannot leak into the test runner. */
  async function exitCodeOf(): Promise<unknown> {
    await cmdLogin({ skipProvision: true });
    const code = process.exitCode;
    process.exitCode = undefined;
    return code;
  }

  it("is 1 when the login times out or fails", async () => {
    login.mockRejectedValueOnce(new Error("OAuth flow timed out after 120s."));
    expect(await exitCodeOf()).toBe(1);
    login.mockRejectedValueOnce(new Error("Token exchange failed (400)"));
    expect(await exitCodeOf()).toBe(1);
  });

  it("stays 0 when the login works", async () => {
    login.mockResolvedValueOnce({
      accessToken: "test-token",
      expiresAt: Date.now() + 3_600_000,
      userId: "user_1",
    });
    expect(await exitCodeOf()).toBeUndefined();
  });
});
