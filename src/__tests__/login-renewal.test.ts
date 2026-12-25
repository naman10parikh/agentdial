import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const renewed = {
  accessToken: "test-token",
  expiresAt: Date.now() + 3_600_000,
  userId: "user_1",
  name: "Test User",
};

vi.mock("../lib/auth.js", () => ({
  login: vi.fn(async () => renewed),
  loadAuthSession: vi.fn(async () => null),
  clearAuthSession: vi.fn(),
  isAuthenticated: vi.fn(async () => true),
  autoProvision: vi.fn(async () => ({ channels: [] })),
}));

import { cmdLogin } from "../commands/login.js";
import { autoProvision, loadAuthSession } from "../lib/auth.js";

describe("login auto-provision", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    vi.stubEnv("TWILIO_MASTER_SID", "test-sid");
    vi.stubEnv("TWILIO_MASTER_TOKEN", "test-token");
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it("provisions on a first login and not when the same user renews an expired session", async () => {
    vi.mocked(loadAuthSession).mockResolvedValueOnce(null);
    await cmdLogin();
    expect(autoProvision).toHaveBeenCalledTimes(1);

    vi.mocked(loadAuthSession).mockResolvedValueOnce({
      ...renewed,
      expiresAt: Date.now() - 1000,
    });
    await cmdLogin();
    expect(autoProvision).toHaveBeenCalledTimes(1);
  });
});
