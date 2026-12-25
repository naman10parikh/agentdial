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

    const base = `http://localhost:${String(port)}/callback`;
    const missing = await fetch(`${base}?code=forged`);
    expect(missing.status).toBe(400);
    const wrong = await fetch(`${base}?code=forged&state=bad-state`);
    expect(wrong.status).toBe(400);

    const real = await fetch(`${base}?code=real&state=good-state`);
    expect(real.status).toBe(200);
    await expect(flow).resolves.toEqual({ code: "real", state: "good-state" });
  });
});
