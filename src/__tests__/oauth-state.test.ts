import { describe, it, expect, vi } from "vitest";

// Never open a real browser from a test
vi.mock("node:child_process", () => ({ exec: vi.fn(), execFile: vi.fn() }));

import { startOAuthFlow } from "../lib/oauth-server.js";

describe("startOAuthFlow state check", () => {
  it("refuses a callback without the state it sent and keeps waiting", async () => {
    const port = 8200 + Math.floor(Math.random() * 500);
    const flow = startOAuthFlow({
      authorizeUrl: "https://auth.example.com/authorize?state=good-state",
      port,
      timeout: 5000,
    });
    await new Promise((r) => setTimeout(r, 200));

    const base = `http://127.0.0.1:${String(port)}/callback`;
    const missing = await fetch(`${base}?code=forged`);
    expect(missing.status).toBe(400);
    const wrong = await fetch(`${base}?code=forged&state=bad-state`);
    expect(wrong.status).toBe(400);

    const real = await fetch(`${base}?code=real&state=good-state`);
    expect(real.status).toBe(200);
    await expect(flow).resolves.toEqual({ code: "real", state: "good-state" });
  });

  it("answers a path that is no address, and keeps waiting", async () => {
    const port = 8200 + Math.floor(Math.random() * 500);
    const flow = startOAuthFlow({
      authorizeUrl: "https://auth.example.com/authorize?state=good-state",
      port,
      timeout: 5000,
    });
    await new Promise((r) => setTimeout(r, 200));

    const base = `http://127.0.0.1:${String(port)}`;
    const stray = await fetch(`${base}//`, { signal: AbortSignal.timeout(1000) });
    expect(stray.status).toBe(404);

    await fetch(`${base}/callback?code=real&state=good-state`);
    await expect(flow).resolves.toEqual({ code: "real", state: "good-state" });
  });

  it("lets only an error with the state it sent end the login", async () => {
    const port = 8200 + Math.floor(Math.random() * 500);
    const flow = startOAuthFlow({
      authorizeUrl: "https://auth.example.com/authorize?state=good-state",
      port,
      timeout: 5000,
    });
    const ended = vi.fn();
    flow.catch(ended);
    await new Promise((r) => setTimeout(r, 200));

    const base = `http://127.0.0.1:${String(port)}/callback`;
    for (const forged of ["", "&state=bad-state"]) {
      const res = await fetch(`${base}?error=access_denied${forged}`);
      expect(res.status).toBe(400);
      await new Promise((r) => setTimeout(r, 50));
      expect(ended).not.toHaveBeenCalled();
    }

    await fetch(`${base}?error=access_denied&state=good-state`);
    await expect(flow).rejects.toThrow("OAuth error: access_denied");
  });
});
