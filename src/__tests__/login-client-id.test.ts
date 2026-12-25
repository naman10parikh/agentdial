import { afterEach, describe, expect, it, vi } from "vitest";

const { login } = vi.hoisted(() => ({
  login: vi.fn(async () => ({
    accessToken: "test-token",
    expiresAt: Date.now() + 3_600_000,
    userId: "user_1",
  })),
}));
vi.mock("../lib/auth.js", () => ({
  login,
  loadAuthSession: vi.fn(async () => null),
  clearAuthSession: vi.fn(),
  isAuthenticated: vi.fn(async () => false),
  autoProvision: vi.fn(async () => ({ channels: [] })),
}));

const argv = process.argv;

afterEach(() => {
  process.argv = argv;
  vi.restoreAllMocks();
});

describe("agentdial login --clerk-client-id", () => {
  it("sends the given client ID, with the given Clerk URL", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    process.argv = [
      "node",
      "agentdial",
      "login",
      "--skip-provision",
      "--clerk-url",
      "https://clerk.example.com",
      "--clerk-client-id",
      "test-client-id",
    ];

    // The CLI parses process.argv as soon as it loads
    await import("../index.js");
    await vi.waitFor(() => expect(login).toHaveBeenCalled(), {
      timeout: 10_000,
    });

    expect(login).toHaveBeenCalledWith({
      clerkConfig: {
        frontendApi: "https://clerk.example.com",
        publishableKey: "test-client-id",
      },
    });
  });
});
