import { describe, it, expect, vi } from "vitest";
import { get } from "node:http";
import { Server } from "node:net";
import type { AddressInfo } from "node:net";

// Never open a real browser from a test
vi.mock("node:child_process", () => ({ exec: vi.fn(), execFile: vi.fn() }));

import { startOAuthFlow } from "../lib/oauth-server.js";

/** Follow the redirect as a browser does: try each address of localhost until one answers. */
function followRedirect(url: string): Promise<number | undefined> {
  return new Promise((resolve, reject) => {
    const options: object = { autoSelectFamily: true };
    get(url, options, (res) => {
      res.resume();
      resolve(res.statusCode);
    }).on("error", reject);
  });
}

describe("startOAuthFlow callback server", () => {
  it("listens on this machine only, where the localhost redirect still finds it", async () => {
    const port = 8800 + Math.floor(Math.random() * 90);
    const listen = vi.spyOn(Server.prototype, "listen");
    const flow = startOAuthFlow({
      authorizeUrl: "https://auth.example.com/authorize?state=s1",
      port,
      timeout: 5000,
    });
    await new Promise((r) => setTimeout(r, 200));
    const server = listen.mock.results[0]!.value as Server;
    listen.mockRestore();
    const { address } = server.address() as AddressInfo;

    const status = await followRedirect(
      `http://localhost:${String(port)}/callback?code=c1&state=s1`,
    );
    expect(status).toBe(200);
    await expect(flow).resolves.toEqual({ code: "c1", state: "s1" });
    expect(address).toBe("127.0.0.1");
  });
});
