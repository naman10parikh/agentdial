import { describe, it, expect, vi } from "vitest";
import { exec, execFile } from "node:child_process";
import { openBrowser } from "../lib/open-browser.js";
import { startOAuthFlow } from "../lib/oauth-server.js";

vi.mock("node:child_process", () => ({ exec: vi.fn(), execFile: vi.fn() }));

describe("the last page of a sign-in", () => {
  it("shows an error from the address as text, never as a page's own code", async () => {
    const port = 9100 + Math.floor(Math.random() * 400);
    const flow = startOAuthFlow({
      authorizeUrl: `http://localhost:${String(port)}/authorize`,
      port,
      timeout: 5000,
    }).catch((err: Error) => err);
    await new Promise((r) => setTimeout(r, 200));

    const error = encodeURIComponent("<script>alert(1)</script>");
    const res = await fetch(
      `http://localhost:${String(port)}/callback?error=${error}`,
    );
    const page = await res.text();

    expect(res.status).toBe(400);
    expect(page).toContain("Authorization failed");
    expect(page).not.toContain("<script>");
    expect(((await flow) as Error).message).toContain("OAuth error");
  });

  it("opens nothing on the screen while the tests run", () => {
    openBrowser("https://example.com");
    expect(exec).not.toHaveBeenCalled();
    expect(execFile).not.toHaveBeenCalled();
  });
});
