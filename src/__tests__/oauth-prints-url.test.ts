import { describe, it, expect, vi } from "vitest";

// Never open a real browser from a test
vi.mock("node:child_process", () => ({ exec: vi.fn(), execFile: vi.fn() }));

import { startOAuthFlow } from "../lib/oauth-server.js";

describe("startOAuthFlow without a browser", () => {
  it("prints the authorize URL on stderr", async () => {
    const stderr = vi.spyOn(console, "error").mockImplementation(() => {});
    const port = 8900 + Math.floor(Math.random() * 90);
    const authorizeUrl = "https://auth.example.com/authorize?state=s1";
    const flow = startOAuthFlow({ authorizeUrl, port, timeout: 5000 });
    await new Promise((r) => setTimeout(r, 200));
    await fetch(`http://localhost:${String(port)}/callback?code=c1&state=s1`);
    await flow;

    const printed = stderr.mock.calls.flat().join("\n");
    stderr.mockRestore();
    expect(printed).toContain(authorizeUrl);
  });
});
