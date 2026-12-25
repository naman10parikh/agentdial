import { describe, it, expect, vi, afterAll, beforeAll } from "vitest";
import { createServer } from "node:http";
import { Server } from "node:net";
import type { AddressInfo } from "node:net";

// Keep every read and write in a temporary folder, never the real ~/.agentdial
vi.mock("../lib/constants.js", async (importOriginal) => {
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = mkdtempSync(join(tmpdir(), "agentdial-mcp-"));
  return {
    ...(await importOriginal<typeof import("../lib/constants.js")>()),
    CONFIG_DIR: dir,
    CONFIG_FILE: join(dir, "config.json"),
    CREDENTIALS_DIR: join(dir, "credentials"),
  };
});

vi.mock("../lib/gateway.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/gateway.js")>()),
  routeMessage: async () => ({ text: "pong" }),
}));

import { handleToolCall } from "../commands/mcp-serve.js";

beforeAll(() => {
  vi.stubEnv("AGENTDIAL_GATEWAY_TOKEN", "");
});

afterAll(async () => {
  await handleToolCall("gateway_stop", {});
});

describe("gateway_start", () => {
  it("listens on loopback only and refuses unchecked requests", async () => {
    const probe = createServer();
    await new Promise<void>((done) => probe.listen(0, done));
    const { port } = probe.address() as AddressInfo;
    await new Promise((done) => probe.close(done));

    const listen = vi.spyOn(Server.prototype, "listen");
    const started = await handleToolCall("gateway_start", {
      port,
      agent_url: "http://127.0.0.1:9/agent",
    });
    expect(started.content[0]!.text).toContain("Gateway started");
    expect(listen).toHaveBeenCalledWith(
      port,
      "127.0.0.1",
      expect.any(Function),
    );
    listen.mockRestore();

    const post = (
      path: string,
      headers: Record<string, string> = {},
    ): Promise<Response> =>
      fetch(`http://127.0.0.1:${String(port)}${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers },
        body: JSON.stringify({
          id: "m1",
          channel: "web",
          from: "u1",
          text: "hi",
          timestamp: 1700000000000,
        }),
      });

    expect((await post("/webhook/telegram")).status).toBe(403);
    const outside = { "x-forwarded-for": "203.0.113.9" };
    expect((await post("/message", outside)).status).toBe(401);
    expect((await post("/message")).status).toBe(200);
  });
});

describe("send_message", () => {
  it.each([{}, { agent_url: "http://127.0.0.1:9/agent" }])(
    "does not claim delivery (%j)",
    async (extra) => {
      const result = await handleToolCall("send_message", {
        channel: "telegram",
        to: "1",
        text: "hi",
        ...extra,
      });
      const data = JSON.parse(result.content[0]!.text) as Record<
        string,
        unknown
      >;
      expect(data.ok).toBe(false);
      expect(data.delivered).toBe(false);
    },
  );
});
