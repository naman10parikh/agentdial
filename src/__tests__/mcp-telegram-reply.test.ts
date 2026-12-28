import { describe, it, expect, vi, afterAll } from "vitest";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

// Keep every read and write in a temporary folder, never the real ~/.agentdial
vi.mock("../lib/constants.js", async (importOriginal) => {
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = mkdtempSync(join(tmpdir(), "agentdial-telegram-"));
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
import { saveCredential } from "../lib/credentials.js";

afterAll(async () => {
  await handleToolCall("gateway_stop", {});
});

describe("gateway_start Telegram webhook", () => {
  it("answers with the method and chat Telegram needs to send the reply", async () => {
    const probe = createServer();
    await new Promise<void>((done) => probe.listen(0, done));
    const { port } = probe.address() as AddressInfo;
    await new Promise((done) => probe.close(done));

    await saveCredential("telegram", "webhook_secret", "test-secret");
    await handleToolCall("gateway_start", {
      port,
      agent_url: "http://127.0.0.1:9/agent",
    });

    const res = await fetch(
      `http://127.0.0.1:${String(port)}/webhook/telegram`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-telegram-bot-api-secret-token": "test-secret",
        },
        body: JSON.stringify({
          update_id: 1,
          message: { text: "hi", from: { id: 7 }, chat: { id: 42 } },
        }),
      },
    );

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      method: "sendMessage",
      chat_id: 42,
      text: "pong",
    });

    // A web page must not read the agent's address, which can hold its key
    const health = async (headers: Record<string, string> = {}) =>
      (await fetch(`http://127.0.0.1:${String(port)}/health`, { headers })).text();
    expect(await health()).toContain("127.0.0.1:9");
    expect(await health({ Origin: "https://example.com" })).not.toContain(
      "127.0.0.1:9",
    );
  });
});
