import { describe, it, expect, vi } from "vitest";

// Never open a real browser from a test
vi.mock("node:child_process", () => ({ exec: vi.fn(), execFile: vi.fn() }));

import { exec, execFile } from "node:child_process";
import { startOAuthFlow } from "../lib/oauth-server.js";

describe("startOAuthFlow browser open", () => {
  it("hands the URL to the opener as one argument, never to a shell", async () => {
    vi.stubEnv("BROWSER", ""); // the tests switch the opener off; child_process is a stand-in here
    const port = 8700 + Math.floor(Math.random() * 90);
    const authorizeUrl =
      "https://auth.example.com/$(touch pwned)/authorize?state=s1";
    const flow = startOAuthFlow({ authorizeUrl, port, timeout: 5000 });
    await new Promise((r) => setTimeout(r, 200));
    await fetch(`http://localhost:${String(port)}/callback?code=c1&state=s1`);
    await flow;

    expect(exec).not.toHaveBeenCalled();
    expect(execFile).toHaveBeenCalledOnce();
    expect(vi.mocked(execFile).mock.calls[0]![1]).toEqual([authorizeUrl]);
  });
});
