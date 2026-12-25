import { describe, it, expect, vi, afterAll } from "vitest";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

// Keep every read and write in a temporary folder, never the real ~/.agentdial
vi.mock("../lib/constants.js", async (importOriginal) => {
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = mkdtempSync(join(tmpdir(), "agentdial-mcp-blank-"));
  return {
    ...(await importOriginal<typeof import("../lib/constants.js")>()),
    CONFIG_DIR: dir,
    CONFIG_FILE: join(dir, "config.json"),
    CREDENTIALS_DIR: join(dir, "credentials"),
  };
});

const { routeMessage } = vi.hoisted(() => ({
  routeMessage: vi.fn(async () => ({ text: "pong" })),
}));
vi.mock("../lib/gateway.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/gateway.js")>()),
  routeMessage,
}));

import { handleToolCall } from "../commands/mcp-serve.js";
import { saveCredential } from "../lib/credentials.js";

afterAll(async () => {
  await handleToolCall("gateway_stop", {});
});

describe("gateway_start webhook", () => {
  it("does not send a Telegram update with no text to the agent", async () => {
    await saveCredential("telegram", "webhook_secret", "test-secret");
    const probe = createServer();
    await new Promise<void>((done) => probe.listen(0, done));
    const { port } = probe.address() as AddressInfo;
    await new Promise((done) => probe.close(done));
    await handleToolCall("gateway_start", {
      port,
      agent_url: "http://127.0.0.1:9/agent",
    });

    const post = (extra: Record<string, unknown>): Promise<Response> =>
      fetch(`http://127.0.0.1:${String(port)}/webhook/telegram`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-telegram-bot-api-secret-token": "test-secret",
        },
        body: JSON.stringify({
          update_id: 1,
          message: { from: { id: 7 }, chat: { id: 7 }, ...extra },
        }),
      });

    const sticker = await post({ sticker: { file_id: "s1" } });
    expect(sticker.status).toBe(200);
    expect(await sticker.json()).not.toHaveProperty("method");
    expect(routeMessage).not.toHaveBeenCalled();

    const written = await post({ text: "hi" });
    expect(await written.json()).toMatchObject({
      method: "sendMessage",
      chat_id: 7,
      text: "pong",
    });
    expect(routeMessage).toHaveBeenCalledOnce();
  });
});
