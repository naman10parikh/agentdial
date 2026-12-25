import { afterEach, describe, expect, it, vi } from "vitest";

const flow = vi.hoisted(() => ({ authorizeUrl: "" }));

vi.mock("../lib/oauth-server.js", () => ({
  startOAuthFlow: async (options: { authorizeUrl: string }) => {
    flow.authorizeUrl = options.authorizeUrl;
    throw new Error("OAuth flow timed out");
  },
}));

import { login } from "../lib/auth.js";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("login URL", () => {
  it("prints the full URL to stderr for a machine with no browser", async () => {
    const stderr = vi.spyOn(console, "error").mockImplementation(() => {});
    const stdout = vi.spyOn(console, "log").mockImplementation(() => {});

    await expect(login()).rejects.toThrow("timed out");

    expect(flow.authorizeUrl).toContain("state=");
    expect(stderr.mock.calls.flat().join("\n")).toContain(flow.authorizeUrl);
    expect(stdout).not.toHaveBeenCalled();
  });
});
