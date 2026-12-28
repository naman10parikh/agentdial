import { describe, it, expect, vi, beforeAll } from "vitest";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import type { GatewayMessage } from "../adapters/types.js";

// Keep every read and write in a temporary folder, never the real ~/.agentdial
vi.mock("../lib/constants.js", async (importOriginal) => {
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = mkdtempSync(join(tmpdir(), "agentdial-remove-"));
  return {
    ...(await importOriginal<typeof import("../lib/constants.js")>()),
    CONFIG_DIR: dir,
    CONFIG_FILE: join(dir, "config.json"),
    CREDENTIALS_DIR: join(dir, "credentials"),
  };
});

const { toAgent, discord } = vi.hoisted(() => ({
  toAgent: vi.fn(async () => ({ text: "pong" })),
  discord: { receive: undefined as undefined | ((msg: object) => Promise<object>) },
}));
vi.mock("../lib/gateway.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/gateway.js")>()),
  routeMessage: toAgent,
}));
vi.mock("../adapters/discord.js", () => ({
  DiscordAdapter: class {
    onMessage(handler: (msg: object) => Promise<object>): void {
      discord.receive = handler;
    }
    async setup(): Promise<void> {}
    async connect(): Promise<void> {}
    async status(): Promise<{ connected: boolean }> {
      return { connected: true };
    }
  },
}));

import { cmdChannelRemove } from "../commands/channels.js";
import { handleToolCall } from "../commands/mcp-serve.js";
import { cmdServe } from "../commands/serve.js";

let base = "";

beforeAll(async () => {
  const saved = { telegram: "webhook_secret", discord: "bot_token" };
  for (const [channel, key] of Object.entries(saved)) {
    await handleToolCall("channel_add", {
      channel,
      credentials: { [key]: "test" },
    });
  }
  const probe = createServer();
  await new Promise<void>((done) => probe.listen(0, done));
  const { port } = probe.address() as AddressInfo;
  await new Promise((done) => probe.close(done));
  base = `http://127.0.0.1:${String(port)}`;
  await cmdServe({
    port: String(port),
    agentUrl: "http://127.0.0.1:9/agent",
    file: "no-such-identity.md",
  });
  await vi.waitFor(() => fetch(`${base}/health`));
  await vi.waitFor(() => expect(discord.receive).toBeDefined());
});

async function telegram(): Promise<number> {
  const res = await fetch(`${base}/webhook/telegram`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-telegram-bot-api-secret-token": "test",
    },
    body: JSON.stringify({
      message: { text: "hi", from: { id: 1 }, chat: { id: 1 } },
    }),
  });
  return res.status;
}

describe("channels remove while serve runs", () => {
  it("turns the channel off at once, and channels add turns it on again", async () => {
    expect(await telegram()).toBe(200);

    await cmdChannelRemove("telegram");
    toAgent.mockClear();
    expect(await telegram()).toBe(403);
    expect(toAgent).not.toHaveBeenCalled();

    await handleToolCall("channel_add", { channel: "telegram" });
    expect(await telegram()).toBe(200);
  });

  it("stops the answers of a bot that is connected over a socket", async () => {
    const msg: GatewayMessage = {
      id: "1",
      channel: "discord",
      from: "ana",
      text: "hi",
      timestamp: 1,
    };
    expect(await discord.receive!(msg)).toEqual({ text: "pong" });

    await cmdChannelRemove("discord");
    toAgent.mockClear();
    await expect(discord.receive!(msg)).rejects.toThrow("disabled");
    expect(toAgent).not.toHaveBeenCalled();
  });
});
